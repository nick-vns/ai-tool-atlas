import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createDraft } from '../src/lib/atlas/draft';

test.use({ trace: 'off' });

test('admin signs in, validates input, creates, edits and archives a listing', async ({ page, playwright, baseURL }) => {
  const email = process.env.ATLAS_TEST_ADMIN_EMAIL;
  const password = process.env.ATLAS_TEST_ADMIN_PASSWORD;
  test.skip(!email || !password, 'Requires a disposable local Supabase admin');
  await page.goto('/admin/');
  await page.getByLabel('Email').fill(email!);
  await page.getByLabel('Password').fill(password!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('link', { name: 'All listings' })).toBeVisible();
  await page.getByRole('link', { name: 'Create listing' }).click();
  const slug = `e2e-${process.env.ATLAS_TEST_RUN_ID ?? randomUUID()}-${randomUUID()}`;
  const title = `Atlas test ${slug.slice(-8)}`;
  const draft = { ...createDraft(), slug, name: title, status: 'draft' };
  await page.getByLabel('Listing JSON').fill('{invalid');
  await page.getByRole('button', { name: 'Save listing' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'The catalog contains invalid JSON.' })).toBeVisible();
  await page.getByLabel('Listing JSON').fill(JSON.stringify(draft));
  await page.getByRole('button', { name: 'Save listing' }).click();
  await expect(page.getByText('Catalog saved.')).toBeVisible();
  const anonymous = await playwright.request.newContext({ baseURL });
  const hidden = await anonymous.get(`/tools/${slug}/`);
  expect(hidden.status()).toBe(404);
  await page.getByRole('link', { name: title }).click();
  await page.getByLabel('Listing JSON').fill(JSON.stringify({ ...draft, status: 'published', name: `${title} updated` }));
  await page.getByRole('button', { name: 'Save listing' }).click();
  await expect(page.getByRole('heading', { name: `Edit ${title} updated` })).toBeVisible();
  const published = await anonymous.get(`/tools/${slug}/`);
  expect(await published.text()).toContain(`${title} updated`);
  await page.getByRole('link', { name: 'Stale listings' }).click();
  await expect(page.getByRole('link', { name: `${title} updated` })).toBeVisible();
  await page.getByRole('link', { name: 'Import JSON' }).click();
  const imported = { ...draft, slug: `${slug.slice(0, -8)}imported`, status: 'published', name: `${title} imported` };
  await page.getByLabel('Catalog JSON file').setInputFiles({
    name: 'fixture.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ schemaVersion: 2, tools: [imported] })),
  });
  await page.getByRole('button', { name: 'Preview import' }).click();
  await expect(page.getByText('Would create 1, update 0, and leave 0 unchanged.')).toBeVisible();
  await page.getByRole('button', { name: 'Import catalog' }).click();
  await expect(page.getByText('Catalog saved.')).toBeVisible();
  await expect(page.getByRole('link', { name: imported.name })).toBeVisible();
  await page.getByRole('link', { name: imported.name }).click();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Archive listing' }).click();
  await expect(page.getByText('Listing archived.')).toBeVisible();
  const archived = await anonymous.get(`/tools/${imported.slug}/`);
  expect(archived.status()).toBe(404);
  await anonymous.dispose();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
});

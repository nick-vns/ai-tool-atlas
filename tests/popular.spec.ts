import { expect, test } from '@playwright/test';
import { popularLimit } from '../src/lib/atlas/popular';

test('homepage shows a responsive published-only Popular collection', async ({ page }, info) => {
  await page.goto('/');
  const section = page.getByRole('region', { name: 'Popular AI Tools' });
  await expect(section.getByText('Explore widely used AI applications, models and creative tools.')).toBeVisible();
  await expect(section.getByRole('listitem')).toHaveCount(popularLimit);
  await expect(section.getByRole('link', { name: /ChatGPT/ }).first()).toHaveAttribute('href', '/tools/chatgpt/');
  await expect(section.locator('a[href="/tools/relay-app/"]')).toHaveCount(0);
  await expect(section.locator('a[href="/tools/sora/"]')).toHaveCount(0);
  await expect(section.locator('[data-icon-kind]')).toHaveCount(popularLimit);
  await expect(section.locator('.atlas-popular-card').first()).toContainText('Free tier');
  const categoryHeading = page.getByRole('heading', { name: 'Browse by category' });
  expect((await section.boundingBox())!.y).toBeLessThan((await categoryHeading.boundingBox())!.y);
  const columns = await section.getByRole('list').evaluate(node => getComputedStyle(node).gridTemplateColumns.split(' ').length);
  expect(columns).toBe(info.project.name === 'mobile' ? 1 : 4);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(section.getByRole('link', { name: 'View all tools' })).toHaveAttribute('href', '/directory/');
});

test('Popular paginates and composes with exact search and existing filters', async ({ page }) => {
  await page.goto('/');
  const section = page.getByRole('region', { name: 'Popular AI Tools' });
  const expected = await section.getByRole('list').locator('a').evaluateAll(links => links.map(link => link.getAttribute('href')));
  await section.getByRole('link', { name: 'Browse the Popular collection' }).click();
  await expect(page.getByRole('heading', { name: `${popularLimit} tools`, exact: true })).toBeVisible();
  const resultLinks = page.locator('.atlas-results h3 a');
  const first = await resultLinks.evaluateAll(links => links.map(link => link.getAttribute('href')));
  await page.getByRole('link', { name: 'Next', exact: true }).click();
  await expect(page).toHaveURL(/collection=popular.*page=2/);
  await expect(page.getByText('Page 2 of 2')).toBeVisible();
  const second = await resultLinks.evaluateAll(links => links.map(link => link.getAttribute('href')));
  expect([...first, ...second]).toEqual(expected);
  await page.getByRole('searchbox', { name: 'Search tools' }).fill('Google Gemini');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page).toHaveURL(/collection=popular/);
  await expect(resultLinks.first()).toHaveAttribute('href', '/tools/gemini/');
  const show = page.getByRole('button', { name: 'Show filters' });
  if (await show.isVisible()) await show.click();
  await page.getByLabel('Category', { exact: true }).selectOption('Video editing');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page.getByRole('heading', { name: 'No tools match these filters' })).toBeVisible();
});

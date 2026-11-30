import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { Listing } from '../src/lib/atlas/schema';
import { detailDescription } from '../src/lib/atlas/display';

const seed = JSON.parse(readFileSync('src/data/atlas.json', 'utf8')) as { tools: Listing[] };
const isPublished = (slug: string) => seed.tools.some(tool => tool.slug === slug && tool.status === 'published');

test('major product names and aliases resolve to public listings', async ({ page }) => {
  for (const [query, path] of [
    ['Gemini', 'gemini'], ['Google Gemini', 'gemini'], ['DeepSeek', isPublished('deepseek-chat') ? 'deepseek-chat' : 'deepseek-api'],
    ['Deep Seek', isPublished('deepseek-chat') ? 'deepseek-chat' : 'deepseek-api'], ['Deesek', isPublished('deepseek-chat') ? 'deepseek-chat' : 'deepseek-api'],
  ]) {
    await page.goto(`/directory/?q=${encodeURIComponent(query!)}`);
    await expect(page.locator('.atlas-results h3 a').first()).toHaveAttribute('href', `/tools/${path}/`);
  }
  for (const [query, slug] of [['Seedance', 'seedance'], ['Seedance 2.5', 'seedance'], ['Nano Banana', 'nano-banana'],
    ['Nano Banano', 'nano-banana'], ['Windsurf', 'devin-desktop']] as const) {
    await page.goto(`/directory/?q=${encodeURIComponent(query)}`);
    if (isPublished(slug)) await expect(page.locator('.atlas-results h3 a').first()).toHaveAttribute('href', `/tools/${slug}/`);
    else await expect(page.getByRole('heading', { name: 'No tools match these filters' })).toBeVisible();
  }
  for (const query of ['Image generation', 'Video generation', 'AI coding', 'AI research']) {
    await page.goto(`/directory/?q=${encodeURIComponent(query)}`);
    await expect(page.locator('.atlas-results h3 a').first()).toBeVisible();
  }
});

test('product pages render the stored overview and any distinct details once', async ({ page }) => {
  for (const slug of ['gemini', 'deepseek-api', 'tavily', 'pinecone', 'ollama']) {
    const record = seed.tools.find(tool => tool.slug === slug)!;
    await page.goto(`/tools/${slug}/`);
    await expect(page.getByRole('heading', { name: record.name, exact: true })).toBeVisible();
    await expect(page.getByText(record.summary, { exact: true })).toHaveCount(1);
    const detail = detailDescription(record.summary, record.description, record.restrictions);
    const content = page.getByRole('heading', { name: 'What it does', exact: true });
    if (detail) await expect(page.getByText(detail, { exact: true })).toBeVisible();
    else await expect(content).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Pricing', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
});

test('renders local brand icons and degrades to initials', async ({ page }) => {
  await page.goto('/directory/?q=Ollama');
  const card = page.locator('.atlas-results li').filter({ has: page.getByRole('link', { name: 'Ollama', exact: true }) }).first();
  await expect(card.locator('[data-icon-kind="brand"] img')).toHaveJSProperty('complete', true);
  await expect(card.getByRole('link', { name: 'Ollama', exact: true })).toBeVisible();
  await page.goto('/compare/?tools=ollama,gemini');
  await expect(page.getByRole('columnheader', { name: /Ollama/ }).locator('[data-icon-kind="brand"]')).toBeVisible();
  await expect(page.getByRole('columnheader', { name: /Gemini/ }).locator('[data-icon-kind="initials"]')).toHaveText('GE');
  await page.route('**/logos/ollama.svg', route => route.abort());
  await page.goto('/tools/ollama/');
  await expect(page.locator('.atlas-detail-identity [data-icon-kind="initials"]')).toHaveText('OL');
});

test('tries the provider mark when a product mark fails', async ({ page }) => {
  await page.route('**/logos/claude.svg', route => route.abort());
  await page.goto('/tools/claude/');
  await expect(page.locator('.atlas-detail-identity [data-icon-kind="brand"] img')).toHaveAttribute('src', '/logos/anthropic.svg');
});

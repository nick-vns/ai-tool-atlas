import { expect, test } from '@playwright/test';

test('live suggestions support the shortcut and keyboard selection', async ({ page }) => {
  await page.goto('/');
  const search = page.getByRole('combobox', { name: 'Search tools' });
  await page.keyboard.press('Control+k');
  await expect(search).toBeFocused();
  await search.fill('Oll');
  await expect(page.getByRole('option').first()).toContainText('Ollama');
  await search.fill('Ollama');
  const options = page.getByRole('option');
  await expect(options.first()).toContainText('Ollama');
  await search.press('Escape');
  await expect(options).toHaveCount(0);
  await search.press('ArrowDown');
  await search.press('Enter');
  await expect(page).toHaveURL(/\/tools\/ollama\//);
  await expect(page.getByRole('heading', { name: /Related tools/ })).toBeVisible();
});

test('preview restores focus and saves across reloads', async ({ page }) => {
  await page.goto('/directory/?q=Ollama');
  const preview = page.getByRole('button', { name: 'Preview Ollama', exact: true });
  await preview.click();
  const dialog = page.getByRole('dialog', { name: 'Ollama' });
  await expect(dialog.getByRole('link', { name: 'Full product page' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Save Ollama' }).click();
  await dialog.getByRole('button', { name: 'Compare', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Selected for comparison' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(preview).toBeFocused();
  await page.goto('/saved/');
  await page.reload();
  await expect(page.getByRole('link', { name: 'Ollama', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Remove Ollama from saved tools' }).click();
  await expect(page.getByText('Save tools from the directory to revisit them here.')).toBeVisible();
});

test('quick filters stay shareable and draft discovery is private', async ({ page, request }) => {
  await page.goto('/directory/?q=Ollama');
  await page.getByRole('navigation', { name: 'Quick filters' }).getByRole('link', { name: /Open source/ }).click();
  await expect(page).toHaveURL(/open=yes/);
  await expect(page).toHaveURL(/q=Ollama/);
  await page.getByRole('link', { name: 'Reset filters' }).click();
  await expect(page).toHaveURL(/directory\/\?q=Ollama$/);
  expect((await request.get('/api/discovery/?slug=relay-app')).status()).toBe(404);
  const detail = await request.get('/api/discovery/?slug=ollama');
  expect(detail.ok()).toBe(true);
  expect(await detail.json()).not.toHaveProperty('guides');
  const saved = await request.get('/api/discovery/?saved=relay-app,ollama');
  expect((await saved.json()).map((tool: { slug: string }) => tool.slug)).toEqual(['ollama']);
});

test('shows official product imagery and lets users clear recent history', async ({ page }) => {
  await page.goto('/tools/jupyter-ai/');
  const image = page.getByRole('img', { name: /JupyterLab launcher/ });
  await image.scrollIntoViewIfNeeded();
  await expect(image).toHaveJSProperty('complete', true);
  expect(await image.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBeGreaterThan(0);
  await page.goto('/');
  const recent = page.getByRole('region', { name: 'Recently viewed' });
  await expect(recent.getByRole('link', { name: 'Jupyter AI' })).toBeVisible();
  await recent.getByRole('button', { name: 'Clear history' }).click();
  await expect(recent).toHaveCount(0);
});

test('a failed preview image leaves the product information available', async ({ page }) => {
  await page.route(url => url.searchParams.get('url') === '/product-media/jupyter-ai-open-chat.webp',
    route => route.abort());
  await page.goto('/tools/jupyter-ai/');
  await expect(page.getByRole('heading', { name: 'Jupyter AI', exact: true })).toBeVisible();
  await expect(page.getByRole('img', { name: /JupyterLab launcher/ })).toHaveCount(0);
});

test('public product browsing uses stored catalog data without exposing research proposals', async ({ page, request }) => {
  const paidRequests: string[] = [];
  page.on('request', outgoing => {
    if (new URL(outgoing.url()).hostname === 'api.openai.com') paidRequests.push(outgoing.url());
  });
  await page.goto('/tools/crewai/');
  await expect(page.getByRole('heading', { name: 'CrewAI', exact: true })).toBeVisible();
  await expect(page.getByText('AI research preview')).toHaveCount(0);
  expect(paidRequests).toEqual([]);
  expect((await request.get('/out/catalog-agent/ledger.sqlite')).status()).toBe(404);
  expect((await request.get('/out/catalog-agent/editorial-v24.json')).status()).toBe(404);
  await page.goto('/admin/?review=1');
  await expect(page.getByRole('heading', { name: 'Consolidated research review' })).toHaveCount(0);
  expect((await request.get('/out/catalog-agent/results-v2/crewai.json')).status()).toBe(404);
});

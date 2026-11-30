import { expect, test, type Page } from '@playwright/test';

async function openFilters(page: Page) {
  const button = page.getByRole('button', { name: 'Show filters' });
  if (await button.isVisible()) await button.click();
}

test('search from the landing page and combine filters', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Find the right AI tool for the work.' })).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search tools' }).fill('Ollama');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByRole('heading', { name: /matching “Ollama”/ })).toBeVisible();
  await openFilters(page);
  await page.getByLabel('Product type').selectOption('Inference runtime');
  await page.getByLabel('Deployment').selectOption('Local');
  await page.getByLabel('API availability').selectOption('yes');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page).toHaveURL(/type=Inference/);
  await expect(page.getByRole('heading', { name: '1 tool matching “Ollama”' })).toBeVisible();
  await openFilters(page);
  await page.getByLabel('Open source').selectOption('no');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page.getByText('No tools match these filters')).toBeVisible();
});

test('shows evidence and exact prices, then opens the published guide', async ({ page }) => {
  await page.goto('/guides/');
  await expect(page.getByRole('heading', { name: 'Setup guides' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Rerank search results with Cohere' })).toBeVisible();
  await page.goto('/tools/firecrawl/');
  await expect(page).toHaveTitle('Firecrawl | AI Atlas');
  await expect(page.getByText('USD 19 / month')).toBeVisible();
  await expect(page.getByText('1,000 credits per month')).toBeVisible();
  await expect(page.getByText('Checked 2026-11-29 · Manually verified 2026-11-29').first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Provider pricing' }).first()).toHaveAttribute('href', 'https://www.firecrawl.dev/pricing');
  await page.getByRole('link', { name: 'Extract a page with Firecrawl' }).click();
  await expect(page.getByRole('heading', { name: 'Official sources' })).toBeVisible();
  await expect(page.getByText('Check the success field', { exact: false })).toBeVisible();
  await page.goto('/tools/aider/');
  await expect(page.getByText('Pricing unconfirmed')).toBeVisible();
  await expect(page.getByText('Free tier')).toHaveCount(0);
});

test('compares up to three tools across directory pages within the viewport', async ({ page }) => {
  await page.goto('/directory/?q=Aider');
  await page.getByRole('checkbox', { name: 'Compare Aider', exact: true }).check();
  await page.goto('/directory/');
  await page.getByRole('link', { name: 'Next', exact: true }).click();
  await expect(page.getByText(/Page 2 of \d+/)).toBeVisible();
  for (const name of ['Ollama', 'vLLM']) {
    await page.getByRole('searchbox', { name: 'Search tools' }).fill(name);
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.getByRole('checkbox', { name: `Compare ${name}`, exact: true }).check();
  }
  await expect(page.getByText('3 of 5 selected')).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search tools' }).fill('Qwen2.5');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Compare Qwen2.5 7B Instruct', exact: true })).toBeEnabled();
  await page.getByRole('link', { name: 'Compare (3)', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Compare tools' })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Aider' })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Ollama' })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'vLLM' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});


test('finds literature tools, local coding agents and downloadable models by task', async ({ page }) => {
  const journeys = [
    ['find papers for a literature review', 'Research tools', 'Web', 'Elicit'],
    ['choose a coding agent for a local repository', 'AI coding tools', 'CLI', 'Codex'],
    ['find a model I can run locally', 'AI models', 'Self-hosted', 'Phi-4-mini-instruct'],
  ] as const;
  for (const [query, category, access, name] of journeys) {
    await page.goto('/directory/');
    await page.getByRole('searchbox', { name: 'Search tools' }).fill(query);
    await openFilters(page);
    await page.getByLabel('Category').selectOption(category);
    await page.getByLabel('Access type').selectOption(access);
    await page.getByRole('button', { name: 'Apply filters' }).click();
    await expect(page.getByRole('link', { name, exact: true })).toBeVisible();
  }
});

test('shows billing units for subscriptions and metered APIs in one comparison', async ({ page }) => {
  await page.goto('/compare/?tools=n8n,groqcloud,replicate');
  await expect(page.getByText('EUR 240 / year (annual commitment)')).toBeVisible();
  await expect(page.getByText('USD 0.075 / 1M input tokens')).toBeVisible();
  await expect(page.getByText('USD 3 / 1,000 output images')).toBeVisible();
});

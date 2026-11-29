import { expect, test, type Page } from '@playwright/test';

const TASK = 'track-public-webpage-prices';

async function workloadInputs(page: Page) {
  return {
    pages: page.getByLabel('Pages', { exact: true }),
    checks: page.getByLabel('Checks per day'),
    days: page.getByLabel('Days', { exact: true }),
  };
}

const total = (page: Page, option: string) => page.getByTestId(`total-${option}`);

test.describe('home page', () => {
  test('shows the reviewed tool count and finds the price-tracking task', async ({ page }) => {
    await page.goto('/workflows/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Choose AI tools by task');
    await expect(page.getByTestId('reviewed-count')).toHaveText('1 reviewed tool');

    const search = page.getByLabel('What do you need to do?');
    for (const query of ['monitor prices', 'track price changes']) {
      await search.fill(query);
      await expect(page.getByTestId('search-status')).toHaveText(`1 task matches “${query}”.`);
      await expect(page.getByRole('heading', { name: 'Track prices on public webpages' })).toBeVisible();
    }
  });

  test('shows a useful empty state with recoverable suggestions', async ({ page }) => {
    await page.goto('/workflows/');
    await page.getByLabel('What do you need to do?').fill('transcribe podcast audio');
    const empty = page.getByTestId('empty-state');
    await expect(empty).toContainText('No reviewed tasks match “transcribe podcast audio”');
    await empty.getByRole('button', { name: 'monitor prices' }).click();
    await expect(page.getByLabel('What do you need to do?')).toHaveValue('monitor prices');
    await expect(page.getByRole('link', { name: /Compare approaches/ })).toBeVisible();
  });
});

test.describe('comparison workflow', () => {
  test('search → compare → change volume → copy link → reopen in a fresh context', async ({ page, browser, browserName }) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);

    // 1–2. Search and open the comparison.
    await page.goto('/workflows/');
    await page.getByLabel('What do you need to do?').fill('monitor prices');
    await page.getByRole('link', { name: /Compare approaches/ }).click();
    await expect(page).toHaveURL(new RegExp(`/compare/\\?task=${TASK}`));
    await expect(page.getByRole('heading', { level: 1, name: 'Track prices on public webpages' })).toBeVisible();

    // 3. Three default approaches, vendor and operation labelled separately.
    const basic = page.getByTestId('option-scrape-custom-compare');
    await expect(basic.getByText('Vendor', { exact: true })).toBeVisible();
    await expect(basic.locator('dd').first()).toHaveText('Firecrawl');
    await expect(basic.locator('dd').nth(1)).toHaveText('Scrape, markdown format');
    await expect(page.getByTestId('option-json-custom-compare')).toBeVisible();
    await expect(page.getByTestId('option-monitor-deterministic')).toContainText('git-diff mode');
    await expect(page.getByTestId('option-monitor-json-mode')).toHaveCount(0);

    // Default workload 50 × 1 × 30 at the reviewed rates.
    await expect(total(page, 'scrape-custom-compare')).toHaveText('1,500');
    await expect(total(page, 'json-custom-compare')).toHaveText('7,500');
    await expect(total(page, 'monitor-deterministic')).toHaveText('1,500');

    // 4. Change the workload.
    const inputs = await workloadInputs(page);
    await inputs.pages.fill('120');
    await inputs.checks.fill('4');
    await inputs.days.fill('14');
    await expect(total(page, 'scrape-custom-compare')).toHaveText('6,720');
    await expect(total(page, 'json-custom-compare')).toHaveText('33,600');
    await expect(page.getByTestId('formula-json-custom-compare')).toHaveText(
      '120 pages × 4 checks/day × 14 days = 6,720 billable checks × 5 credits/check = 33,600 credits',
    );
    await expect(page.getByTestId('best-plan-scrape-custom-compare')).toContainText('Standard');
    await expect(page.getByTestId('option-monitor-deterministic')).toContainText('need 3 monitors');

    // 5. Evidence for each option.
    const json = page.getByTestId('option-json-custom-compare');
    for (const heading of ['Inputs', 'Outputs', 'Firecrawl handles', 'You own']) {
      await expect(json.getByRole('heading', { name: heading })).toBeVisible();
    }
    await expect(json.getByRole('link', { name: /Firecrawl pricing/ }).first()).toHaveAttribute('href', 'https://www.firecrawl.dev/pricing');
    await expect(json.getByRole('link', { name: /llm-extract/ })).toHaveAttribute('href', 'https://docs.firecrawl.dev/features/llm-extract');
    await expect(page.getByTestId('review-json-custom-compare')).toHaveText(
      'Review: Documentation reviewed 2026-11-29; not live-tested.',
    );

    // Change the selected options.
    await page.getByRole('checkbox', { name: /Monitor with JSON-mode extraction/ }).check();
    await page.getByRole('checkbox', { name: /JSON extraction with a custom comparison/ }).uncheck();
    await expect(page.getByTestId('option-json-custom-compare')).toHaveCount(0);
    await expect(total(page, 'monitor-json-mode')).toHaveText('33,600');

    // 6. Copy the link.
    await page.getByRole('button', { name: 'Copy link' }).click();
    await expect(page.getByTestId('copy-status')).toContainText('Link copied');
    const shareUrl = await page.getByLabel('Link to this comparison').inputValue();
    expect(shareUrl).toContain('pages=120&checks=4&days=14');
    expect(shareUrl).toContain('options=scrape-custom-compare,monitor-deterministic,monitor-json-mode');
    expect(page.url()).toBe(shareUrl);
    if (browserName === 'chromium') {
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(shareUrl);
    }

    // Reopen in a brand-new browser context (no shared storage or history).
    const fresh = await browser.newContext();
    try {
      const page2 = await fresh.newPage();
      await page2.goto(shareUrl);
      const restored = await workloadInputs(page2);
      await expect(restored.pages).toHaveValue('120');
      await expect(restored.checks).toHaveValue('4');
      await expect(restored.days).toHaveValue('14');
      await expect(page2.getByRole('checkbox', { name: /Basic scrape/ })).toBeChecked();
      await expect(page2.getByRole('checkbox', { name: /JSON extraction with a custom comparison/ })).not.toBeChecked();
      await expect(page2.getByRole('checkbox', { name: /Monitor with deterministic/ })).toBeChecked();
      await expect(page2.getByRole('checkbox', { name: /Monitor with JSON-mode/ })).toBeChecked();
      await expect(total(page2, 'monitor-json-mode')).toHaveText('33,600');
      await expect(page2.getByTestId('url-notices')).toHaveCount(0);
    } finally {
      await fresh.close();
    }
  });

  test('explains when the clipboard is unavailable', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => Promise.reject(new Error('denied')) },
      });
    });
    await page.goto(`/compare/?task=${TASK}`);
    await page.getByRole('button', { name: 'Copy link' }).click();
    await expect(page.getByTestId('copy-status')).toContainText('Could not copy automatically');
    await expect(page.getByLabel('Link to this comparison')).toBeFocused();
  });

  test('flags invalid workload input accessibly and keeps the last valid results', async ({ page }) => {
    await page.goto(`/compare/?task=${TASK}&pages=50&checks=1&days=30`);
    const { pages, checks } = await workloadInputs(page);
    await pages.fill('0');
    await expect(pages).toHaveAttribute('aria-invalid', 'true');
    const describedBy = (await pages.getAttribute('aria-describedby')) ?? '';
    const errorId = describedBy.split(' ').find((id) => id.endsWith('-error'))!;
    await expect(page.locator(`[id="${errorId}"]`)).toHaveText('Pages must be a whole number from 1 to 10,000.');
    await expect(page.getByTestId('stale-note')).toContainText('50 pages');
    await expect(total(page, 'scrape-custom-compare')).toHaveText('1,500');
    expect(page.url()).toContain('pages=50');

    await checks.fill('1441');
    await expect(checks).toHaveAttribute('aria-invalid', 'true');
    await checks.fill('289');
    await expect(checks).not.toHaveAttribute('aria-invalid');
    await pages.fill('50');
    await expect(page.getByTestId('option-monitor-deterministic')).toContainText('289 checks per day exceeds the maximum of 288');
    await expect(total(page, 'monitor-deterministic')).toHaveText('Not runnable');
  });

  test('handles malformed parameters and unknown option IDs', async ({ page }) => {
    await page.goto(`/compare/?task=${TASK}&pages=abc&checks=-2&days=1e9&options=bogus,monitor-json-mode`);
    const notices = page.getByTestId('url-notices');
    await expect(notices).toContainText('Ignored the link\'s "pages" value');
    await expect(notices).toContainText('Ignored an unknown option in the link.');
    const { pages, checks, days } = await workloadInputs(page);
    await expect(pages).toHaveValue('50');
    await expect(checks).toHaveValue('1');
    await expect(days).toHaveValue('30');
    await expect(page.getByTestId('option-monitor-json-mode')).toBeVisible();
    await expect(page.getByTestId('option-scrape-custom-compare')).toHaveCount(0);
    await expect(page).toHaveURL(/options=monitor-json-mode$/);
  });

  test('handles an unknown task and provides a task picker', async ({ page }) => {
    await page.goto('/compare/?task=nope');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Comparison not found');
    await expect(page.getByRole('alert').filter({ hasText: 'does not point to a task' })).toBeVisible();
    await page.goto('/compare/?workflow=1');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Choose a comparison');
    await page.getByRole('link', { name: 'Track prices on public webpages' }).click();
    await expect(total(page, 'scrape-custom-compare')).toHaveText('1,500');
  });

  test('shows the illustrative spreadsheet row with provenance', async ({ page }) => {
    await page.goto(`/compare/?task=${TASK}`);
    await expect(page.getByTestId('example-provenance')).toContainText('Illustrative row');
    await expect(page.getByText('https://shop.example.com/products/blue-widget')).toBeVisible();
  });
});

test.describe('published calculator', () => {
  test('serves direct navigation to the comparison and the public catalog', async ({ request }) => {
    const compare = await request.get(`/compare/?task=${TASK}&pages=10&checks=2&days=3`);
    expect(compare.status()).toBe(200);
    expect(compare.headers()['content-type']).toContain('text/html');

    const res = await request.get('/catalog.json');
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('application/json');
    const body = await res.json();
    expect(body.coverage).toMatchObject({ reviewedTools: 1, liveTestedTools: 0 });
    expect(body.operations.map((o: { id: string }) => o.id)).toContain('firecrawl-monitor-git-diff');
  });
});

test.describe('mobile layout', () => {
  test('fits the phone viewport without horizontal scrolling', async ({ page, isMobile }, testInfo) => {
    test.skip(!isMobile, 'mobile project only');
    const noOverflow = () =>
      page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

    await page.goto('/workflows/');
    expect(await noOverflow()).toBe(true);

    await page.goto(`/compare/?task=${TASK}&pages=1200&checks=24&days=90&options=scrape-custom-compare,json-custom-compare,monitor-deterministic,monitor-json-mode`);
    await expect(total(page, 'scrape-custom-compare')).toHaveText('2,592,000');
    expect(await noOverflow()).toBe(true);

    // Option cards stack vertically in one column.
    const a = await page.getByTestId('option-scrape-custom-compare').boundingBox();
    const b = await page.getByTestId('option-json-custom-compare').boundingBox();
    const viewport = page.viewportSize()!;
    expect(a && b).toBeTruthy();
    expect(Math.abs(a!.x - b!.x)).toBeLessThan(2);
    expect(b!.y).toBeGreaterThan(a!.y + a!.height - 1);
    expect(a!.width).toBeLessThanOrEqual(viewport.width);

    // Summary table collapses into labelled rows.
    const cell = page.getByTestId('summary-scrape-custom-compare').locator('td[data-label="Total credits"]');
    expect(await cell.evaluate((el) => getComputedStyle(el).display)).toBe('block');

    // Inputs and the copy button are large enough to tap.
    const button = await page.getByRole('button', { name: 'Copy link' }).boundingBox();
    expect(button!.height).toBeGreaterThanOrEqual(44);

    await page.screenshot({ path: testInfo.outputPath('compare-mobile.png'), fullPage: true });
  });
});

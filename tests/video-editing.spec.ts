import { expect, test } from '@playwright/test';

const editors = ['Adobe Premiere (Premiere Pro)', 'Descript', 'Kapwing', 'OpusClip', 'VEED'];

for (const width of [375, 768, 1440]) {
  test(`compares five video editors and restores a shareable URL at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.goto('/directory/');
    await page.getByRole('searchbox', { name: 'Search tools' }).fill('video editing');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(page.getByRole('heading', { name: /matching “video editing”/ })).toBeVisible();
    for (const name of editors) await expect(page.getByRole('link', { name, exact: true })).toBeVisible();
    if (width <= 800) {
      await expect(page.getByLabel('Category', { exact: true })).toBeHidden();
      await page.getByRole('button', { name: 'Show filters' }).click();
    }
    await page.getByLabel('Category', { exact: true }).selectOption('Video editing');
    await page.getByRole('button', { name: 'Apply filters' }).click();
    await expect(page).toHaveURL(/category=Video\+editing|category=Video%20editing/);
    for (const name of editors) {
      const control = page.getByRole('checkbox', { name: `Compare ${name}`, exact: true });
      await control.focus();
      await control.press('Space');
      await expect(control).toBeChecked();
    }
    await expect(page.getByText('5 of 5 selected')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const lastResult = await page.locator('.atlas-results').getByRole('checkbox').last().boundingBox();
    const tray = await page.getByRole('link', { name: 'Compare (5)' }).boundingBox();
    expect(lastResult!.y + lastResult!.height).toBeLessThan(tray!.y);

    await page.getByRole('link', { name: 'Compare (5)' }).click();
    const comparison = page.getByRole('region', { name: 'Side-by-side comparison' });
    await expect(comparison.getByRole('columnheader')).toHaveCount(6);
    await page.reload();
    await expect(comparison.getByRole('columnheader')).toHaveCount(6);
    const featureLabels = comparison.getByRole('rowheader');
    await expect(featureLabels.nth(0)).toHaveText('Best for');
    await expect(featureLabels.nth(1)).toHaveText('Pricing');
    await expect(featureLabels.nth(2)).toHaveText('Free access');
    await expect(comparison.getByRole('row', { name: /Watermark-free on free access/ })).toContainText('Unconfirmed');
    await expect(comparison.getByRole('row', { name: /Watermark-free on free access/ })).toContainText('No');
    await expect(comparison.getByText('USD 22.99 / month (annual commitment)')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (width <= 768) {
      const bounds = await comparison.evaluate(node => {
        const feature = node.querySelector('th')!;
        const before = feature.getBoundingClientRect();
        node.scrollLeft = node.scrollWidth;
        node.scrollTop = 180;
        const after = feature.getBoundingClientRect();
        return { x: Math.abs(before.left - after.left), y: Math.abs(before.top - after.top), scrolled: node.scrollLeft > 0 && node.scrollTop > 0 };
      });
      expect(bounds).toEqual({ x: 0, y: 0, scrolled: true });
    }
    const back = page.getByRole('link', { name: 'Back to Video editing' });
    await back.click();
    await expect(page.getByText('5 of 5 selected')).toBeVisible();
    await page.getByRole('button', { name: 'Remove VEED' }).press('Enter');
    await expect(page.getByRole('checkbox', { name: 'Compare VEED' })).not.toBeChecked();
    await page.getByRole('link', { name: 'Compare (4)' }).press('Enter');
    await expect(comparison.getByRole('columnheader')).toHaveCount(5);
    await comparison.getByRole('link', { name: 'Remove Kapwing' }).click();
    await expect(comparison.getByRole('columnheader')).toHaveCount(4);
    expect(page.url()).not.toContain('kapwing');
  });
}

test('blocks a sixth selection and keeps older links and unavailable products usable', async ({ page }) => {
  await page.goto('/directory/?category=Video+editing');
  for (const name of editors) await page.getByRole('checkbox', { name: `Compare ${name}`, exact: true }).check();
  await page.goto('/directory/?q=Aider');
  await expect(page.getByRole('checkbox', { name: 'Compare Aider', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Remove Descript' }).click();
  await expect(page.getByRole('checkbox', { name: 'Compare Aider', exact: true })).toBeEnabled();

  await page.goto('/compare/?tools=aider,ollama,vllm');
  const table = page.getByRole('region', { name: 'Side-by-side comparison' });
  await expect(table.getByRole('columnheader')).toHaveCount(4);
  await expect(table.getByText('Pricing unconfirmed').first()).toBeVisible();
  await page.goto('/compare/?tools=unknown-atlas-tool,aider');
  await expect(page.getByRole('status')).toContainText('Some selected tools are no longer available.');
  await expect(table.getByRole('columnheader', { name: 'Aider' })).toBeVisible();
  await page.goto('/compare/?tools=unknown-atlas-tool');
  await expect(page.getByRole('heading', { name: 'No tools selected' })).toBeVisible();
});

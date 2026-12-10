import { expect, statNumber, test } from './fixtures';

// The unit tests replace the Web Worker with a fake that runs the same code
// on the main thread (jsdom has no workers). This test is the only one that
// proves the real worker file is bundled, starts in a browser, and returns
// results for a large file.

test('analyses the large demo (~28,000 records) in a real Web Worker', async ({ page }) => {
  const workers: string[] = [];
  page.on('worker', (w) => workers.push(w.url()));

  await page.goto('/');
  await page.getByRole('button', { name: /^Load large demo/ }).click();

  // While the worker runs, results are replaced by a progress panel.
  const status = page.getByRole('region', { name: 'Analysis in progress' });
  await expect(status).toBeVisible();
  await expect(status.getByRole('heading')).toHaveText(/^Analysing 2\d,\d{3} records…$/);

  // The page stays usable during the run: the audit log opens straight away.
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: /^Audit log/ }).click();
  await expect(page.locator('.audit li')).toHaveCount(1);
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: /^Overview/ }).click();

  await expect(page.locator('.stats')).toBeVisible({ timeout: 45_000 });
  await expect(status).toHaveCount(0);

  expect(workers.some((url) => /analysis\.worker.*\.js$/.test(url)), `worker started (saw: ${workers.join(', ') || 'none'})`).toBe(true);
  await expect(page.getByText('Background processing is not available')).toHaveCount(0);

  const records = await statNumber(page, 'Records');
  expect(records).toBeGreaterThan(25_000);
  expect(await statNumber(page, 'Duplicate groups')).toBeGreaterThan(0);
  await expect(page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: /^Issues/ })).not.toContainText('…');
});

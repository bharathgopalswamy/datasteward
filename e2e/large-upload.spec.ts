import { demoCsvHeaders, demoRows, generateDemoRecords, toCsv } from '../src/core';
import { expect, statNumber, test } from './fixtures';

// Uploading a large CSV through the file picker. Files over 1 MB are read and
// parsed in the import Web Worker (the unit tests use a fake one), then the
// records go to the analysis worker. This proves both real worker files are
// bundled and work together, and that the records arrive intact.

test('reads a ~4 MB CSV in the import worker, then analyses it in the analysis worker', async ({ page }) => {
  const records = generateDemoRecords({ people: 25_000 });
  const csv = toCsv(demoCsvHeaders(), demoRows(records));
  const buffer = Buffer.from(csv, 'utf8');
  expect(buffer.length).toBeGreaterThan(4 * 1024 * 1024);

  const workers: string[] = [];
  page.on('worker', (w) => workers.push(w.url()));

  await page.goto('/');
  await page.getByLabel('Choose a CSV file').setInputFiles({ name: 'big-crm-export.csv', mimeType: 'text/csv', buffer });

  await expect(page.locator('.file .mono')).toHaveText('big-crm-export.csv', { timeout: 30_000 });
  await expect(page.locator('.stats')).toBeVisible({ timeout: 45_000 });

  expect(workers.some((url) => /import\.worker.*\.js$/.test(url)), `import worker started (saw: ${workers.join(', ')})`).toBe(true);
  expect(workers.some((url) => /analysis\.worker.*\.js$/.test(url)), 'analysis worker started').toBe(true);
  await expect(page.getByText(/Background (reading|processing) is not available/)).toHaveCount(0);

  // Every data row became a record (the demo generator writes no blank lines).
  expect(await statNumber(page, 'Records')).toBe(records.length);
});

test('refuses a file over 20 MB without reading it', async ({ page }) => {
  await page.goto('/');
  const buffer = Buffer.alloc(20 * 1024 * 1024 + 1, 'a');
  await page.getByLabel('Choose a CSV file').setInputFiles({ name: 'huge.csv', mimeType: 'text/csv', buffer });
  await expect(page.getByRole('alert')).toHaveText('The file is larger than 20 MB. Split it into smaller files.');
  await expect(page.getByRole('region', { name: 'Reading file' })).toHaveCount(0);
});

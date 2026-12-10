import { csvLines, download, expect, openTab, statNumber, test } from './fixtures';

// Importing a user's own CSV file through the file picker, as someone would
// with a CRM export. The file is built here, in memory; nothing is uploaded.

const messyCsv = [
  'First Name,Last Name,Email Address,Mobile,Province,Postal Code,Notes',
  'olivia ,MacDonald,OLIVIA.M@EXAMPLE.CA,902 555 0101,nova scotia,b2g2w5,called twice',
  'Olivia,MacDonald,olivia.m@example.ca,(902) 555-0101,NS,B2G 2W5,',
  '=HYPERLINK("http://example.com"),Test,not-an-email,123,ZZ,00000,formula in name',
].join('\n');

const file = (name: string, text: string) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(text, 'utf8') });

test('imports a CSV, maps its columns and reports what it ignored', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Choose a CSV file').setInputFiles(file('crm-export.csv', messyCsv));

  await expect(page.locator('.file .mono')).toHaveText('crm-export.csv');
  await expect(page.locator('.alert').filter({ hasText: 'Ignored columns: Notes' })).toBeVisible();
  expect(await statNumber(page, 'Records')).toBe(3);
  expect(await statNumber(page, 'Records with errors')).toBeGreaterThan(0);

  // The two Olivia rows differ only in formatting: one duplicate group.
  expect(await statNumber(page, 'Duplicate groups')).toBe(1);

  await openTab(page, 'Issues');
  await expect(page.getByText('not-an-email').first()).toBeVisible();
});

test('protects exported CSV cells from running as spreadsheet formulas', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Choose a CSV file').setInputFiles(file('crm-export.csv', messyCsv));
  await openTab(page, 'Export');

  const clean = await download(page, () => page.getByRole('button', { name: /^Cleaned records/ }).click());
  const formulaRow = csvLines(clean.text).find((l) => l.includes('HYPERLINK'))!;
  // The cell starts with an apostrophe, so Excel shows it as text instead of running it.
  expect(formulaRow).toMatch(/,"?'=HYPERLINK/);
});

test('explains why a file cannot be imported', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Choose a CSV file').setInputFiles(file('headers-only.csv', 'First Name,Last Name,Email\n'));
  await expect(page.getByRole('alert')).toHaveText('The file has headers but no data rows.');

  await page.getByLabel('Choose a CSV file').setInputFiles(file('no-names.csv', 'Colour,Size\nred,9\n'));
  await expect(page.getByRole('alert')).toContainText('No name or email column was found');
  // Still on the import screen.
  await expect(page.getByRole('heading', { name: 'Import a contact or applicant export' })).toBeVisible();
});

import { csvLines, download, expect, openTab, stat, statNumber, test } from './fixtures';

// The main workflow a data steward follows, on the built-in demo dataset
// (454 fictional records, generated from a fixed seed so counts are stable):
// import → safe fixes → batch-merge likely duplicates → undo / redo → export.

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Import a contact or applicant export' })).toBeVisible();
  await page.getByRole('button', { name: 'Load demo dataset' }).click();
  await expect(page.locator('.stats')).toBeVisible();
});

test('loads the demo dataset and shows the quality overview', async ({ page }) => {
  await expect(page.locator('.file .mono')).toHaveText('demo-admissions-inquiries.csv');
  expect(await statNumber(page, 'Records')).toBe(454);
  expect(await stat(page, 'Average quality score')).toMatch(/^\d{1,3}\/100$/);
  expect(await statNumber(page, 'Duplicate groups')).toBeGreaterThan(0);
  // Small files are analysed on the page itself: no background-processing warning.
  await expect(page.getByText('Background processing is not available')).toHaveCount(0);
  await expect(page.getByRole('table').first()).toContainText('Rule');
});

test('applies safe fixes, logs them, undoes and redoes them', async ({ page }) => {
  const applyButton = page.getByRole('button', { name: /^Apply \d+ safe fixes$/ });
  const fixes = Number((await applyButton.innerText()).match(/\d+/)![0]);
  expect(fixes).toBeGreaterThan(0);
  const cleanBefore = await statNumber(page, 'Clean records');

  await applyButton.click();
  await expect(page.getByRole('button', { name: 'Apply 0 safe fixes' })).toBeDisabled();
  expect(await statNumber(page, 'Clean records')).toBeGreaterThan(cleanBefore);
  await expect(page.locator('.stat').filter({ hasText: 'Average quality score' }).locator('small')).toContainText('since import');

  await openTab(page, 'Audit log');
  await expect(page.locator('.audit li').first()).toContainText(`Applied ${fixes} formatting fixes`);

  await page.getByRole('button', { name: /^Undo:/ }).click();
  await expect(page.locator('.audit li').first()).toContainText('Undo');
  await expect(page.locator('.audit li').nth(1)).toContainText('Undone by');

  await openTab(page, 'Overview');
  expect(await statNumber(page, 'Clean records')).toBe(cleanBefore);

  // Redo with the keyboard shortcut puts the same fixes back.
  await expect(page.getByRole('button', { name: /^Redo: Applied/ })).toBeEnabled();
  await page.keyboard.press('ControlOrMeta+Shift+Z');
  await expect(page.getByRole('button', { name: 'Apply 0 safe fixes' })).toBeDisabled();
  expect(await statNumber(page, 'Clean records')).toBeGreaterThan(cleanBefore);
  await expect(page.getByRole('button', { name: 'Redo (nothing to redo)' })).toBeDisabled();

  await openTab(page, 'Audit log');
  await expect(page.locator('.audit li').first()).toContainText(`Redid #2 (Applied ${fixes} formatting fixes`);
  await expect(page.locator('.audit li').nth(2)).toContainText('Redone by #4');
});

test('reviews and merges all likely duplicate groups in one step', async ({ page }) => {
  await openTab(page, 'Duplicates');
  await page.getByRole('button', { name: /^Merge all likely \(\d+\)/ }).click();

  const review = page.getByRole('region', { name: 'Review likely merges' });
  await expect(review).toBeVisible();
  const confirm = review.getByRole('button', { name: /^Merge \d+ groups? \(\d+ records\)$/ });
  const [groups, records] = (await confirm.innerText()).match(/\d+/g)!.map(Number);
  expect(groups).toBeGreaterThan(0);

  // Untick one group: it must stay out of the batch.
  await review.getByRole('checkbox').first().uncheck();
  await expect(confirm).toHaveText(new RegExp(`^Merge ${groups - 1} groups?`));
  await review.getByRole('button', { name: 'Select all' }).click();
  await expect(confirm).toHaveText(`Merge ${groups} groups (${records} records)`);
  await confirm.click();

  // Each group of n records becomes 1, so the file shrinks by records − groups.
  await openTab(page, 'Overview');
  expect(await statNumber(page, 'Records')).toBe(454 - (records - groups));
  await expect(page.locator('.stat').filter({ hasText: 'Duplicate groups' }).locator('small')).toHaveText('0 likely');

  await openTab(page, 'Audit log');
  await expect(page.locator('.audit li').first()).toContainText(`Merged ${groups} duplicate groups (${records} records → ${groups})`);

  // The whole batch is one undo step.
  await page.getByRole('button', { name: /^Undo:/ }).click();
  await openTab(page, 'Overview');
  expect(await statNumber(page, 'Records')).toBe(454);
});

test('exports the cleaned records and the audit log as CSV', async ({ page }) => {
  await page.getByRole('button', { name: /^Apply \d+ safe fixes$/ }).click();
  await openTab(page, 'Export');

  const clean = await download(page, () => page.getByRole('button', { name: /^Cleaned records \(CSV, 454 rows\)$/ }).click());
  expect(clean.name).toBe('demo-admissions-inquiries-clean.csv');
  const lines = csvLines(clean.text);
  expect(lines).toHaveLength(1 + 454);
  expect(lines[0]).toMatch(/^Record ID,First name,Last name,Email/i);

  const audit = await download(page, () => page.getByRole('button', { name: /^Audit log \(CSV/ }).click());
  expect(audit.name).toBe('demo-admissions-inquiries-audit.csv');
  // One row per field change, plus the import entry and the header.
  expect(csvLines(audit.text).length).toBeGreaterThan(100);
  expect(audit.text).toContain('auto-fix');

  await expect(page.locator('.summary')).toContainText('Records imported');
});

test('Start over returns to the import screen', async ({ page }) => {
  await page.getByRole('button', { name: 'Start over' }).click();
  await expect(page.getByRole('heading', { name: 'Import a contact or applicant export' })).toBeVisible();
});

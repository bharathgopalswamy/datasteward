import { expect, openTab, test } from './fixtures';

// Field-level merge confidence on the demo dataset, in a real browser.

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Load demo dataset' }).click();
  await expect(page.locator('.stats')).toBeVisible();
  await openTab(page, 'Duplicates');
});

test('the merge editor shows confidence per field and drops to "reviewed" when the reviewer picks', async ({ page }) => {
  const editor = page.getByRole('region', { name: 'Merge editor' });
  await expect(editor.getByRole('status')).toContainText(/^Merge confidence: (high|medium|low)\./);
  // Every row where the records differ carries a confidence badge.
  const differing = editor.locator('tr.differs');
  const n = await differing.count();
  expect(n).toBeGreaterThan(0);
  await expect(editor.locator('tr.differs .badge')).toHaveCount(n);

  // R0081, R0301, R0307 (fixed demo seed): three records, one with first and last name swapped.
  await page.locator('.dupes-list button.group', { hasText: 'R0081' }).first().click();
  await expect(editor.getByRole('status')).toHaveText('Merge confidence: low. Check these 3 fields before merging: Last name, Program, First name.');
  const firstName = editor.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'First name' }) });
  await expect(firstName.locator('.badge')).toHaveText('medium confidence · 2 of 3');
  await expect(firstName).toContainText('First and last name look swapped');
  const program = editor.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'Program' }) });
  await expect(program.locator('.badge')).toHaveText('low confidence · 1 of 3');

  // Picking a value by hand marks it "reviewed" and it no longer counts against the merge.
  await editor.getByLabel('Use Program from R0301').check();
  await expect(program.locator('.badge')).toHaveText('reviewed · 1 of 3');
  await expect(editor.getByRole('status')).toHaveText('Merge confidence: low. Check these 2 fields before merging: Last name, First name.');
});

test('the batch review shows a confidence for every group and can untick the low ones', async ({ page }) => {
  await page.getByRole('button', { name: /^Merge all likely \(\d+\)…$/ }).click();
  const review = page.getByRole('region', { name: 'Review likely merges' });
  const summary = review.locator('.toolbar span').first();
  const low = Number((await summary.innerText()).match(/(\d+) low confidence/)![1]);
  const total = Number((await summary.innerText()).match(/of (\d+) groups/)![1]);
  expect(low).toBeGreaterThan(0);
  expect(low).toBeLessThan(total);
  await expect(review.locator('tbody tr')).toHaveCount(total);

  await review.getByRole('button', { name: 'Untick low-confidence groups' }).click();
  await expect(summary).toContainText(`${total - low} of ${total} groups selected`);
  await expect(review.getByRole('button', { name: /^Merge \d+ groups?/ })).toContainText(`Merge ${total - low} group`);
});

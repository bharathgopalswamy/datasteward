import { devices } from '@playwright/test';
import { expect, openTab, test } from './fixtures';

// Phone-width layout check: no tab should make the page scroll sideways.
// (Wide tables scroll inside their own .table-wrap box instead.)

test.use({ viewport: devices['iPhone 13'].viewport, isMobile: true, hasTouch: true });

const pageOverflow = (page: import('@playwright/test').Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('every tab fits a 390 px wide screen', async ({ page }) => {
  await page.goto('/');
  expect(await pageOverflow(page), 'import screen').toBeLessThanOrEqual(0);

  await page.getByRole('button', { name: 'Load demo dataset' }).click();
  await expect(page.locator('.stats')).toBeVisible();

  for (const tab of ['Overview', 'Issues', 'Duplicates', 'Rules', 'Audit log', 'Export']) {
    await openTab(page, tab);
    expect(await pageOverflow(page), `${tab} tab`).toBeLessThanOrEqual(0);
  }
});

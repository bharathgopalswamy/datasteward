import { expect, test as base, type Download, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

/**
 * Every test fails if the page logs a console error or throws an uncaught
 * exception: a smoke test should catch a broken bundle even when the
 * screen happens to look right.
 */
export const test = base.extend<{ errors: string[] }>({
  errors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(`console: ${m.text()}`);
      });
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
      await use(errors);
      expect(errors, 'no console errors or uncaught exceptions').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/** The value of one tile in the Overview stats row, e.g. "Records" → "454". */
export async function stat(page: Page, label: string): Promise<string> {
  const tile = page.locator('.stat').filter({ has: page.locator('span', { hasText: new RegExp(`^${label}$`) }) });
  return (await tile.locator('strong').innerText()).trim();
}

/** Number shown in a stats tile, with thousands separators removed. */
export async function statNumber(page: Page, label: string): Promise<number> {
  return Number((await stat(page, label)).replace(/[^0-9]/g, ''));
}

/** Opens a tab by its label ("Issues 236" → name starts with "Issues"). */
export async function openTab(page: Page, label: string) {
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: new RegExp(`^${label}`) }).click();
}

/** Clicks a button that starts a download and returns the file's name and text (BOM removed). */
export async function download(page: Page, click: () => Promise<void>): Promise<{ name: string; text: string; download: Download }> {
  const [file] = await Promise.all([page.waitForEvent('download'), click()]);
  const path = await file.path();
  const text = (await readFile(path, 'utf8')).replace(/^﻿/, '');
  return { name: file.suggestedFilename(), text, download: file };
}

/** Rows of a CSV with no quoted line breaks (enough for these checks). */
export const csvLines = (text: string) => text.trim().split(/\r?\n/);

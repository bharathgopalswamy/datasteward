import { defineConfig, devices } from '@playwright/test';

// End-to-end smoke tests run against the production build (`vite build` +
// `vite preview`), not the dev server: they check what a user would actually
// download, including the bundled Web Worker file. See e2e/README.md.
const PORT = 4173;

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  timeout: 60_000,
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // Fixed locale and time zone so number and date formatting match on every machine.
    locale: 'en-CA',
    timezoneId: 'America/Halifax',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `npm run build && npm run preview -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});

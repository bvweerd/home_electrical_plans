import { defineConfig } from '@playwright/test';

const PORT = 8123;
export default defineConfig({
  testDir: 'test/ui',
  outputDir: 'tools/out',
  fullyParallel: true,
  workers: 4,
  retries: 0,
  forbidOnly: !!process.env.CI,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: { baseURL: `http://127.0.0.1:${PORT}/app/`, locale: 'en-GB', screenshot: 'only-on-failure', trace: 'retain-on-failure', launchOptions: { executablePath: process.env.CHROMIUM || undefined } },
  webServer: { command: `node tools/serve.mjs ${PORT}`, url: `http://127.0.0.1:${PORT}/app/`, reuseExistingServer: false },
  projects: [
    { name: 'desktop', use: { browserName: 'chromium', viewport: { width: 1440, height: 900 } } },
    { name: 'tablet', use: { browserName: 'chromium', viewport: { width: 768, height: 1024 }, hasTouch: true }, testMatch: /layout\.spec/ },
    { name: 'mobile', use: { browserName: 'chromium', viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } },
  ],
});

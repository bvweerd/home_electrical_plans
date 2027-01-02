// npm run ui:nextcloud: the app inside a real Nextcloud (tools/nextcloud-server.sh; the first time it downloads 240 MB).
import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'test/nextcloud', outputDir: 'tools/out/nextcloud', workers: 3, fullyParallel: true, forbidOnly: !!process.env.CI, timeout: process.env.CI ? 150_000 : 60_000, expect: { timeout: process.env.CI ? 30_000 : 15_000 }, reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: {
    actionTimeout: 15_000,
    locale: 'en-GB', timezoneId: 'Europe/Amsterdam', viewport: { width: 1280, height: 860 }, screenshot: 'only-on-failure',
    launchOptions: process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {},
  },
  webServer: { command: `bash tools/nextcloud-server.sh ${process.env.NEXTCLOUD_DIR ?? '.cache/nextcloud'}`, url: 'http://127.0.0.1:8130/status.php', gracefulShutdown: { signal: 'SIGTERM', timeout: 3000 }, timeout: 240_000, reuseExistingServer: false },
});

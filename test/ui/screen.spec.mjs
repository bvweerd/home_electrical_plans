// A phone: the panel can have the whole screen, and what happens on the plan brings the plan back. And “Install as an app”.
import { test, expect, openExample, project } from './app.mjs';

const view = (page) => page.evaluate(() => ({ ...window.__canvas.view }));

test.describe('a phone', () => {
  test.use({ viewport: { width: 375, height: 812 }, userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36' });
  test('the largest panel has the screen, and the plan comes back whole', async ({ page }) => {
    await openExample(page); const before = await view(page);
    await page.locator('#sideMore').click(); await expect(page.locator('#canvas')).toBeHidden();
    expect((await page.locator('.side').boundingBox()).height).toBeGreaterThan(650);
    await page.locator('#sideLess').click(); await expect(page.locator('#canvas')).toBeVisible();
    await expect.poll(async () => { const v = await view(page); return [v.k, v.x, v.y].map((n, i) => Math.abs(n - [before.k, before.x, before.y][i]) < 0.01); }).toEqual([true, true, true]);
  });
  test('a message of the checks shows its place on the plan', async ({ page }) => {
    await openExample(page); await page.locator('#tab-checks').click(); await page.locator('#sideMore').click(); await expect(page.locator('#canvas')).toBeHidden();
    await page.locator('#tabbody [data-ids]:not([data-ids=""])').first().click();
    await expect(page.locator('#canvas')).toBeVisible(); expect(Object.values(await view(page)).every(Number.isFinite)).toBe(true);
  });
  test('install as an app: in the menu, with the way to do it, and the focus goes back', async ({ page }) => {
    await openExample(page); await page.locator('#menuBtn').click(); await page.locator('#install').click();
    await expect(page.locator('.tell')).toContainText('Install app'); await page.locator('.tell .primary').click(); await expect(page.locator('#menuBtn')).toBeFocused();
  });
});

test('install as an app: the offer of the browser that comes before the app is ready is kept', async ({ page }) => {
  await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
    const e = /** @type {any} */ (new Event('beforeinstallprompt', { cancelable: true })); e.prompt = async () => { document.title = 'asked'; }; e.userChoice = Promise.resolve({ outcome: 'dismissed' }); window.dispatchEvent(e);
  }));
  await openExample(page); await page.locator('#menuBtn').click(); await page.locator('#install').click(); await expect(page).toHaveTitle('asked');
});

test('the name of the example follows the language, and the 3D button stands on the plan', async ({ page }) => {
  await openExample(page, 'nl'); expect((await project(page)).name).toBe('Voorbeeld: huis met één bouwlaag');
  await page.locator('#see3d').click(); await expect(page.getByRole('dialog', { name: '3D-weergave' })).toBeVisible();
});

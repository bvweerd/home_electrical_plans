// The 3D view and the IFC file.
import fs from 'node:fs';
import { test, expect, openExample } from './app.mjs';

/** How many different colours the picture has: an empty picture has one. */
const colours = (canvas) => canvas.evaluate((el) => { const v = window.__app.view3d; v.draw(); const c = document.createElement('canvas'); c.width = 200; c.height = 150; const g = c.getContext('2d'); g.drawImage(el, 0, 0, 200, 150); const d = g.getImageData(0, 0, 200, 150).data, s = new Set(); for (let i = 0; i < d.length; i += 4) s.add(`${d[i]},${d[i + 1]},${d[i + 2]}`); return s.size; });

test('the 3D view shows the house, turns with the keys and closes', async ({ page }) => {
  await openExample(page);
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: '3D view' }).click();
  const d = page.getByRole('dialog', { name: '3D view' }), canvas = d.getByRole('img', { name: /The house in 3D/ });
  await expect(canvas).toBeFocused();
  expect(await colours(canvas)).toBeGreaterThan(20);
  const yaw = () => page.evaluate(() => window.__app.view3d.camera.yaw), was = await yaw();
  await page.keyboard.press('ArrowRight');
  expect(await yaw()).not.toBe(was);
  const n = () => page.evaluate(() => window.__app.view3d.count.solid), all = await n();
  await d.getByLabel('Conduits').uncheck();
  expect(await n()).toBeLessThan(all);
  await d.getByLabel('Floor').selectOption({ index: 1 });
  await d.getByRole('button', { name: 'Close' }).click();
  await expect(d).toHaveCount(0);
});

test('IFC: a file with the house', async ({ page, isMobile }) => {
  await openExample(page);
  await page.getByRole('button', { name: isMobile ? 'Menu' : 'Print and export' }).click();
  const wait = page.waitForEvent('download');
  await page.getByRole('button', { name: /^IFC/ }).click();
  const f = await wait;
  expect(f.suggestedFilename()).toMatch(/\.ifc$/);
  expect(fs.readFileSync(await f.path(), 'utf8')).toMatch(/^ISO-10303-21;[\s\S]*IFCOUTLET[\s\S]*END-ISO-10303-21;\s*$/);
});

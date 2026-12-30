// The light of a room in Properties, and a wall that is bent there.
import { test, expect, openExample, floor, panel, clickPlan } from './app.mjs';

test('fill in the lumens of a lamp: the room tells what it gives', async ({ page }) => {
  await openExample(page);
  const f = await floor(page), p = f.points.find((x) => x.type === 'ceiling' && f.rooms.find((r) => r.id === x.roomId)?.type === 'kitchen');
  await clickPlan(page, p);
  await panel(page).getByLabel('Light of the lamp (lumen)').fill('800');
  await page.keyboard.press('Tab');
  await page.evaluate((id) => window.__app.store.select([id]), p.roomId);
  await expect(panel(page)).toContainText(/Usual here: 320 to 430 lux/);
  await expect(panel(page)).toContainText(/1 of \d+ lamps have their lumens filled in: 800 lumens/);
});

test('bend a wall: the pieces belong together; too far for its window says so', async ({ page }) => {
  await openExample(page);
  const w = (await floor(page)).walls.find((x) => Math.abs(x.a.x - x.b.x) < 0.01 && Math.abs(x.a.y - x.b.y) > 2.5 && x.a.x > 12);
  await page.evaluate((id) => { window.__app.setMode('plan'); window.__app.store.select([id]); }, w.id);
  const bow = panel(page).getByLabel(/Bow in the middle/);
  await bow.fill('0.8'); await page.keyboard.press('Tab');
  const pieces = async () => (await floor(page)).walls.filter((x) => x.arc);
  expect((await pieces()).length).toBeGreaterThan(3);
  await expect(bow).toHaveValue('0.8');
  await bow.fill('0'); await page.keyboard.press('Tab');
  expect(await pieces()).toHaveLength(0);
  const own = (await floor(page)).openings.map((o) => o.wallId), short = (await floor(page)).walls.find((x) => own.filter((q) => q === x.id).length > 1);
  await page.evaluate(({ id, L }) => { const s = window.__app.store; s.commit(() => { const o = s.project.buildings[0].floors[0].openings.find((q) => q.wallId === id); o.width = L * 0.8; }); s.select([id]); }, { id: short.id, L: Math.hypot(short.a.x - short.b.x, short.a.y - short.b.y) });
  await bow.fill('1'); await page.keyboard.press('Tab');
  await expect(page.locator('#toast')).toContainText('does not fit in a wall that is bent this far');
  expect(await pieces()).toHaveLength(0);
});

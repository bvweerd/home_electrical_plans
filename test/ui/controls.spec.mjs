// Sensors, smart relays and blinds: change a switch, place a blind and its switch, and link them.
import { test, expect, openExample, drawing, floor, panel, tab } from './app.mjs';

const choose = (page, id) => page.evaluate((x) => window.__app.focusIds([x]), id);

test('a smart relay behind a switch: on the drawing, in the checks and on the shopping list', async ({ page }) => {
  await openExample(page);
  const sw = (await floor(page)).points.find((p) => p.type === 'switch');
  await choose(page, sw.id);
  await panel(page).getByLabel('Smart relay behind it (app)').check();
  expect((await floor(page)).points.find((p) => p.id === sw.id)).toMatchObject({ smart: true, pinned: true });
  await tab(page, /Checks/);
  await expect(panel(page)).toContainText('need neutral in their box');
  await tab(page, 'Shopping list');
  await expect(panel(page)).toContainText('Smart relay for a wall box');
});

test('place a blind from the search and link it to its up/down switch', async ({ page }) => {
  await openExample(page);
  for (const type of ['blind', 'blind_switch']) {
    await page.evaluate((k) => window.__app.place('point:', k), type);
    // a free place on a wall that no button covers
    const q = await page.evaluate(() => {
      const f = window.__app.store.floor, { svg, view } = window.__canvas, r = svg.getBoundingClientRect();
      for (const w of f.walls.filter((x) => x.exterior)) for (let s = 0.1; s < 0.95; s += 0.05) {
        const p = { x: w.a.x + (w.b.x - w.a.x) * s, y: w.a.y + (w.b.y - w.a.y) * s }, x = r.left + (p.x - view.x) * view.k, y = r.top + (p.y - view.y) * view.k;
        if (f.points.every((o) => Math.hypot(o.x - p.x, o.y - p.y) > 0.6) && svg.contains(document.elementFromPoint(x, y))) return { x, y };
      }
      return null;
    });
    await page.mouse.click(q.x, q.y);
    await page.keyboard.press('Escape');
  }
  const points = (await floor(page)).points, blind = points.find((p) => p.type === 'blind'), sw = points.find((p) => p.type === 'blind_switch');
  expect(blind && sw).toBeTruthy();
  await choose(page, sw.id);
  await expect(panel(page)).toContainText('Tick the blinds');
  await panel(page).getByRole('checkbox', { name: /Motor of a blind/ }).check();
  expect((await floor(page)).points.find((p) => p.id === sw.id).controls).toEqual([blind.id]);
  await expect(drawing(page).locator(`[data-id="${blind.id}"]`).first()).toBeVisible();
});

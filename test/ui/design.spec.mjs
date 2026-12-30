// The drawing works like a design program: a box to select, copy and paste, Esc, a menu, typed lengths, pinching.
import { test, expect, openExample, drawing, floor, clickPlan, dragPlan, onScreen, mode, panel } from './app.mjs';

const chosen = (page) => page.evaluate(() => [...window.__app.store.selected]);
const view = (page) => page.evaluate(() => ({ ...window.__canvas.view }));
const light = async (page) => (await floor(page)).points.find((x) => x.type === 'ceiling');
const pop = (page) => page.locator('#pop');
const button = (page, name) => pop(page).getByRole('button', { name, exact: false });

test('keys of the browser do nothing to the plan', async ({ page }) => {
  await openExample(page);
  await mode(page, /Floor plan/);
  const before = await floor(page);
  await page.evaluate((id) => window.__app.store.select(id), before.fixtures[0].id);
  const v = await view(page);
  for (const key of ['r', 'f', '-', '=', 's', '1']) await page.evaluate((k) => document.getElementById('canvas').dispatchEvent(new KeyboardEvent('keydown', { key: k, ctrlKey: true, bubbles: true })), key);
  expect(await floor(page)).toEqual(before);
  expect(await view(page)).toEqual(v);
});

test('Esc during a drag puts everything back, without a step to undo', async ({ page }) => {
  await openExample(page);
  const p = await light(page), a = await onScreen(page, p), steps = await page.evaluate(() => window.__app.store.undoStack.length);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(a.x + 40, a.y + 25, { steps: 4 });
  expect((await light(page)).x).not.toBe(p.x);
  await page.keyboard.press('Escape');
  await page.mouse.move(a.x + 60, a.y + 25); await page.mouse.up();
  expect(await light(page)).toEqual(p);
  expect(await page.evaluate(() => window.__app.store.undoStack.length)).toBe(steps);
});

test('a box selects what lies in it, Shift adds; Space moves the plan', async ({ page }) => {
  await openExample(page);
  const f = await floor(page), r = f.rooms.find((x) => x.type === 'bedroom') ?? f.rooms[0], xs = r.poly.map((q) => q.x), ys = r.poly.map((q) => q.y);
  const box = { x0: Math.min(...xs) - 0.5, x1: Math.max(...xs) - 0.4, y0: Math.min(...ys) - 0.5, y1: Math.max(...ys) + 0.5 };
  const v = await view(page);
  await dragPlan(page, { x: box.x0, y: box.y0 }, { x: box.x1, y: box.y1 });
  const inside = [...f.points, ...f.panels, ...f.fixtures].filter((o) => o.x > box.x0 && o.x < box.x1 && o.y > box.y0 && o.y < box.y1).map((o) => o.id);
  expect(inside.length).toBeGreaterThan(2);
  expect((await chosen(page)).sort()).toEqual(inside.sort());
  expect(await view(page)).toEqual(v);
  const other = f.points.find((o) => o.type === 'ceiling' && !inside.includes(o.id));
  await page.keyboard.down('Shift');
  await clickPlan(page, other);
  await page.keyboard.up('Shift');
  expect(await chosen(page)).toHaveLength(inside.length + 1);
  await page.keyboard.press('Escape');
  expect(await chosen(page)).toEqual([]);
  await page.keyboard.down('Space');
  await dragPlan(page, { x: box.x0, y: box.y0 }, { x: box.x0 + 1, y: box.y0 });
  await page.keyboard.up('Space');
  expect((await view(page)).x).toBeCloseTo(v.x - 1, 1);
});

test('a click in a room of the floor plan selects the room', async ({ page }) => {
  await openExample(page);
  await mode(page, /Floor plan/);
  const r = (await floor(page)).rooms.find((x) => x.type === 'hall'), c = { x: Math.min(...r.poly.map((q) => q.x)) + 0.25, y: Math.max(...r.poly.map((q) => q.y)) - 0.25 };
  await page.evaluate((id) => { window.__app.store.select(id); window.__canvas.fitSelection(); window.__app.store.select([]); }, r.id);
  await clickPlan(page, c);
  expect(await chosen(page)).toEqual([r.id]);
});

test('select all, copy, paste, cut; one step each to undo', async ({ page }) => {
  await openExample(page);
  const f = await floor(page), p = await light(page), n = f.points.length;
  await drawing(page).focus();
  await page.keyboard.press('Control+a');
  expect(await chosen(page)).toHaveLength(n + f.panels.length + f.fixtures.length);
  await clickPlan(page, p);
  await page.evaluate((id) => window.__app.store.select(id), p.id);
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await page.keyboard.press('Control+v');
  const now = (await floor(page)).points;
  expect(now).toHaveLength(n + 2);
  expect(now.at(-1).x).toBeCloseTo(p.x + 0.6, 2);
  await page.keyboard.press('Control+x');
  expect((await floor(page)).points).toHaveLength(n + 1);
  await page.keyboard.press('Control+v');
  expect((await floor(page)).points.at(-1).x).toBeCloseTo(p.x + 0.6, 2); // back at its place
  await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z');
  expect((await floor(page)).points).toHaveLength(n + 2);
});

test('Alt + drag leaves the original and moves a copy', async ({ page }) => {
  await openExample(page);
  const n = (await floor(page)).points.length, p = await light(page);
  await page.keyboard.down('Alt');
  await dragPlan(page, p, { x: p.x + 0.7, y: p.y });
  await page.keyboard.up('Alt');
  const now = (await floor(page)).points;
  expect(now).toHaveLength(n + 1);
  expect(now.find((x) => x.id === p.id)).toEqual(p);
  expect(now.at(-1).x).toBeCloseTo(p.x + 0.7, 1);
  expect(await chosen(page)).toEqual([now.at(-1).id]);
  await page.keyboard.press('Control+z');
  expect((await floor(page)).points).toHaveLength(n);
});

test('the menu of the right mouse button: the same type, line up, paste here', async ({ page }) => {
  await openExample(page);
  const f = await floor(page), p = await light(page), lights = f.points.filter((x) => x.type === 'ceiling');
  await clickPlan(page, p, { button: 'right' });
  await button(page, 'Select the same type').click();
  expect((await chosen(page)).sort()).toEqual(lights.map((x) => x.id).sort());
  const bar = page.getByRole('toolbar', { name: 'What is selected' });
  await bar.getByRole('button', { name: 'Line up and spread out' }).click();
  await button(page, 'Upper sides').click();
  const top = Math.min(...lights.map((x) => x.y));
  for (const x of (await floor(page)).points.filter((q) => q.type === 'ceiling')) expect(x.y).toBeCloseTo(top, 1);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Escape');
  await clickPlan(page, p, { button: 'right' });
  await expect(button(page, 'Duplicate')).toBeFocused();
  await button(page, 'Copy').click();
  const at = { x: p.x + 0.6, y: p.y + 0.6 };
  await clickPlan(page, at, { button: 'right' });
  await button(page, 'Paste here').click();
  expect((await floor(page)).points.at(-1)).toMatchObject({ type: 'ceiling', x: expect.closeTo(at.x, 1), y: expect.closeTo(at.y, 1) });
});

test('type the length of a wall, and the distance of a drag', async ({ page }) => {
  await openExample(page);
  await mode(page, /Floor plan/);
  const n = (await floor(page)).walls.length;
  await drawing(page).focus();
  await page.keyboard.press('w');
  await clickPlan(page, { x: 1, y: 9.6 });
  const q = await onScreen(page, { x: 2, y: 9.62 });
  await page.mouse.move(q.x, q.y);
  await page.keyboard.type('2,35');
  await expect(drawing(page)).toContainText('2.35');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  const walls = (await floor(page)).walls, w = walls.at(-1);
  expect(walls).toHaveLength(n + 1);
  expect(w.b.x - w.a.x).toBeCloseTo(2.35, 3); expect(w.b.y).toBeCloseTo(w.a.y, 3);
  await page.keyboard.press('Escape');
  await mode(page, /Points/);
  const p = await light(page), a = await onScreen(page, p);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(a.x + 20, a.y + 3, { steps: 3 });
  await page.keyboard.type('0.42'); await page.keyboard.press('Enter'); await page.mouse.up();
  expect(await light(page)).toMatchObject({ x: expect.closeTo(p.x + 0.42, 3), y: p.y });
});

test('measure between two corners of a room; the plan does not change', async ({ page }) => {
  await openExample(page);
  const before = await floor(page), r = before.rooms.find((x) => x.type === 'kitchen'), [a, b] = r.poly.toSorted((p, q) => q.y - p.y).slice(0, 2).sort((p, q) => p.x - q.x), L = Math.hypot(b.x - a.x, b.y - a.y).toFixed(2);
  await page.getByRole('button', { name: 'Measure', exact: true }).click();
  await clickPlan(page, { x: a.x + 0.04, y: a.y - 0.03 });
  await clickPlan(page, { x: b.x - 0.04, y: b.y - 0.03 });
  await expect(page.locator('#canvas .measure')).toContainText(L);
  expect(await floor(page)).toEqual(before);
  await page.keyboard.press('Escape');
  await expect(page.locator('#canvas .measure')).toHaveCount(0);
});

test('layers: a lock and a hidden layer hold per mode and after a reload', async ({ page }) => {
  await openExample(page);
  const box = page.locator('#layers'), p = await light(page);
  await page.getByRole('button', { name: 'Layers', exact: true }).click();
  await box.getByRole('button', { name: 'Lock: Points' }).click();
  await box.getByText('Furniture', { exact: true }).click();
  await expect(box.getByRole('checkbox', { name: 'Furniture' })).not.toBeChecked();
  await page.getByRole('button', { name: 'Layers', exact: true }).click();
  await clickPlan(page, p);
  expect(await chosen(page)).toEqual([]);
  await mode(page, /Site/);
  await mode(page, /Points/);
  await page.reload();
  await expect(drawing(page)).toContainText('Kök');
  await expect(page.locator('#canvas .fixture')).toHaveCount(0);
  await page.getByRole('button', { name: 'Layers', exact: true }).click();
  await box.getByRole('button', { name: 'Usual layers of this mode' }).click();
  await expect(page.locator('#canvas .fixture')).not.toHaveCount(0);
  await page.getByRole('button', { name: 'Layers', exact: true }).click();
  await clickPlan(page, p);
  expect(await chosen(page)).toEqual([p.id]);
});

test('Ctrl + K: find something to place; it stays in the tool bar', async ({ page }) => {
  await openExample(page);
  await page.keyboard.press('Control+k');
  const find = page.getByRole('dialog', { name: 'Find and do' });
  await find.getByRole('combobox').fill('dimm');
  await expect(find.getByRole('option')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(find).toBeHidden();
  await expect(page.locator('#tools [data-arg=dimmer]')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Control+k');
  await find.getByRole('combobox').fill('kok'); // without the dots of Kök
  await find.getByRole('option', { name: /^Kök/ }).first().click();
  await expect(panel(page).getByRole('heading', { name: 'Kök' })).toBeVisible();
});

test('the scale of the view, and scrolling that moves the plan', async ({ page }) => {
  await openExample(page);
  await page.getByRole('button', { name: 'Scale and view' }).click();
  await button(page, '1:100').click();
  await expect(page.locator('#zoomScale')).toHaveText('1:100');
  await page.getByRole('button', { name: 'Scale and view' }).click();
  await button(page, 'Scrolling moves the plan').click();
  const v = await view(page), c = await drawing(page).boundingBox();
  await page.evaluate(({ x, y }) => document.getElementById('canvas').dispatchEvent(new WheelEvent('wheel', { deltaX: 30, deltaY: 60, clientX: x, clientY: y, cancelable: true })), { x: c.x + 50, y: c.y + 50 });
  const w = await view(page);
  expect(w.k).toBe(v.k); expect(w.y).toBeGreaterThan(v.y); expect(w.x).toBeGreaterThan(v.x);
});

test('routes: the group under the pointer stands out before a click', async ({ page }) => {
  await openExample(page);
  await mode(page, /Routes/);
  const q = await onScreen(page, await light(page));
  await page.mouse.move(q.x, q.y); await page.mouse.move(q.x + 1, q.y);
  await expect(page.locator('#canvas .runs .faint').first()).toBeAttached();
  await page.mouse.move(q.x, 5);
  await expect(page.locator('#canvas .faint')).toHaveCount(0);
});

test('routes: the way to the consumer unit is an arrow; a click on it shows the whole group', async ({ page }) => {
  await openExample(page);
  await mode(page, /Routes/);
  const arrows = page.locator('#canvas .home'), n = await arrows.count(), before = await floor(page);
  expect(n).toBeGreaterThan(10);
  // the first one that no button lies over (on a phone the buttons cover a part of the plan)
  const { key, x, y } = await arrows.evaluateAll((all) => {
    for (const el of all) {
      const b = el.querySelector('text').getBoundingClientRect(), x = b.x + b.width / 2, y = b.y + b.height / 2;
      if (document.elementFromPoint(x, y)?.closest('.home') === el) return { key: el.closest('[data-circuit]').dataset.circuit, x, y };
    }
  });
  await page.mouse.click(x, y);
  expect(await page.evaluate(() => window.__app.focusRun)).toBe(key);
  await expect(page.locator('#canvas .run-group.on .home')).toHaveCount(0);
  await expect(page.locator('#canvas .run-group.on .runlen').first()).toBeAttached();
  expect(await floor(page)).toEqual(before);
});

test('the side panel gets wider and stays so', async ({ page, isMobile }) => {
  test.skip(isMobile, 'on a phone the panel lies under the drawing');
  await openExample(page);
  const bar = page.getByRole('separator', { name: 'Width of the panel' }), b = await bar.boundingBox();
  await page.mouse.move(b.x + 3, b.y + 200); await page.mouse.down(); await page.mouse.move(b.x - 77, b.y + 200, { steps: 3 }); await page.mouse.up();
  const width = async () => (await page.getByRole('complementary', { name: 'Details' }).boundingBox()).width;
  expect(await width()).toBeCloseTo(520, 0);
  await page.reload();
  await expect(drawing(page)).toContainText('Kök');
  expect(await width()).toBeCloseTo(520, 0);
});

test('two fingers zoom, one finger moves the plan, a tap places', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'needs a touch screen');
  await openExample(page);
  const cdp = await page.context().newCDPSession(page), box = await drawing(page).boundingBox(), n = (await floor(page)).points.length;
  const touch = (type, ...pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x: box.x + x, y: box.y + y, id })) });
  // also while something is being placed: the first finger of a pinch places nothing
  await page.getByRole('button', { name: 'Ceiling', exact: true }).click();
  const v = await view(page);
  await touch('touchStart', [120, 150]); await touch('touchStart', [120, 150], [180, 150]);
  for (const x of [200, 220, 240]) await touch('touchMove', [120, 150], [x, 150]);
  await touch('touchEnd');
  expect((await view(page)).k).toBeCloseTo(v.k * 2, 0);
  expect((await floor(page)).points).toHaveLength(n);
  const w = await view(page);
  await touch('touchStart', [120, 150]); await touch('touchMove', [150, 150]); await touch('touchMove', [180, 150]); await touch('touchEnd');
  expect((await view(page)).x).toBeCloseTo(w.x - 60 / w.k, 1);
  expect((await floor(page)).points).toHaveLength(n);
  await page.evaluate(() => window.__canvas.fit());
  const r = (await floor(page)).rooms.find((x) => x.type === 'kitchen').poly, q = await onScreen(page, { x: r[0].x + 1, y: r[0].y + 2.6 });
  await page.touchscreen.tap(q.x, q.y);
  expect((await floor(page)).points).toHaveLength(n + 1);
});

test('the drawing keeps its place when the position of the pointer appears in the bar', async ({ page, isMobile }) => {
  test.skip(isMobile, 'on a phone there is no such bar');
  await openExample(page);
  const jumps = [];
  for (const mode of ['plan', 'points', 'routes']) for (let width = 1000; width <= 1600; width += 40) {
    await page.setViewportSize({ width, height: 900 });
    const [empty, full] = await page.evaluate((m) => {
      const a = window.__app, high = () => document.querySelector('#canvas').getBoundingClientRect().height;
      a.setMode(m); a.status('');
      const was = high();
      a.status('123.45, 123.45 m');
      return [was, high()];
    }, mode);
    if (empty !== full) jumps.push(`${mode} at ${width}`);
  }
  expect(jumps).toEqual([]);
});

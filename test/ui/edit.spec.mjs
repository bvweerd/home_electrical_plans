// Working on one object: pick it in the drawing or the list, and change it in the side panel, by dragging or by key.
import { test, expect, openExample, drawing, project, floor, clickPlan, dragPlan, onScreen, mode, tab, panel, press } from './app.mjs';

const point = async (page, type) => (await floor(page)).points.find((x) => x.type === type);
const again = async (page, o) => (await floor(page)).points.find((x) => x.id === o.id);

test('click a point: only that point in the panel, moved by its distance to the corner', async ({ page }) => {
  await openExample(page);
  const o = await point(page, 'worktop_outlet');
  await clickPlan(page, o);
  await expect(panel(page).getByRole('heading', { name: 'Worktop outlet' })).toBeVisible();
  await expect(panel(page)).toContainText('Kök, upper wall');
  const field = page.getByLabel('From the left corner (m)');
  const was = parseFloat(await field.inputValue());
  await field.fill('0.85');
  await page.keyboard.press('Tab');
  await expect(drawing(page)).toContainText('0.85');
  expect((await again(page, o)).x).toBeCloseTo(o.x + 0.85 - was, 2);
  await page.getByRole('button', { name: 'Undo' }).click();
  expect((await again(page, o)).x).toBe(o.x);
});

test('a value that is not possible is refused and the old one comes back', async ({ page }) => {
  await openExample(page);
  const o = await point(page, 'worktop_outlet');
  await clickPlan(page, o);
  for (const v of ['9', '']) {
    await page.getByLabel('Height (m, box centre)').fill(v);
    await page.keyboard.press('Tab');
    await expect(page.getByLabel('Height (m, box centre)')).toHaveValue(String(o.h));
  }
  expect(await again(page, o)).toEqual(o);
});

test('the distances follow while a point is dragged', async ({ page }) => {
  await openExample(page);
  const o = await point(page, 'worktop_outlet');
  const a = await onScreen(page, o), b = await onScreen(page, { x: o.x + 0.5, y: o.y });
  await clickPlan(page, o);
  const field = page.getByLabel('From the left corner (m)'), was = await field.inputValue();
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await expect(field).not.toHaveValue(was);
  await expect(drawing(page)).toContainText(await field.inputValue());
  await page.mouse.up();
});

test('drag the handle of a door: one end moves, the other stays', async ({ page }) => {
  await openExample(page);
  await mode(page, /Floor plan/);
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  const f = await floor(page), o = f.openings.filter((x) => x.kind === 'window').sort((p, q) => q.width - p.width)[0], w = f.walls.find((x) => x.id === o.wallId);
  const len = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y), at = (s) => ({ x: w.a.x + (w.b.x - w.a.x) * s / len, y: w.a.y + (w.b.y - w.a.y) * s / len });
  await page.evaluate((id) => { window.__app.focusIds([id]); const c = window.__canvas, r = c.svg.getBoundingClientRect(), p = document.querySelector('.handle.size circle'); c.view.x = +p.getAttribute('cx') - r.width / 2 / c.view.k; c.view.y = +p.getAttribute('cy') - r.height / 2 / c.view.k; c.render(); }, o.id);
  await dragPlan(page, at(o.t - o.width / 2), at(o.t - o.width / 2 + 0.3));
  const n = (await floor(page)).openings.find((x) => x.id === o.id);
  expect(n.width).toBeCloseTo(o.width - 0.3, 1);
  expect(n.t + n.width / 2).toBeCloseTo(o.t + o.width / 2, 2);
});

test('choose how a door opens from pictures', async ({ page }) => {
  await openExample(page);
  await mode(page, /Floor plan/);
  await page.getByLabel('Search').fill('door');
  await panel(page).getByRole('button', { name: /^Door/ }).first().click();
  const other = panel(page).getByRole('group', { name: 'Opens' }).getByRole('button', { pressed: false }).first();
  const name = await other.getAttribute('aria-label');
  await other.click();
  await expect(panel(page).getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect((await floor(page)).openings.filter((x) => x.swing).length).toBeGreaterThan(0);
});

test('find outlets in the list and change them all at once', async ({ page }) => {
  await openExample(page);
  await page.getByLabel('Search').fill('worktop outlet');
  const found = (await floor(page)).points.filter((x) => x.type === 'worktop_outlet');
  await page.getByRole('button', { name: `Select these ${found.length}` }).click();
  await page.getByLabel('Height (m, box centre)').fill('1.2');
  await page.keyboard.press('Tab');
  await expect.poll(async () => (await floor(page)).points.filter((x) => x.type === 'worktop_outlet').map((x) => x.h)).toEqual(found.map(() => 1.2));
  await page.getByRole('button', { name: 'Undo' }).click();
  expect((await floor(page)).points.filter((x) => x.type === 'worktop_outlet')).toEqual(found);
});

test('keyboard only: pick, move, edit and go back', async ({ page }) => {
  await openExample(page);
  await drawing(page).focus();
  await page.keyboard.press('PageDown');
  await page.keyboard.press('PageDown');
  const id = await page.evaluate(() => [...window.__app.store.selected][0]);
  const get = async () => (await floor(page)).points.concat((await floor(page)).panels).find((x) => x.id === id);
  await expect(page.locator('#say')).not.toBeEmpty();
  const before = await get();
  await page.keyboard.down('ArrowRight'); await page.keyboard.down('ArrowRight'); await page.keyboard.up('ArrowRight');
  await page.keyboard.down('ArrowDown'); await page.keyboard.up('ArrowDown');
  const after = await get();
  expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeGreaterThan(0.005);
  await page.keyboard.press('Enter');
  await expect(panel(page).locator('input:focus, select:focus')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(drawing(page)).toBeFocused();
});

test('a group: open it from the list, change it, and see the automatic value', async ({ page }) => {
  await openExample(page);
  await tab(page, 'Groups');
  await panel(page).getByRole('button', { name: /Dishwasher/ }).click();
  await expect(panel(page).getByRole('heading', { name: /Dishwasher/ })).toBeVisible();
  await panel(page).getByText('More options').click();
  await page.getByLabel('Cable', { exact: true }).selectOption('3G2.5');
  await expect.poll(async () => Object.values((await project(page)).overrides).map((x) => x.cable)).toEqual(['3G2.5']);
  await page.getByLabel('Cable', { exact: true }).selectOption({ index: 0 });
  await expect.poll(async () => (await project(page)).overrides).toEqual({});
  await page.getByRole('button', { name: /All groups/ }).click();
  await expect(panel(page).getByRole('button', { name: /Dishwasher/ })).toBeFocused();
});

test('arrange the consumer unit: a row opens for editing', async ({ page }) => {
  await openExample(page);
  await tab(page, 'Panel');
  await expect(panel(page).getByLabel('RCD', { exact: true })).toHaveCount(0);
  await panel(page).getByRole('button', { name: /Dishwasher/ }).click();
  await page.getByLabel('RCD', { exact: true }).selectOption('RCBO');
  await expect.poll(async () => Object.values((await project(page)).overrides).map((x) => x.rcd)).toEqual(['RCBO']);
});

test('settings: saving without a change changes nothing, a wrong value in a closed part is shown', async ({ page }) => {
  await openExample(page);
  const settings = async () => { const s = (await project(page)).settings; return { ...s, stores: s.stores.sort() }; };
  const before = await settings();
  const dialog = page.getByRole('dialog');
  await press(page, 'Settings');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  expect(await settings()).toEqual(before);
  await press(page, 'Settings');
  const part = dialog.getByRole('group', { name: '1. House and supply' });
  await part.getByText('More options').click();
  await page.getByLabel('Ceiling height (m)').fill('0');
  await part.getByText('More options').click();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByLabel('Ceiling height (m)')).toBeVisible();
  expect(await settings()).toEqual(before);
});

test('Enter in a field of a dialog keeps what was typed', async ({ page }) => {
  await openExample(page);
  await press(page, 'Settings');
  const pv = page.locator('dialog [name="pvKw"]');
  await pv.evaluate((el) => { for (let d = el.closest('details'); d; d = d.parentElement.closest('details')) d.open = true; });
  await pv.fill('7.5');
  await pv.press('Enter');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect.poll(async () => (await project(page)).settings.pvKw).toBe(7.5);
});

test('furniture lines up while it is dragged; the bar at it copies, turns and deletes', async ({ page }) => {
  await openExample(page);
  await mode(page, /Floor plan/);
  const f = await floor(page), a = f.fixtures.find((x) => x.type === 'island') ?? f.fixtures.toSorted((p, q) => q.w * q.d - p.w * p.d)[0], b = f.fixtures.find((x) => x.roomId === a.roomId && x !== a);
  await clickPlan(page, a);
  const bar = page.getByRole('toolbar', { name: 'What is selected' }); await expect(bar).toBeVisible();
  const from = await onScreen(page, a), to = await onScreen(page, { x: b.x + 0.04, y: a.y + 0.25 });
  await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move((from.x + to.x) / 2, to.y, { steps: 3 }); await page.mouse.move(to.x, to.y, { steps: 3 });
  await expect(page.locator('#canvas .guides line').first()).toBeAttached(); await expect(bar).toBeHidden();
  await page.mouse.up(); await expect(page.locator('#canvas .guides')).toHaveCount(0);
  const now = () => floor(page).then((x) => x.fixtures), count = f.fixtures.length, rot = a.rot ?? 90;
  await bar.getByRole('button', { name: /Rotate/ }).click(); expect((await now()).find((x) => x.id === a.id).rot).toBe((rot + 90) % 360);
  await bar.getByRole('button', { name: 'Duplicate' }).click(); expect(await now()).toHaveLength(count + 1);
  await bar.getByRole('button', { name: 'Delete' }).click(); expect(await now()).toHaveLength(count); await expect(bar).toBeHidden();
});

test('a door is shown where it would come before the click', async ({ page }) => {
  await openExample(page);
  await mode(page, /Floor plan/);
  await page.keyboard.press('d');
  const w = (await floor(page)).walls.filter((x) => !x.exterior).sort((p, q) => Math.hypot(q.b.x - q.a.x, q.b.y - q.a.y) - Math.hypot(p.b.x - p.a.x, p.b.y - p.a.y))[0], q = await onScreen(page, { x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 });
  await page.mouse.move(q.x, q.y); await expect(page.locator('#canvas .ghost')).toBeAttached();
});

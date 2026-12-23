// The core tasks end to end, on a desktop and a phone.
import fs from 'node:fs';
import path from 'node:path';
import { test, expect, openExample, drawing, project, floor, clickPlan, dragPlan, mode, tab, panel } from './app.mjs';

test('start from a template: points, groups and a priced list appear', async ({ page }) => {
  await page.goto('?lang=en');
  await page.getByRole('button', { name: /Start from a template/ }).click();
  await page.getByLabel('Floors').selectOption('2');
  await page.getByLabel('Variant').fill('7');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('status')).toContainText(/Suggested: \d+ points in \d+ groups/);
  const p = await project(page);
  expect(p.buildings[0].floors).toHaveLength(2);
  await tab(page, 'Shopping list');
  await expect(panel(page)).toContainText(/Material, cheapest store per item\s*[\d\s]+ kr/);
  await tab(page, /Checks/);
  await expect(panel(page)).toContainText('Not checked by this app');
});

test('add a point from the toolbar, delete it, undo', async ({ page }) => {
  await openExample(page);
  const f = await floor(page), kitchen = f.rooms.find((r) => r.type === 'kitchen').poly;
  const n = f.points.length;
  await page.getByRole('button', { name: 'Ceiling', exact: true }).click();
  await clickPlan(page, { x: kitchen[0].x + 1, y: kitchen[0].y + 2.6 });
  expect((await floor(page)).points).toHaveLength(n + 1);
  await page.keyboard.press('Control+z');
  expect((await floor(page)).points).toHaveLength(n);
  await page.getByRole('button', { name: /Redo/ }).click();
  expect((await floor(page)).points).toHaveLength(n + 1);
});

test('a moved point stays where it is put after a reload and when the suggestions run again', async ({ page }) => {
  await openExample(page);
  const p = (await floor(page)).points.find((x) => x.type === 'ceiling');
  await dragPlan(page, p, { x: p.x + 0.8, y: p.y + 0.3 });
  const moved = (await floor(page)).points.find((x) => x.id === p.id);
  expect(moved.pinned).toBe(true);
  expect(moved.x).toBeCloseTo(p.x + 0.8, 1);
  await page.reload();
  await expect(drawing(page)).toContainText('Kök');
  await page.getByRole('button', { name: 'Suggest', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('were kept');
  expect((await floor(page)).points.find((x) => x.id === p.id)).toMatchObject({ x: moved.x, y: moved.y });
});

test('drag a wall: the room follows; draw a wall and undo it', async ({ page }) => {
  await openExample(page);
  await mode(page, /Floor plan/);
  const f = await floor(page);
  const w = f.walls.find((x) => !x.exterior && Math.abs(x.a.x - x.b.x) < 0.01 && Math.abs(x.a.y - x.b.y) > 3);
  const at = { x: w.a.x, y: (w.a.y + w.b.y) / 2 + 0.55 };
  await dragPlan(page, at, { x: at.x + 0.5, y: at.y });
  const g = await floor(page);
  expect(g.walls.find((x) => x.id === w.id).a.x).toBeCloseTo(w.a.x + 0.5, 1);
  expect(g.rooms).not.toEqual(f.rooms);
  await page.keyboard.press('Control+z');
  const back = await floor(page);
  expect(back.walls).toEqual(f.walls);
  expect(back.points).toEqual(f.points); // one step back, not more
  await page.getByRole('button', { name: /^Wall/ }).click();
  await clickPlan(page, { x: 1, y: 9.6 });
  await clickPlan(page, { x: 3, y: 9.6 });
  await page.keyboard.press('Enter');
  expect((await floor(page)).walls).toHaveLength(f.walls.length + 1);
});

test('change the main fuse in the settings: the checks follow, reload keeps it', async ({ page }) => {
  await openExample(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Main fuse (A)').selectOption('16');
  await page.getByRole('button', { name: 'Save' }).last().click();
  expect((await project(page)).settings.mainFuse).toBe(16);
  await page.reload();
  await expect(drawing(page)).toContainText('Kök');
  expect((await project(page)).settings.mainFuse).toBe(16);
});

test('add a garage: it gets a sub-panel with its own feed', async ({ page }) => {
  await openExample(page);
  await page.getByRole('button', { name: '+ Building' }).click();
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Ground floor' })).toHaveCount(2);
  await tab(page, 'Panel');
  await page.getByLabel('RCD in the main panel').selectOption('rcd300s');
  await expect.poll(async () => (await project(page)).buildings[1].feed?.rcd).toBe('rcd300s');
});

test('save to a file and open it again; a wrong file leaves the plan alone', async ({ page }) => {
  await openExample(page);
  const before = await project(page);
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save' }).click()]);
  const saved = fs.readFileSync(await file.path());
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.locator('#fileOpen').setInputFiles({ name: 'plan.json', mimeType: 'application/json', buffer: saved });
  await expect(page.getByRole('status')).toContainText('Opened.');
  expect(await project(page)).toEqual(before);
  for (const text of ['not json', '[1, 2]']) {
    await page.locator('#fileOpen').setInputFiles({ name: 'other.json', mimeType: 'application/json', buffer: Buffer.from(text) });
    await expect(page.getByRole('status')).toContainText('This file is not a plan.');
  }
  expect(await project(page)).toEqual(before);
});

test('a share link opens the plan without replacing the own one', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openExample(page);
  await page.getByLabel('Project name').fill('Shared house');
  await page.keyboard.press('Tab');
  await page.getByRole('button', { name: 'Copy link' }).click();
  await expect(page.getByRole('status')).toContainText('Link copied');
  const link = await page.evaluate(() => navigator.clipboard.readText());
  await page.getByLabel('Project name').fill('My own house');
  await page.keyboard.press('Tab');
  await page.evaluate(() => window.__app.store.flush());
  const other = await context.newPage();
  await other.goto(link);
  await expect(other.getByLabel('Project name')).toHaveValue('Shared house');
  await other.goto('?lang=en');
  await expect(other.getByLabel('Project name')).toHaveValue('My own house');
});

test('import a floor plan image, also when the text recognition cannot be loaded', async ({ page, context }) => {
  // no real external service: the recognition answers with an error
  await context.route('https://cdn.jsdelivr.net/**', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: 'export default { createWorker: async () => { throw new Error("offline"); } };' }));
  await openExample(page);
  await page.locator('#fileImport').setInputFiles(path.resolve('docs/img/example-floorplan.png'));
  await expect(page.getByRole('status')).toContainText(/13 walls, 17 doors and windows, 7 rooms found/, { timeout: 20_000 });
  // no names were read: the app asks which rooms these are and leaves the unknown ones empty
  const suggest = () => page.getByRole('button', { name: 'Suggest', exact: true });
  await suggest().first().click();
  const ask = page.getByRole('dialog');
  await expect(ask).toContainText('Which rooms are these?');
  await expect(ask.getByRole('combobox')).toHaveCount(7);
  await ask.getByRole('combobox').nth(0).selectOption('hall');
  await ask.getByRole('combobox').nth(1).selectOption('bathroom');
  await ask.getByRole('button', { name: 'Suggest' }).click();
  await expect(page.getByRole('status')).toContainText('5 rooms without a type stayed empty');
  const f = await floor(page);
  expect(f.rooms.map((r) => r.type)).toEqual(['hall', 'bathroom', null, null, null, null, null]);
  expect(f.fixtures.filter((x) => x.type.startsWith('bed'))).toEqual([]);
  expect(f.panels.some((x) => x.kind === 'main')).toBe(true);
});

test('a deleted suggestion stays away until it is asked for again', async ({ page }) => {
  await openExample(page);
  const f = await floor(page), p = f.points.find((x) => x.type === 'ceiling'), n = f.points.length;
  await clickPlan(page, p);
  await page.keyboard.press('Delete');
  await page.getByRole('button', { name: 'Suggest', exact: true }).first().click();
  await page.reload();
  await expect(drawing(page)).toContainText('Kök');
  await page.getByRole('button', { name: 'Suggest', exact: true }).first().click();
  expect((await floor(page)).points).toHaveLength(n - 1);
  await expect(panel(page)).toContainText('Suggestions you deleted here stay away: 1.');
  await page.getByRole('button', { name: 'Suggest them again' }).click();
  expect((await floor(page)).points).toHaveLength(n);
});

test('the drawings open as A3 sheets, numbered, with the north from the settings', async ({ page }) => {
  await openExample(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.locator('dialog [name=north]').fill('45');
  await page.locator('dialog').getByRole('button', { name: 'Save' }).click();
  const [set] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', { name: 'Drawings', exact: true }).click()]);
  await expect(set.getByRole('button', { name: 'Print / save as PDF' })).toBeVisible();
  const first = set.locator('.page svg.a3').first();
  await expect(first).toContainText('E60-01');
  await expect(first).toContainText('sheet 1/');
  await expect(first.locator('.north')).toHaveAttribute('transform', /rotate\(45\)/);
  await expect(first.locator('.dims')).toHaveCount(1);
  // measured as drawn: no text stands over another one
  const over = await set.evaluate(() => [...document.querySelectorAll('.page')].flatMap((sheet) => {
    const all = [...sheet.querySelectorAll('svg text')].filter((e) => e.textContent.trim()).map((e) => { const b = e.getBoundingClientRect(), k = b.height * 0.22; return { s: e.textContent, x0: b.left, x1: b.right, y0: b.top + k, y1: b.bottom - k }; });
    return all.flatMap((p, i) => all.slice(i + 1).filter((q) => Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0) > 0.7 && Math.min(p.y1, q.y1) - Math.max(p.y0, q.y0) > 0.7).map((q) => `${p.s} × ${q.s}`));
  }));
  expect(over).toEqual([]);
});

test('the report opens in its own window with drawing, schedule and disclaimer', async ({ page }) => {
  await openExample(page);
  const [report] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', { name: 'Report / print' }).click()]);
  await expect(report.getByRole('button', { name: 'Print / save as PDF' })).toBeVisible();
  await expect(report.getByRole('heading', { name: 'Example: one-storey house' })).toBeVisible();
  await expect(report.locator('body')).toContainText('registered electrical installation company');
});

test('on site: tick off a point', async ({ page }) => {
  await openExample(page);
  await mode(page, /Site/);
  const p = (await floor(page)).points.find((x) => x.type === 'ceiling');
  await clickPlan(page, p);
  expect((await floor(page)).points.find((x) => x.id === p.id).progress).toBe('rough');
});

test('switch the language', async ({ page }) => {
  await openExample(page);
  await page.getByLabel('Language').selectOption('sv');
  await expect(page.getByRole('button', { name: 'Föreslå' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Föreslå' })).toBeVisible();
});

test('keyboard: Tab goes on to the next field after a change', async ({ page }) => {
  await openExample(page);
  await clickPlan(page, (await floor(page)).points.find((x) => x.type === 'outlet'));
  await page.getByLabel('Height (m, box centre)').fill('0.4');
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Sockets')).toBeFocused();
  await expect(page.getByLabel('Height (m, box centre)')).toHaveValue('0.4');
  await expect(page.getByLabel('Sockets')).toBeFocused();
});

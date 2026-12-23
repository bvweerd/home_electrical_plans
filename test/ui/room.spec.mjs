// Suggestions for one room, from the list of the floor and from the panel of the room.
import { test, expect, openExample, project, floor, mode, panel } from './app.mjs';

test('suggest for one room: that room changes, the others do not', async ({ page }) => {
  await openExample(page);
  const f = await floor(page), room = f.rooms.find((r) => r.type === 'dining');
  const rest = (p) => p.buildings[0].floors[0].points.filter((o) => (o.forRoomId ?? o.roomId) !== room.id);
  const before = rest(await project(page));
  await page.locator(`details[data-fold="${room.id}"] > summary`).click();
  await panel(page).getByRole('button', { name: 'Name and type of the room' }).filter({ visible: true }).click();
  await page.getByLabel('Type').selectOption('living');
  await page.getByRole('button', { name: 'Suggest for this room' }).click();
  await expect(page.getByRole('status')).toContainText('The other rooms did not change.');
  const after = await project(page);
  expect(rest(after)).toEqual(before);
  const own = (p) => p.buildings[0].floors[0].fixtures.filter((x) => x.roomId === room.id && x.origin.startsWith('rule:')).map((x) => x.type);
  expect(own({ buildings: [{ floors: [f] }] })).toContain('table');
  expect(own(after)).not.toContain('table');
  // the room stays open; one step back undoes the run
  await expect(page.getByLabel('Type')).toHaveValue('living');
  await page.getByRole('button', { name: 'Undo' }).click();
  expect(own(await project(page))).toContain('table');
});

test('a room without a type: the app asks for it', async ({ page }) => {
  await openExample(page);
  await mode(page, /Floor plan/);
  const id = (await floor(page)).rooms[0].id;
  await page.evaluate((x) => window.__app.focusIds([x]), id);
  await page.getByLabel('Type').selectOption('');
  await page.getByRole('button', { name: 'Suggest for this room' }).click();
  await expect(page.getByRole('status')).toContainText('Choose the type of the room first.');
});

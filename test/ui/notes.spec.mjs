// Notes, photos and remarks: at an object, and back from the link of somebody else.
import { Buffer } from 'node:buffer';
import { PNG } from 'pngjs';
import { test, expect, openExample, drawing, floor, project, panel, tab, clickPlan } from './app.mjs';

const pic = () => { const p = new PNG({ width: 1600, height: 1200 }); p.data.fill(180); return Buffer.from(PNG.sync.write(p)); };

test('a note and a photo at a point: kept after a reload, small, and in the list', async ({ page }) => {
  await openExample(page);
  const o = (await floor(page)).points.find((p) => p.type === 'worktop_outlet');
  await clickPlan(page, o);
  await panel(page).getByText('Note, photos and remarks').click();
  await panel(page).getByLabel('Note', { exact: true }).fill('Behind the coffee machine');
  await page.keyboard.press('Tab');
  const chooser = page.waitForEvent('filechooser');
  await panel(page).getByRole('button', { name: 'Add a photo' }).click();
  await (await chooser).setFiles({ name: 'wall.png', mimeType: 'image/png', buffer: pic() });
  await expect(panel(page).getByRole('img', { name: 'Photo 1' })).toBeVisible();
  const kept = (await floor(page)).points.find((p) => p.id === o.id);
  expect(kept).toMatchObject({ note: 'Behind the coffee machine', pinned: true });
  expect(kept.photos[0].src).toMatch(/^data:image\/jpeg;base64,/);
  expect(await page.evaluate(async (src) => { const i = new Image(); i.src = src; await i.decode(); return [i.width, i.height]; }, kept.photos[0].src)).toEqual([1024, 768]);
  await expect(drawing(page).locator('.mark')).toHaveCount(1);
  await page.waitForTimeout(400); // the autosave
  await page.goto('?lang=en');
  await page.waitForFunction(() => window.__app?.store.project);
  await tab(page, /Notes/);
  await panel(page).getByRole('button', { name: /Behind the coffee machine/ }).click();
  await expect(panel(page).getByRole('img', { name: 'Photo 1' })).toBeVisible();
});

test('remarks come back from the link of the electrician', async ({ page }) => {
  await openExample(page);
  const o = (await floor(page)).points.find((p) => p.type === 'worktop_outlet');
  // the electrician's copy, with a remark, as a link
  const link = await page.evaluate(async (id) => {
    const { encodeShare } = await import('./js/ui/store.js'), { addComment } = await import('./js/core/comments.js');
    const p = structuredClone(window.__app.store.project);
    addComment(p, { text: 'Too close to the sink', by: 'Kim', object: id, now: '2026-12-30T10:00:00Z' });
    return `https://example.org/#p=${await encodeShare(p)}`;
  }, o.id);
  await tab(page, /Notes/);
  await panel(page).getByLabel('Link you got back').fill(link);
  await panel(page).getByRole('button', { name: 'Take over from the link' }).click();
  await expect(panel(page)).toContainText('Too close to the sink');
  await expect(page.getByRole('tab', { name: 'Notes 1' })).toBeVisible();
  expect((await project(page)).comments).toHaveLength(1);
  // answer it at the object, and tick it off
  await panel(page).getByRole('button', { name: /Worktop outlet/ }).click();
  await panel(page).getByLabel('Remark about this').fill('Moved it');
  await panel(page).getByRole('button', { name: 'Add the remark' }).click();
  await panel(page).getByRole('button', { name: 'Done' }).first().click();
  expect((await project(page)).comments.map((c) => !!c.done)).toEqual([true, false]);
});

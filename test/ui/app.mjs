// What the UI tests share: a page that fails on console errors, failed requests and calls to other sites, and
// helpers to find objects of the plan on the screen. Everything else goes through roles, labels and texts.
import { test as base, expect } from '@playwright/test';

export { expect };
export const test = base.extend({
  page: async ({ page, baseURL }, use) => {
    const faults = [];
    page.on('console', (m) => { if (m.type() === 'error') faults.push(`console: ${m.text()}`); });
    page.on('pageerror', (e) => faults.push(`error: ${e.message}`));
    page.on('response', (r) => { if (r.status() >= 400) faults.push(`${r.status()} ${r.url()}`); });
    await page.context().route((u) => u.origin !== new URL(baseURL).origin && u.protocol.startsWith('http'), (r) => { faults.push(`other site: ${r.request().url()}`); return r.abort(); });
    await use(page);
    expect(faults).toEqual([]);
  },
});

/** Open the app with the example house and its suggestions. */
export async function openExample(page, lang = 'en') {
  await page.goto(`?lang=${lang}`);
  // the example already stands behind the dialog; the button loads it afresh, with new ids
  const example = page.locator('dialog [data-choice="example"]');
  await example.waitFor(); // the dialog comes after the first load; without this a slow start counts as the second one
  await page.evaluate(() => { window.before = window.__app.store.project; });
  await example.click();
  await page.waitForFunction(() => window.__app.store.project !== window.before && window.__app.store.floor.points.length > 0);
}

export const drawing = (page) => page.locator('#canvas');
export const project = (page) => page.evaluate(() => structuredClone(window.__app.store.project));
export const floor = async (page) => (await project(page)).buildings[0].floors[0];

/** The place on the screen of a position on the plan (m). */
export const onScreen = (page, p) => page.evaluate(({ x, y }) => {
  const { svg, view } = window.__canvas, r = svg.getBoundingClientRect();
  return { x: r.left + (x - view.x) * view.k, y: r.top + (y - view.y) * view.k };
}, p);

export async function clickPlan(page, p, opts) {
  const q = await onScreen(page, p);
  await page.mouse.click(q.x, q.y, opts);
}

/** Drag from one place on the plan to another (m). */
export async function dragPlan(page, from, to) {
  const a = await onScreen(page, from), b = await onScreen(page, to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
}

export const mode = (page, name) => page.getByRole('group', { name: 'Mode' }).getByRole('button', { name }).click();
export const tab = (page, name) => page.getByRole('tab', { name }).click();
export const panel = (page) => page.getByRole('tabpanel');

/** Press a button by its name; what has no room in the bar stands in the menu or under "Print and export". */
export async function press(page, name) {
  const b = page.getByRole('button', { name: new RegExp(`^${name.replace(/[/().+]/g, '\\$&')}( |$)`) }).first(); // the rest: a key or an explanation
  for (const opener of ['#menuBtn', '#outBtn']) {
    if (await b.isVisible()) break;
    if (!await page.locator(opener).isVisible()) continue;
    await page.locator(opener).click();
    if (await b.isVisible()) break;
    await page.keyboard.press('Escape');
  }
  await b.click();
}

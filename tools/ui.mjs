// npm run ui: smoke test of the editor in Chromium (Playwright): starts a static server, opens the app in
// en/sv/nl, loads the example, runs the suggestions, visits every tab, moves a point, switches modes, drags a
// wall, draws a wall, undoes, shows a route,
// opens the report. Fails on console errors. Screenshots go to tools/out/.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT } from './lib.mjs';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = await import('playwright')); }

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.yaml': 'text/yaml', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let f = path.join(ROOT, u);
  if (!f.startsWith(ROOT)) { res.writeHead(403).end(); return; }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const base = `http://localhost:${server.address().port}/app/`;
const out = path.join(ROOT, 'tools/out');
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
let failures = 0;
for (const lang of process.argv[2] ? [process.argv[2]] : ['en', 'sv', 'nl']) {
  const page = await browser.newPage({ viewport: { width: 1500, height: 920 } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${base}?lang=${lang}`);
  await page.evaluate(() => localStorage.clear());
  await page.goto(`${base}?lang=${lang}`);
  await page.waitForSelector('dialog[open]');
  await page.screenshot({ path: `${out}/ui-${lang}-welcome.png` });
  await page.click('dialog [data-choice="example"]');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/ui-${lang}-example.png` });
  for (const tab of ['checks', 'groups', 'panel', 'bom', 'props']) {
    await page.click(`[data-tab="${tab}"]`);
    await page.waitForTimeout(100);
    if (lang === 'en') await page.screenshot({ path: `${out}/ui-${lang}-tab-${tab}.png` });
  }
  // select a point and move it
  const sym = await page.$('#canvas .sym.t-outlet');
  if (sym) {
    const b = await sym.boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 + 40, b.y + b.height / 2 + 5, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(100);
    const pinned = await page.evaluate(() => [...window.__app.store.selected].map((id) => window.__app.store.find(id).obj.pinned));
    if (!pinned[0]) { console.log(`✗ ${lang}: moved point not pinned`); failures++; }
    await page.screenshot({ path: `${out}/ui-${lang}-moved.png` });
  } else { console.log(`✗ ${lang}: no outlet on the canvas`); failures++; }
  // suggest again keeps the pinned point
  const before = await page.evaluate(() => window.__app.store.floor.points.filter((p) => p.pinned).length);
  await page.click('#btnSuggest');
  const after = await page.evaluate(() => window.__app.store.floor.points.filter((p) => p.pinned).length);
  if (after < before) { console.log(`✗ ${lang}: suggestions removed pinned points`); failures++; }
  // floor plan mode: rulers and grid, drag a wall sideways (rooms follow), slide a door, undo both
  await page.keyboard.press('1');
  if (!(await page.$('#canvas .rulers')) || !(await page.$('#canvas .grid'))) { console.log(`✗ ${lang}: no rulers or grid`); failures++; }
  const wall = await page.evaluate(() => { const f = window.__app.store.floor; const w = f.walls.find((x) => !x.exterior && Math.abs(x.a.x - x.b.x) < 0.01 && Math.abs(x.a.y - x.b.y) > 3); const c = window.__canvas, r = c.svg.getBoundingClientRect(); return { id: w.id, x0: w.a.x, sx: r.left + (w.a.x + w.thickness / 2 + 0.03 - c.view.x) * c.view.k, sy: r.top + ((w.a.y + w.b.y) / 2 + 0.55 - c.view.y) * c.view.k, rooms: JSON.stringify(f.rooms.map((x) => x.poly)) }; });
  await page.mouse.move(wall.sx, wall.sy);
  await page.mouse.down();
  await page.mouse.move(wall.sx + 30, wall.sy + 3, { steps: 6 });
  await page.mouse.up();
  const moved = await page.evaluate((id) => { const f = window.__app.store.floor; return { x: f.walls.find((w) => w.id === id).a.x, rooms: JSON.stringify(f.rooms.map((x) => x.poly)), n: f.rooms.map((x) => x.poly.length) }; }, wall.id);
  if (Math.abs(moved.x - wall.x0) < 0.1 || moved.rooms === wall.rooms) { console.log(`✗ ${lang}: wall drag did not move the wall and its rooms`); failures++; }
  if (lang === 'en') await page.screenshot({ path: `${out}/ui-${lang}-plan-mode.png` });
  await page.keyboard.press('Control+z');
  const back = await page.evaluate((id) => window.__app.store.floor.walls.find((w) => w.id === id).a.x, wall.id);
  if (Math.abs(back - wall.x0) > 1e-6) { console.log(`✗ ${lang}: undo of a wall drag failed`); failures++; }
  // draw a wall and undo it
  await page.click('[data-tool="wall"]');
  const c = await (await page.$('#canvas')).boundingBox();
  await page.mouse.click(c.x + 60, c.y + c.height - 160);
  await page.mouse.click(c.x + 220, c.y + c.height - 160);
  await page.keyboard.press('Enter');
  const walls = await page.evaluate(() => window.__app.store.floor.walls.length);
  await page.keyboard.press('Control+z');
  const walls2 = await page.evaluate(() => window.__app.store.floor.walls.length);
  if (walls2 !== walls - 1) { console.log(`✗ ${lang}: undo of a wall failed (${walls} → ${walls2})`); failures++; }
  await page.keyboard.press('Escape');
  // routes mode: a click on a point shows its group
  await page.keyboard.press('3');
  const pt = await page.evaluate(() => { const c = window.__canvas, r = c.svg.getBoundingClientRect(), p = window.__app.store.floor.points.find((x) => x.type === 'outlet'); return { x: r.left + (p.x - c.view.x) * c.view.k, y: r.top + (p.y - c.view.y) * c.view.k }; });
  await page.mouse.click(pt.x, pt.y);
  if (!(await page.evaluate(() => window.__app.focusRun))) { console.log(`✗ ${lang}: routes mode click did not show a group`); failures++; }
  if (lang === 'en') await page.screenshot({ path: `${out}/ui-${lang}-routes-mode.png` });
  await page.keyboard.press('2');
  // settings dialog, add a garage
  await page.click('#btnSettings');
  await page.waitForSelector('dialog[open]');
  await page.screenshot({ path: `${out}/ui-${lang}-settings.png` });
  await page.click('dialog button[value="cancel"]');
  await page.click('[data-add="building"]');
  await page.waitForSelector('dialog[open]');
  await page.click('dialog button[value="ok"]');
  await page.waitForTimeout(200);
  const nb = await page.evaluate(() => window.__app.analysis.plan.boards.length);
  if (nb < 2) { console.log(`✗ ${lang}: garage without sub-panel`); failures++; }
  await page.screenshot({ path: `${out}/ui-${lang}-garage.png` });
  // arrange the consumer unit: feed to the garage with a 300 mA type S RCD, a group up, an RCBO
  await page.click('[data-tab="panel"]');
  await page.waitForTimeout(150);
  await page.selectOption('select[data-fprop="rcd"]', 'rcd300s');
  await page.waitForTimeout(150);
  await page.selectOption('select[data-fprop="phases"]', '1');
  await page.waitForTimeout(150);
  const feed = await page.evaluate(() => window.__app.analysis.plan.boards.find((b) => b.fedBy)?.fedBy);
  if (!feed || feed.feed.rcd !== 'rcd300s' || feed.poles !== 1) { console.log(`✗ ${lang}: feed settings not applied`); failures++; }
  await page.click('button[data-act="moveGroup"][data-dir="1"]:not([disabled])');
  await page.waitForTimeout(150);
  await page.selectOption('select[data-ov="rcd"][data-key]', 'RCBO');
  await page.waitForTimeout(150);
  if (lang === 'en') await page.screenshot({ path: `${out}/ui-${lang}-panel-arranged.png`, fullPage: true });
  // one group's route
  await page.click('[data-tab="groups"]');
  await page.click('table.schedule tbody tr:nth-child(2)');
  await page.waitForTimeout(200);
  if (!(await page.$('#canvas .runs.focus'))) { console.log(`✗ ${lang}: route of one group not shown`); failures++; }
  if (lang === 'en') await page.screenshot({ path: `${out}/ui-${lang}-route.png` });
  await page.click('[data-act="clearFocus"]');
  // report
  const [rep] = await Promise.all([page.waitForEvent('popup'), page.click('#btnReport')]);
  await rep.waitForLoadState();
  await rep.screenshot({ path: `${out}/ui-${lang}-report.png`, fullPage: false });
  await rep.close();
  if (errors.length) { console.log(`✗ ${lang}: console errors:\n  ${errors.join('\n  ')}`); failures++; }
  const missing = await page.evaluate(async () => (await import('./js/ui/i18n.js')).missing());
  if (lang !== 'en' && missing.length) console.log(`  ${lang}: ${missing.length} texts without translation: ${missing.slice(0, process.env.ALL ? 999 : 8).join(' | ')}`);
  await page.close();
  console.log(`${errors.length ? '✗' : '✓'} ${lang}`);
}
await browser.close();
server.close();
if (failures) { console.log(`${failures} failures`); process.exit(1); }
console.log('✓ ui smoke test passed');

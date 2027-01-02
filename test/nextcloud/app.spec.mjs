import fs from 'node:fs';
import { test as base, expect } from '@playwright/test';

const ID = 'home_electrical_plans', FOLDER = 'Electrical plans', EXT = '.elplan.json', BASE = 0;
const value = (p) => p?.north; // what change() changes
const APP = ({ app, frame }) => ({
  name: app.locator('#projectName'),
  start: async () => { await app.locator('dialog [data-choice=example]').click(); await expect(app.locator('#cloud')).not.toHaveAttribute('data-state', 'loose'); },
  another: async () => { await app.locator('#menuBtn').click(); await app.locator('#btnNew').click(); await app.locator('dialog [data-choice=empty]').click(); },
  rename: async (n) => { await app.locator('#projectName').fill(n); await app.locator('#projectName').press('Tab'); },
  change: (n) => frame().evaluate((v) => window.__app.store.commit((p) => { p.north = v; }), n),
  value: () => frame().evaluate(() => window.__app.store.project.north),
});

const PASS = 'Test-geheim-123', SITE = `http://127.0.0.1:813${process.env.TEST_PARALLEL_INDEX}`, DAV = `${SITE}/remote.php/dav/files`;
const uid = (user) => ({ anna: 'anna x@test', bo: 'bo' })[user]; // a name with characters that an address must escape
const auth = (user) => ({ Authorization: `Basic ${Buffer.from(`${uid(user)}:${PASS}`).toString('base64')}` });
/** Files of a user, straight through WebDAV. */
const dav = async (user, method, path, { headers = {}, body } = {}) => fetch(`${DAV}/${encodeURIComponent(uid(user))}/${path}`, { method, body, headers: { ...auth(user), ...headers } });
const file = (name, folder = FOLDER) => `${encodeURIComponent(folder)}/${encodeURIComponent(name + EXT)}`, FILE = file('My plan');
const plan = async (user = 'anna', path = FILE) => { const r = await dav(user, 'GET', path); return r.ok ? r.json() : null; };
const share = async (path, permissions) => { const r = await fetch(`${SITE}/ocs/v2.php/apps/files_sharing/api/v1/shares`, { method: 'POST', headers: { ...auth('anna'), 'OCS-APIRequest': 'true', 'Content-Type': 'application/json' }, body: JSON.stringify({ path, shareType: 0, shareWith: uid('bo'), permissions }) }); expect(r.status).toBe(200); };

/** A device: a browser of its own, logged in, with the app open. Errors in the app and calls to other sites fail the test. */
const test = base.extend({
  device: async ({ browser }, use) => {
    const open = [], bad = [];
    await use(async (user = 'anna') => {
      const context = await browser.newContext(), page = await context.newPage(); open.push(context);
      const ours = (s) => s.includes(ID);
      context.on('page', (p) => p.on('console', (m) => { if (m.type() === 'error') bad.push(`${p.url()}: ${m.text()}`); }));
      page.on('pageerror', (e) => { if (ours(e.stack)) bad.push(e.stack); });
      page.on('console', (m) => { if (m.type() === 'error' && (/Content.Security/.test(m.text()) || ours(m.location().url))) bad.push(m.text()); });
      page.on('response', (r) => { if (r.status() >= 400 && ours(r.url()) && !r.url().includes('/dav/')) bad.push(`${r.status()} ${r.url()}`); });
      page.on('request', (r) => { const u = new URL(r.url()); if (u.protocol.startsWith('http') && u.hostname !== '127.0.0.1') bad.push(`request to ${u.hostname}`); });
      await page.goto(`${SITE}/index.php/login?redirect_url=${encodeURIComponent(`/index.php/apps/${ID}/`)}`); await page.fill('#user', uid(user)); await page.fill('#password', PASS); await page.keyboard.press('Enter'); await page.waitForURL(`**/apps/${ID}/`, { waitUntil: 'commit' });
      const app = page.frameLocator(`#${ID}`), frame = () => page.frames().find((f) => f.url().includes(`/${ID}/frame`));
      await app.locator('#cloud').waitFor();
      const d = { page, app, frame, context, state: (s) => expect(app.locator('#cloud')).toHaveAttribute('data-state', s), look: () => frame().evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); }) };
      return { ...d, ...APP(d) };
    });
    for (const c of open) await c.close();
    expect(bad).toEqual([]);
  },
});
/** A new plan with a name, as a file. */
const begin = async (device) => { const a = await device(); await a.state('loose'); await a.start(); await a.rename('My plan'); await a.state('saved'); await expect.poll(async () => (await plan())?.name).toBe('My plan'); return a; };
test.beforeEach(async () => { for (const u of ['anna', 'bo']) for (const f of [encodeURIComponent(FOLDER), 'Elsewhere', encodeURIComponent(`My plan${EXT}`)]) await dav(u, 'DELETE', f); });

test('only looking makes no file; a change does, it follows, and the plan opens on another device', async ({ device }) => {
  const a = await device(); await a.state('loose'); await a.start(); await a.rename('My plan'); await a.state('saved');
  await expect.poll(async () => (await plan())?.name).toBe('My plan');
  await a.change(11); await a.state('saved'); await expect.poll(async () => value(await plan())).toBe(11 + BASE);
  expect((await (await dav('anna', 'PROPFIND', encodeURIComponent(FOLDER), { headers: { Depth: '1' } })).text()).match(/<d:response>/g).length).toBe(2); // the folder and one file

  const b = await device(); await b.state('saved'); await expect(b.name).toHaveValue('My plan'); expect(await b.value()).toBe(11 + BASE);
  await b.change(12); await expect.poll(async () => value(await plan())).toBe(12 + BASE); await b.state('saved');
  await a.look(); await expect.poll(() => a.value()).toBe(12 + BASE); // nothing changed at a: the newer version comes in
});
test('both changed: nothing is overwritten', async ({ device }) => {
  const a = await begin(device), b = await device(); await b.state('saved');
  await b.change(12); await expect.poll(async () => value(await plan())).toBe(12 + BASE); await b.state('saved'); await a.change(13);
  await expect(a.app.locator('.cloud-box[open]')).toContainText('saved somewhere else too'); expect(value(await plan())).toBe(12 + BASE);
  await a.app.locator('.cloud-box [value=theirs]').click(); await a.state('saved'); expect(await a.value()).toBe(12 + BASE);
  await expect.poll(async () => value(await plan('anna', file('My plan (2)')))).toBe(13 + BASE); expect(value(await plan())).toBe(12 + BASE);
});
test('a shared folder: somebody else works on the same plan', async ({ device }) => {
  await begin(device); await share(`/${FOLDER}`, 31);
  const b = await device('bo'); await expect(b.name).toHaveValue('My plan'); await b.change(12); await expect.poll(async () => value(await plan())).toBe(12 + BASE); await b.state('saved');
  await b.app.locator('#cloud').click(); await expect(b.app.locator('.cloud-box[open]')).toContainText('from Anna'); await b.page.keyboard.press('Escape');
});
test('a plan that may only be read stays as it is', async ({ device }) => {
  await begin(device); const before = value(await plan()); await share(`/${FOLDER}/My plan${EXT}`, 1);
  const b = await device('bo'); await b.state('readonly'); await b.change(14); await b.state('readonly');
  await b.app.locator('#cloud').click(); await b.app.locator('.cloud-box [value=again]').click(); await b.state('saved');
  await expect.poll(async () => value(await plan('bo'))).toBe(14 + BASE); expect(value(await plan())).toBe(before);
});
test('moved in Files: goes on there; deleted: not made again by itself', async ({ device }) => {
  const a = await begin(device), there = file('G', 'Elsewhere');
  await dav('anna', 'MKCOL', 'Elsewhere'); expect((await dav('anna', 'MOVE', FILE, { headers: { Destination: `${DAV}/${encodeURIComponent(uid('anna'))}/${there}` } })).status).toBe(201);
  await a.change(12); await a.state('saved'); await expect.poll(async () => value(await plan('anna', there))).toBe(12 + BASE); expect(await plan()).toBe(null);
  await dav('anna', 'DELETE', there); await a.look(); await a.state('gone'); await a.change(13); await a.state('gone'); expect(await plan()).toBe(null);
  await a.app.locator('#cloud').click(); await a.app.locator('.cloud-box [value=again]').click(); await a.state('saved'); expect(value(await plan())).toBe(13 + BASE);
});
test('a server that is busy for a moment: saved a few seconds later, not half a minute', async ({ device }) => {
  const a = await begin(device);
  let refused = 0; await a.context.route('**/remote.php/dav/files/**', (r) => (r.request().method() === 'PUT' && !refused++ ? r.fulfill({ status: 503, body: '' }) : r.fallback()));
  await a.change(13); await a.state('offline'); await a.state('saved'); expect(refused).toBe(2);
  expect(value(await plan())).toBe(13 + BASE);
});
test('no network: work goes on, and is saved later', async ({ device }) => {
  const a = await begin(device);
  await a.context.setOffline(true); await a.change(12); await a.state('offline');
  await a.context.setOffline(false); await a.state('saved'); expect(value(await plan())).toBe(12 + BASE);
});
test('two plans beside each other, also after loading the page again', async ({ device }) => {
  const a = await begin(device); await a.another(); await a.rename('Second'); await a.state('saved'); await expect.poll(async () => (await plan('anna', file('Second')))?.name).toBe('Second');
  await a.page.reload(); await a.state('saved'); await expect(a.name).toHaveValue('Second');
  await a.app.locator('#cloud').click(); await a.app.locator('.cloud-box li button', { hasText: 'My plan' }).click(); await expect(a.name).toHaveValue('My plan');
  await a.change(15); await a.state('saved'); await expect.poll(async () => value(await plan())).toBe(15 + BASE); expect(value(await plan('anna', file('Second')))).not.toBe(15 + BASE);
});
test('the picture under a plan is in the file, and comes back when the browser had no room for it', async ({ device }) => {
  const a = await begin(device), picture = (p) => p.buildings[0].floors[0].background.src;
  await expect.poll(async () => picture(await plan())).toMatch(/^data:image\/png/); const src = picture(await plan());
  await a.frame().evaluate(() => { const k = Object.keys(localStorage).find((x) => x.includes('hep.plan:')), p = JSON.parse(localStorage.getItem(k)); p.buildings[0].floors[0].background.src = null; window.addEventListener('pagehide', () => localStorage.setItem(k, JSON.stringify(p))); });
  await a.page.reload(); await a.state('saved'); await expect.poll(() => a.frame().evaluate(() => window.__app.store.project.buildings[0].floors[0].background.src)).toBe(src);
  await a.change(16); await a.state('saved'); await expect.poll(async () => value(await plan())).toBe(16); expect(picture(await plan())).toBe(src);
});
test('languages, the report and the drawings work inside Nextcloud', async ({ device }) => {
  const a = await begin(device);
  await a.app.locator('#menuBtn').click(); await a.app.locator('#lang').selectOption('nl'); await expect(a.app.locator('#cloud')).toContainText('Opgeslagen'); await expect(a.app.locator('#btnSave')).toHaveText('Downloaden');
  for (const b of ['#btnReport', '#btnDrawings']) { await a.app.locator('#outBtn').click(); const [w] = await Promise.all([a.context.waitForEvent('page'), a.app.locator(b).click()]); await expect(w.locator('#print')).toBeVisible(); await expect(w.locator('svg').first()).toBeVisible(); await w.close(); }
  await expect(a.app.locator('a[href*="bvweerd.github.io"]').first()).toHaveAttribute('href', /^https:\/\/bvweerd\.github\.io\//);
});
test('without an account there is nothing to see', async ({ page }) => {
  for (const p of ['', 'frame']) { await page.goto(`${SITE}/index.php/apps/${ID}/${p}`); await expect(page.locator('#user')).toBeVisible(); }
  // the translations and rules are public, as in the repository: the page in the app of a phone has no session. Nothing else is there
  const now = fs.readFileSync(`dist/${ID}/web/current`, 'utf8').trim(), data = async (name, version = now) => (await fetch(`${SITE}/index.php/apps/${ID}/data/${version}/${name}`, { redirect: 'manual' })).status;
  expect(await data('app/i18n/nl.json')).toBe(200); expect(await data('app/i18n/nl.json', 'older')).toBe(404);
  for (const name of ['app/i18n/nothing.json', 'nl', 'app/js/ui/main.js', '..%2Fcurrent', '..%2F..%2Fappinfo%2Finfo.xml', 'app/..%2F..%2F..%2Fappinfo/info.json']) expect(await data(name), name).toBe(404);
});

// --- the app of a phone: no session, only a key in the address (nextcloud/lib/Controller/DirectController.php) ------------
const ocs = async (method, path, body) => (await (await fetch(`${SITE}/ocs/v2.php/apps/files/api/v1/directEditing${path}?format=json`, { method, body: body && JSON.stringify(body), headers: { ...auth('anna'), 'OCS-APIRequest': 'true', 'Content-Type': 'application/json' } })).json()).ocs.data;
test('the Nextcloud app of a phone opens a plan by tapping it, makes a new one, and needs no login', async ({ browser, device }) => {
  const a = await begin(device);
  const type = async (path) => (await (await dav('anna', 'PROPFIND', path, { headers: { Depth: '0' } })).text()).match(/getcontenttype>([^<]+)/)?.[1];
  expect(await type(FILE)).toBe('application/x-elplan');
  const can = await ocs('GET', ''); expect(can.editors[ID].mimetypes).toEqual(['application/x-elplan']); expect(can.creators[ID].extension).toBe('elplan.json');
  const context = await browser.newContext({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true }), bad = [];
  await context.addInitScript(() => { window.DirectEditingMobileInterface = { loaded() { window.__loaded = true; } }; });
  const phone = async (url) => { const p = await context.newPage(); p.on('pageerror', (e) => bad.push(e.stack)); p.on('console', (m) => { if (m.type() === 'error' && !m.location().url.endsWith('favicon.ico')) bad.push(m.text()); }); await p.goto(url); await p.waitForFunction(() => window.__loaded); return p; };
  const page = await phone((await ocs('POST', '/open', { path: `/${FOLDER}/My plan${EXT}` })).url), name = page.locator('#projectName'), state = (s) => expect(page.locator('#cloud')).toHaveAttribute('data-state', s);
  await expect(name).toHaveValue('My plan'); await state('saved');
  await page.evaluate(() => window.__app.store.commit((p) => { p.north = 17; })); await expect.poll(async () => value(await plan())).toBe(17 + BASE); await state('saved');
  await page.reload(); await expect(name).toHaveValue('My plan'); // the key holds for more than one time
  await name.fill('Other name'); await name.press('Tab'); await expect.poll(async () => (await dav('anna', 'GET', file('Other name'))).status).toBe(200);
  const fresh = await phone((await ocs('POST', '/create', { path: '/Electrical plans/From the phone.elplan.json', editorId: ID, creatorId: ID })).url);
  await expect(fresh.locator('#projectName')).toHaveValue('From the phone');
  const key = page.url(); expect(bad).toEqual([]);
  // another key gives nothing, and the page has no session
  expect((await fetch(`${key.slice(0, -4)}zzzz/files`)).status).toBe(401); expect((await fetch(`${key}/files/1/x`)).status).toBe(404);
  await page.goto(`${SITE}/index.php/apps/${ID}/`); await expect(page.locator('#user')).toBeVisible(); await context.close();
  // in Files on the web a click opens the plan in the app
  await a.page.goto(`${SITE}/index.php/apps/files/files?dir=/Electrical plans`); await a.page.locator('[data-cy-files-list-row-name="From the phone.elplan.json"] [data-cy-files-list-row-name-link]').click();
  await a.page.waitForURL(/apps\/home_electrical_plans\/\?file=\d+/); await expect(a.app.locator('#projectName')).toHaveValue('From the phone');
});

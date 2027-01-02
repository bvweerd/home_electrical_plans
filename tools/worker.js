// The service worker of the app on its own site: after the first visit it works without internet (docs/architecture.md, Offline).
// Every page keeps the version it started with. A new version is fetched as a whole beside the old one, every file checked against
// its hash, and is what the next page gets. Only files of this site in the folders of the list are answered here; other hosts
// and everything else go to the network as if this worker were not there. It never touches localStorage.
// tools/offline.mjs makes sw.js of the site from tools/worker.js and the list of files; tools/worker.js is the same in every app
// (npm run common). To switch it off for everybody: copy tools/sw-off.js over sw.js.
const FILES = {
  // files: made by tools/offline.mjs
};
/** Too much to fetch for everybody at once: kept when it is used. @type {Record<string, string>} */
const LATER = {
  // later: made by tools/offline.mjs
};

/** An address that can need a newer version than the one that is kept. */
const LINK = /[?&]template=|#p=/;

/** @type {Record<string, string>} */ const ALL = { ...FILES, ...LATER }, FOLDERS = new Set(Object.keys(ALL).map((f) => f.split('/')[0]));
const SCOPE = new URL(self.registration.scope).pathname, ROOT = new URL('../', self.registration.scope).href, HOME = SCOPE.split('/').at(-2), PAGE = `${HOME}/index.html`;
const NAME = `app ${SCOPE} `, NOTES = `${NAME}notes`;   // more sites can share this address (github.io)
const MINUTE = 60000, HOUR = 60 * MINUTE, LOOK = 6 * HOUR, SURE = 15 * MINUTE, WAIT = 5000;   // ms; WAIT: for a page that somebody waits for
/** Instead of a version: this page takes its files from the site, as if there were no worker. */
const SITE = 'site';
/** A file on the site is not the one of the list. */
class Changed extends Error {}

const hash = async (/** @type {ArrayBuffer | Uint8Array} */ data) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 20);
/** The cache with the files of this worker: named after what is in it. */
const current = hash(new TextEncoder().encode(JSON.stringify(ALL))).then((h) => `${NAME}files ${h}`);
const versions = async () => (await caches.keys()).filter((n) => n.startsWith(`${NAME}files `));

// ---------- notes: kept in a cache, because the browser stops a worker whenever it likes ----------
const noteUrl = (name) => `${ROOT}${HOME}/~${name}`;
async function note(name, cacheName = NOTES) { const r = await caches.match(noteUrl(name), { cacheName }); return r ? r.json() : null; }
async function setNote(name, value, cacheName = NOTES) { await (await caches.open(cacheName)).put(noteUrl(name), new Response(JSON.stringify(value))); }
/** About the version of this worker, kept with its files: `whole` (every file is in), and the times `checked`, `suspect` and `retired` of check(). */
const state = async () => await note('state', await current) ?? {};
const setState = async (value) => setNote('state', value, await current);

/** The version a page (or a worker of a page) started with. @type {Map<string, string>} */
const known = new Map();
async function started(id) {
  if (!id) return null;
  if (!known.has(id)) { const n = await note(`page/${id}`); if (n) known.set(id, n.version); }
  return known.get(id) ?? null;
}
async function start(id, version) { if (id) { known.set(id, version); await setNote(`page/${id}`, { version, time: Date.now() }).catch(() => {}); } }   // a full disk does not stop the app

// ---------- a version, as a whole or not at all ----------
/** A file as it is on the site now. Without a limit one request that never ends would hold up every update. @param {string} file @param {number} [ms] */
const site = (file, ms = MINUTE) => fetch(ROOT + file, { cache: 'no-cache', signal: AbortSignal.timeout(ms) });
const mine = Object.entries(ALL).join();
/** The list in sw.js on the site, to compare with `mine`; empty without an answer, or when that is not this worker. @param {number} [ms] */
async function theirs(ms) {
  try { const r = await site(`${HOME}/sw.js`, ms); return r.ok ? [...(await r.text()).matchAll(/^ {2}'([^']+)': '(\w+)',$/gm)].map((m) => [m[1], m[2]]).join() : ''; } catch { return ''; }
}
/** One file: from a version that is here when it is the same, else from the site. @param {string} file @param {Cache[]} here @param {string} [want] its hash */
async function take(file, here, want = ALL[file]) {
  for (const c of here) { const r = await c.match(ROOT + file); if (r && await hash(await r.clone().arrayBuffer()) === want) return r; }
  const r = await site(file);
  if (!r.ok && r.status !== 404) throw new Error(`${file}: ${r.status}`);
  const body = await r.arrayBuffer();
  if (!r.ok || await hash(body) !== want) throw new Changed(`${file} is not the file of this version`);
  return new Response(body, { headers: { 'content-type': r.headers.get('content-type') ?? 'application/octet-stream' } });
}
/** Every file of the list, and of LATER those that were used. @param {boolean} reuse take what did not change from the versions that are here */
async function collect(reuse) {
  const all = await Promise.all((await versions()).map((n) => caches.open(n))), here = reuse ? all : [], queue = Object.keys(FILES), out = [];
  if (Object.keys(LATER).length) {
    const used = new Set((await Promise.all(all.map((c) => c.keys()))).flat().map((r) => r.url.slice(ROOT.length)));
    queue.push(...Object.keys(LATER).filter((f) => used.has(f)));
  }
  await Promise.all(Array.from({ length: 8 }, async () => {
    try { for (let f = queue.shift(); f; f = queue.shift()) out.push([f, await take(f, here)]); } catch (e) { queue.length = 0; throw e; }
  }));
  return out;
}
async function store(files) {
  const done = async () => { await setNote('later', LATER, await current); return setState({ whole: true, checked: Date.now() }); };
  if ((await state()).whole) return done();
  const c = await caches.open(await current);
  try { await Promise.all(files.map(([f, r]) => c.put(ROOT + f, r))); return await done(); } catch (e) { await caches.delete(await current); throw e; }
}
/** A file of LATER, for a page of this version: kept from now on. @param {string} file @param {string} want @param {string} version */
async function later(file, want, version) {
  const r = await take(file, await Promise.all((await versions()).map((n) => caches.open(n))), want);
  await (await caches.open(version)).put(ROOT + file, r.clone()).catch(() => {});   // a full disk does not stop the app
  return r;
}
/** Forget the pages that are closed and the versions no page uses. */
async function tidy() {
  const used = new Set([await current]), c = await caches.open(NOTES), at = noteUrl('page/'), there = new Set((await self.clients.matchAll({ type: 'all', includeUncontrolled: true })).map((x) => x.id));
  for (const { url } of await c.keys()) {
    if (!url.startsWith(at)) continue;
    const id = decodeURIComponent(url.slice(at.length)), n = await note(`page/${id}`);
    if (n && (Date.now() - n.time < 5 * MINUTE || there.has(id))) used.add(n.version); else { await c.delete(url); known.delete(id); }
  }
  for (const n of await versions()) if (!used.has(n) && !self.registration.installing && !self.registration.waiting) await caches.delete(n);   // those may be filling theirs
}
const pages = async () => (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter((c) => new URL(c.url).pathname.startsWith(SCOPE));

self.addEventListener('install', (e) => e.waitUntil((async () => {
  await store(await collect(true));   // any file that differs: no install, the version there was stays
  await self.skipWaiting();
})()));

self.addEventListener('activate', (e) => e.waitUntil((async () => {
  const version = await current, first = !(await versions()).some((n) => n !== version);
  const ours = new Set((await self.clients.matchAll({ type: 'window' })).map((c) => c.id));   // one of these without a note: no room for it, not known what it has
  for (const c of await pages()) {
    const was = await started(c.id);
    if (was === SITE) continue;
    if (was ? was !== version : ours.has(c.id)) c.postMessage({ offline: 'new' });
    else if (!was && first) { await start(c.id, version); c.postMessage({ offline: 'ready' }); }   // loaded from the site just now
  }
  if (first) await self.clients.claim();
  await tidy();
})()));

self.addEventListener('fetch', (e) => {
  const { method, url, mode } = e.request;
  if (method !== 'GET' || !url.startsWith(ROOT)) return;
  const path = url.slice(ROOT.length).replace(/[?#].*/, ''), file = path === `${HOME}/` ? PAGE : path;
  if (mode === 'navigate' ? file !== PAGE : !FOLDERS.has(file.split('/')[0])) return;
  const answer = async () => {
    let version = mode === 'navigate' ? null : await started(e.clientId);
    // a link can need a newer version than the one that is kept
    const link = mode === 'navigate' && LINK.test(url) && await theirs(WAIT);
    if (!version) version = (link && link !== mine) || (await state()).retired ? SITE : await current;
    if (mode === 'navigate' && version === SITE) {
      const r = await site(PAGE, WAIT);
      if (!r.ok) throw new Error(`${file}: ${r.status}`);
      const page = new Response(await r.arrayBuffer(), { headers: { 'content-type': 'text/html; charset=utf-8' } });
      await start(e.resultingClientId, SITE);
      return page;
    }
    return from(version);
  };
  const from = async (version) => {
    await start(e.resultingClientId, version);   // a page, or a worker of a page
    if (version === SITE) return site(file);
    const kept = await caches.match(ROOT + file, { cacheName: version });
    if (kept) return kept;
    const now = version === await current, want = (now ? LATER : await note('later', version) ?? {})[file];
    if (!want) return fetch(e.request);
    try { return await later(file, want, version); } catch (err) {
      // the site has another version of this file: never beside the older ones of this page. (The same list there: tools/offline.mjs was forgotten.)
      if (!(err instanceof Changed) || (now && await theirs(WAIT) === mine)) throw err;
      const page = await self.clients.get(e.clientId); if (page?.type === 'window') page.postMessage({ offline: 'new' });
      return Response.error();
    }
  };
  // no internet, an outage, a cache that cannot be read: a page gets what is kept, else the network
  const answered = answer().catch(async () => (mode === 'navigate' && await current.then(from).catch(() => null)) || fetch(e.request));
  e.respondWith(answered);
  if (mode === 'navigate') e.waitUntil(answered.then(look, look));   // from here too: a page that fails at its start cannot ask
});

// ---------- the site changed, but its list did not (tools/offline.mjs was forgotten) ----------
/**
 * Now and then compare every file with the site. A difference that is still there a quarter of an hour later (a deploy does not reach every
 * server at once) means that no update will come: from then on (`retired`) new pages take everything from the site, and what is kept is
 * only for without internet, until the list and the site are the same again.
 */
async function check() {
  await tidy();
  const now = Date.now(), is = await state(), { whole, checked = 0, suspect, retired } = is;   // not whole: the browser cleaned up, or stopped halfway
  if (now < (retired ? checked + HOUR : suspect ? suspect + SURE : whole ? checked + LOOK : 0)) return;
  try { await store(await collect(false)); } catch (e) {
    if (!(e instanceof Changed) || !(await theirs())) return;   // no network, an outage, another page in its place: nothing is known
    await setState(suspect ? { ...is, checked: now, retired: now } : { ...is, suspect: now });
    if (suspect) for (const c of await pages()) await tell(c);
  }
}
/** Say it when a page has files that are no longer the last. @param {any} page */
async function tell(page) {
  const was = await started(page.id);
  if (was && was !== SITE && (was !== await current || (await state()).retired)) page.postMessage({ offline: 'new' });
}
/** One look at a time, also when more pages ask. */ let looking = Promise.resolve();
const look = () => (looking = looking.then(check).catch(() => {}));
self.addEventListener('message', (e) => {
  if (e.data?.offline === 'go') e.waitUntil(self.skipWaiting());
  if (e.data?.offline !== 'check') return;
  e.waitUntil(tell(e.source).then(look));   // a new version that was in before the page could listen
});

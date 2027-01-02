// The app without internet: registers the service worker sw.js of the site and says when a new version is there (docs/architecture.md,
// Offline). Not in Nextcloud, and on localhost only with ?offline=1, so that a developer always sees the files as they are.
// This file is the same in every app (npm run common).
import { host } from './host.js';
import { t } from './i18n.js';

const EVERY = 20 * 60000;
if (!host) performance.setResourceTimingBufferSize?.(3000);
/** What this page loaded before there was a worker, once more through it: so files that are only kept when they are used are there too. */
async function keepUsed(sw, scope) {
  if (!sw.controller) await new Promise((r) => { sw.addEventListener('controllerchange', r, { once: true }); });
  const root = new URL('../', scope).href, used = new Set(performance.getEntriesByType('resource').map((r) => r.name).filter((u) => u.startsWith(root)));
  await Promise.all([...used].map((u) => fetch(u).then((r) => { if (!r.ok) throw new Error(u); return r.arrayBuffer(); })));
}

/**
 * @param {{ sw?: string, say: (text: string, action?: [string, () => void] | null, ms?: number) => void, keep: () => boolean, lost?: () => string }} o
 * sw: the worker, beside the page; keep: save the open plan, false when there is no room (and say so); lost: a question when
 * something would be gone after a reload
 */
export async function offline({ sw: name = 'sw.js', say, keep, lost = () => '' }) {
  const sw = navigator.serviceWorker;
  if (host || !sw) return;
  const file = new URL(name, document.baseURI), scope = new URL('./', file).href;
  if (/^(localhost|127\..*|\[::1\])$/.test(location.hostname) && !new URLSearchParams(location.search).has('offline')) {
    const old = (await sw.getRegistrations()).find((r) => r.scope === scope);
    if (old && await old.unregister() && sw.controller) location.reload();   // this page came from the worker
    return;
  }
  const reload = () => { const q = lost(); if ((!q || confirm(q)) && keep()) location.reload(); };
  sw.addEventListener('message', (e) => {
    if (e.data?.offline === 'ready') keepUsed(sw, scope).then(() => say(t('From now on this app also works without internet.'))).catch(() => {});
    if (e.data?.offline === 'new') say(t('There is a new version of the app.'), [t('Reload'), reload], 30000);
  });
  sw.startMessages();
  const reg = await sw.register(file, { updateViaCache: 'none' });
  let leaving = false;
  window.addEventListener('beforeunload', () => { leaving = true; setTimeout(() => { leaving = false; }, 20000); });
  const look = async () => {
    const next = reg.installing;   // let a new version come in first
    if (next) await new Promise((done) => { next.addEventListener('statechange', () => { if (next.state !== 'installing') done(null); }); });
    // Chromium can leave it waiting for minutes behind a worker that has nothing to do, until something happens
    // (not while this page reloads: it drops a load that is under way at the change)
    for (let i = 0; reg.waiting && !leaving && i < 10; i++) { reg.waiting.postMessage({ offline: 'go' }); await new Promise((r) => { setTimeout(r, 2000); }); }
    reg.active?.postMessage({ offline: 'check' });
  };
  const again = async () => { if (navigator.onLine) try { await reg.update(); await look(); } catch { /* no network */ } };
  setInterval(again, EVERY);
  await again();
}

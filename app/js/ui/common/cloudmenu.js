// In Nextcloud: every plan is a file, saved by itself a moment after each change. The copy in the browser stays, so work
// goes on without a network. When somebody else saved too, nothing is overwritten: the user chooses.
// This file is the same in every app (npm run common).
import { Cloud, nameOf } from './cloud.js';
import { CloudSync } from './cloudsync.js';
import { withKey, inPhone } from './direct.js';
import { host, key } from './host.js';
import { t, language } from './i18n.js';

const WAIT = 2000, LOOK = 30000;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Busy or out of reach for a moment (no answer, a lock, a fault of the server): worth another try soon. */
const passing = (e) => e.status === 0 || e.status >= 500 || e.status === 423;
/** One tab at a time, or two of them make two files of one new plan. Without locks (http) the version of a file still protects it. @template T @param {() => Promise<T>} fn @returns {Promise<T>} */
const alone = (fn) => (navigator.locks ? navigator.locks.request(key('cloud'), fn) : fn());

/** One thing at a time, also with a slow server. */
function line() {
  let chain = Promise.resolve();
  /** @template T @param {() => Promise<T>} fn */
  return (fn) => { const r = chain.then(fn); chain = r.then(() => {}, () => {}); return r; };
}
/** The dialog with a question, and a message that goes by itself. */
function talk() {
  const box = document.createElement('dialog'), note = document.createElement('div');
  box.className = 'cloud-box'; note.className = 'cloud-note'; note.setAttribute('role', 'status');
  document.body.append(box, note);
  let answer = null;
  const say = (text) => { note.textContent = text; note.classList.add('on'); setTimeout(() => { if (note.textContent === text) note.classList.remove('on'); }, 8000); };
  /** Ask something in the dialog. @param {string} html @returns {Promise<string>} the value of the button */
  const ask = (html) => new Promise((resolve) => {
    answer?.(''); answer = resolve; // a question that was still open
    box.innerHTML = `<form method="dialog">${html}</form>`; box.returnValue = '';
    box.onclose = () => { answer?.(box.returnValue); answer = null; };
    if (!box.open) box.showModal();
  });
  return { box, ask, say };
}
const unreadable = () => `<h2>${esc(t('This plan was saved somewhere else too'))}</h2><p>${esc(t('The file of this plan cannot be read: it is damaged, or saved by a newer version of this app. Load the page again.'))}</p>
  <div class="buttons"><button class="btn" value="new">${esc(t('Go on with mine as a new file'))}</button><button class="btn primary" value="">${esc(t('Later'))}</button></div>`;
const twoVersions = () => `<h2>${esc(t('This plan was saved somewhere else too'))}</h2><p>${esc(t('The file in Nextcloud was changed after you opened it, by somebody else or on another device. Nothing is overwritten: what do you want to do?'))}</p>
  <div class="buttons"><button class="btn" value="">${esc(t('Later'))}</button><button class="btn" value="new">${esc(t('Go on with mine as a new file'))}</button><button class="btn primary" value="theirs">${esc(t('Open the other one, keep mine beside it'))}</button></div>`;
const TEXT = { loose: () => t('Not a file yet'), saved: () => t('Saved'), saving: () => t('Saving…'), offline: () => t('Not saved yet'), conflict: () => t('Choose a version'), readonly: () => t('Read only'), gone: () => t('File is gone') };
/** What to say about an error; nothing when there is just no network. @param {any} e */
function reason(e) {
  if (e.status == null) console.warn('Nextcloud', e); // a fault of this app
  return e.status === 401 || e.status === 412 ? t('Nextcloud wants you to log in again. Your plan is safe in this browser; load the page again.')
    : e.status === 507 ? t('Your Nextcloud is full. Your plan is safe in this browser.')
      : e.status ? t('Nextcloud does not work now ({error}). Your plan is safe in this browser.', { error: e.message }) : '';
}
/** The page is loaded again, and its address still names the file that was opened first: go on with the plan of now. */
const reloaded = () => [window, window.parent].some((w) => /** @type {any} */ (w.performance.getEntriesByType('navigation')[0])?.type === 'reload');
/** The file of this tab: the one of the address, and after a reload the one it had then (another tab can have opened something else since). @param {string} [file] */
function ofTab(file) {
  const k = key('cloud.tab'), want = (reloaded() ? sessionStorage.getItem(k) : null) ?? file ?? '';
  let there = !want; // what could not be opened is tried again at the next load
  return { want, note: (/** @type {string} */ id) => { there ||= id === want; if (there) sessionStorage.setItem(k, id ?? ''); } };
}
/** All plans, for the dialog. @param {any} o */
function listOf({ files, here, l, state, ext, hint, loose }) {
  const when = (f) => new Date(f.time).toLocaleDateString(language(), { day: 'numeric', month: 'long', year: 'numeric' });
  const rows = files ? files.map((f) => `<li><button class="link" value="file:${esc(f.id)}">${esc(nameOf(f.path).slice(0, -ext.length))}</button>${f.id === l?.id && !l.gone ? ` <b>${esc(t('open now'))}</b>` : ''}<small>${esc([when(f), f.owner && t('from {who}', { who: f.owner }), !f.writable && t('Read only')].filter(Boolean).join(' · '))}</small></li>`)
    : here.map((p) => `<li><button class="link" value="local:${esc(p.id)}">${esc(p.name)}</button></li>`);
  const warn = { offline: () => t('Not everything is in Nextcloud yet. It is kept in this browser and goes along as soon as there is a connection.'), conflict: () => t('This plan was saved somewhere else too'), readonly: () => t('You may look at this plan but not change the file. Your changes stay in this browser only.'), gone: () => t('The file of this plan is not in Nextcloud any more. The plan itself is still in this browser.'), loose: loose ?? (() => t('What you see now becomes a file with the first change.')) }[state]?.();
  const again = state === 'gone' || state === 'readonly';
  return `<h2>${esc(t('My plans'))}</h2>${warn ? `<p class="warn">${esc(warn)}</p>` : ''}${rows.length ? `<ul>${rows.join('')}</ul>` : ''}
    <p><small>${esc(t('Every plan is a file in Nextcloud and is saved by itself. To share or delete one, or to go back to an older version, use Files.'))}${hint ? ` ${esc(hint())}` : ''}</small></p>
    <div class="buttons">${again ? `<button class="btn" value="again">${esc(t('Save as a file of my own'))}</button>` : ''}${state === 'conflict' ? `<button class="btn" value="choose">${esc(t('Choose a version'))}</button>` : ''}${host?.direct ? '' : `<a class="btn" href="${esc(l && !l.gone ? host?.show + l.id : host?.files)}" target="_blank" rel="noopener">${esc(t('Show in Files'))}</a>`}<button class="btn" value="new">${esc(t('New plan'))}</button><button class="btn primary" value="">${esc(t('Close'))}</button></div>`;
}

/**
 * hint: more about the files, in the menu; loose: what to do with a plan that is no file yet; shown: after every change of the state
 * @param {{ button: HTMLElement, ext: string, folder: string, photos?: string, hint?: () => string, loose?: () => string, shown?: (state: string) => void, plans: import('./cloudsync.js').Plans }} o
 */
export function cloudMenu({ button, ext, folder, photos, hint, loose, shown, plans }) {
  const cloud = new (withKey(Cloud, host))(/** @type {any} */ (host), { ext, folder, photos }), sync = new CloudSync(cloud, plans);
  const link = (id) => sync.link(id), setLink = (id, l) => sync.setLink(id, l), dirty = (p, l) => sync.dirty(p, l), mark = (p) => sync.mark(p);
  const { box, ask, say } = talk(), queue = line(), tab = ofTab(host?.file);
  let state = 'loose', timer = 0, wait = WAIT, asked = null, told = '';
  /** the plans of which was said that they cannot be saved */ const failed = new Set();
  const show = (s) => { state = s; button.innerHTML = `☁ <span>${esc(TEXT[s]())}</span>`; button.setAttribute('aria-label', TEXT[s]()); button.dataset.state = s; tab.note(link(plans.id())?.id); shown?.(s); };

  /** A file in the place of the plan it belongs to, or beside it. */
  const put = (meta, project, rev) => show(sync.put(meta, project, rev));
  async function open(meta) { const x = await cloud.read(meta.path); put(meta, x.project, x.rev); }

  /** Say what is wrong instead of failing. @template T @param {() => Promise<T>} fn */
  async function guard(fn) {
    try { return await fn(); } catch (e) {
      if (e.stayed) { changed(); return null; }
      show('offline'); if (passing(e)) soon(wait = Math.min(wait * 2, LOOK)); // again after 4, 8, 16 … seconds
      const text = reason(e); if (text && told !== text) { told = text; say(text); }
      return null;
    }
  }

  /** Save all that is not in Nextcloud yet; the open plan first. */
  const saveAll = () => queue(() => guard(async () => {
    clearTimeout(timer); timer = 0;
    if (plans.id()) plans.keep();
    const now = plans.id();
    if (now) {
      const s = await alone(() => sync.save(now));
      if (now === plans.id()) show(s === 'saved' && dirty(plans.project(), link(now)) ? 'saving' : s);
      if (s === 'conflict' && asked !== link(now)?.rev) await choose();
    }
    for (const p of plans.list()) {
      if (p.id === plans.id()) continue;
      let ok = sync.reads(() => plans.read(p.id));
      // a conflict there waits until it is opened; what is wrong with one plan does not keep the others from being saved
      if (ok) try { await alone(() => sync.save(p.id)); } catch (e) { if (passing(e) || [401, 412, 429].includes(e.status)) throw e; ok = false; }
      if (!ok && !failed.has(p.id)) { failed.add(p.id); say(t('“{name}” cannot be saved in Nextcloud now. It is safe in this browser.', { name: p.name })); }
    }
    told = ''; wait = WAIT;
  }));
  const soon = (ms = WAIT) => { clearTimeout(timer); timer = window.setTimeout(saveAll, ms); };

  const busy = () => box.open || plans.busy();

  /** This plan goes on as a file of its own. @param {string} id */
  async function apart(id) { await plans.apart?.(id, link(id)); setLink(id, null); show('saving'); soon(0); }

  /** Somebody else saved the open plan. */
  async function choose() {
    const id = plans.id(), l = link(id);
    if (!id || !l) return;
    if (busy()) { soon(); return; }
    const m = await cloud.find(l);
    if (!m || id !== plans.id()) return;
    const x = await cloud.read(m.path);
    if (id !== plans.id()) return;
    if (busy()) { soon(); return; }
    if (!x.project || !sync.reads(() => x.project)) {
      asked = l.rev; show('conflict');
      if (await ask(unreadable()) === 'new' && id === plans.id()) await apart(id);
      return;
    }
    const theirs = mark(x.project);
    sync.heal(plans.project(), x.project);
    if (theirs === mark(plans.project())) { setLink(id, { ...l, path: m.path, rev: x.rev, saved: theirs }); show('saved'); return; }
    if (!dirty(plans.project(), l)) { put(m, x.project, x.rev); say(t('Updated from Nextcloud: somebody else saved this plan.')); return; }
    if (sync.mine.has(theirs)) { setLink(id, { ...l, path: m.path, rev: x.rev, saved: theirs }); show('saving'); soon(); return; }
    asked = l.rev; show('conflict');
    const a = await ask(twoVersions());
    if (id !== plans.id()) return;
    if (a === 'new') await apart(id);
    if (a === 'theirs') { put(m, x.project, x.rev); soon(); }
  }

  /** Is there a newer version of the open plan? */
  const look = () => queue(async () => {
    const id = plans.id(), l = link(id);
    if (!id || !l || l.gone || document.hidden || busy()) return;
    const m = await cloud.meta(l.path);
    if (id !== plans.id() || busy() || (m?.id === l.id && m.rev === l.rev && sync.may(l, m) === !l.readonly)) return;
    if (m?.id === l.id) {
      sync.allowed(id, m);
      if (m.rev === l.rev) { changed(); return; }
      if (!sync.may(l, m)) { if (!dirty(plans.project(), l)) await open(m); } else if (asked !== l.rev) await choose();
      return;
    }
    const moved = await cloud.find(l);
    setLink(id, moved ? { ...l, path: moved.path, name: nameOf(moved.path) === l.name ? l.name : null } : { ...l, gone: true });
    if (!moved) show('gone');
  }).catch(() => {});

  /** Open a file of the list; what is changed here is kept. @param {import('./cloud.js').Meta} f */
  async function pick(f) {
    const known = plans.list().find((p) => link(p.id)?.id === f.id);
    await queue(() => guard(async () => {
      if (known && !link(known.id).gone) {
        if (known.id !== plans.id()) { await plans.open(known.id); if (known.id !== plans.id()) return; } // the user stays with the one that is open
        asked = null; sync.allowed(known.id, f, true); if (f.rev !== link(known.id).rev) await choose(); else changed();
        return;
      }
      try { await open(f); } catch (e) { if (e.status != null || e.stayed) throw e; say(t('This file is not a plan.')); }
    }));
  }
  /** The dialog with all plans. */
  async function menu() {
    if (plans.id()) plans.keep();
    const l = link(plans.id());
    /** @type {import('./cloud.js').Meta[] | null} */ let files = null;
    try { files = await cloud.list(); } catch { /* no network: the plans in this browser */ }
    if (box.open) return; // a question came in between
    const r = await ask(listOf({ files, here: plans.list(), l, state, ext, hint, loose }));
    const [act, id] = r.split(':');
    if (act === 'new') plans.fresh(); else if (act === 'local') plans.open(id);
    if (act === 'again') await apart(/** @type {string} */ (plans.id()));
    if (act === 'choose') { asked = null; queue(() => guard(choose)); }
    if (act === 'file' && (id !== l?.id || l.gone)) {
      await pick(/** @type {import('./cloud.js').Meta} */ (files?.find((x) => x.id === id)));
    }
  }

  /** The app calls this after every change and after opening a plan. */
  function changed() {
    const id = plans.id();
    if (!id) { sync.here(); show('loose'); return; } // here(): a plan that comes back (Undo) is looked up anew
    sync.remember();
    const l = link(id);
    show(l?.gone ? 'gone' : l?.readonly ? 'readonly' : dirty(plans.project(), l) ? 'saving' : 'saved');
    soon();
  }
  /** On a device that has no plan yet: the one that was saved last. @returns {Promise<boolean>} */
  async function first() {
    try { const all = await cloud.list(), f = all.find((x) => x.id === host?.file) ?? all[0]; if (f) await open(f); return !!f; } catch (e) { console.warn('Nextcloud', e); return false; }
  }
  /** The page was opened for one file (from Files, or in the app of a phone). */
  async function wanted() {
    const f = (await cloud.list().catch(() => [])).find((x) => x.id === tab.want);
    if (f) await pick(f); else say(t('The file you chose could not be opened: this is another plan.'));
  }
  function begin() {
    button.hidden = false; button.addEventListener('click', () => { if (!box.open) menu(); });
    changed();
    document.addEventListener('visibilitychange', () => { if (document.hidden) { if (timer) saveAll(); } else look(); });
    window.addEventListener('online', () => soon());
    window.addEventListener('beforeunload', (e) => { if (state === 'saving' || state === 'offline') { saveAll(); e.preventDefault(); } });
    setInterval(() => { look(); if (state === 'offline' && !timer) soon(); }, LOOK);
    inPhone(host, () => say(t('This does not work inside the app of Nextcloud. Open the plan in the browser of your phone for it.')));
    return (tab.want && link(plans.id())?.id !== tab.want ? wanted() : look()).then(saveAll);
  }
  return { first, begin, changed, menu, look, saveAll, relabel: () => show(state), /** is all of this plan in its file? */ linked: (id) => !!link(id) && !link(id).gone && sync.reads(() => plans.read(id)) && !dirty(plans.read(id), link(id)), link, within: (id, change) => sync.within(id, change), cloud, queue, state: () => state };
}

// Notes, photos and remarks in the side panel: at an object under Properties, and all of them in the tab Notes. A note
// and photos belong to an object; remarks can also be about the whole plan, and come back from a link or a file.
import { addComment, setDone, mergeComments, samePlan, marked, MAX_PHOTOS } from '../core/comments.js';
import { floorsOf, findById, uid, normalise } from '../core/model.js';
import { nameOf } from './position.js';
import { pin } from './edit.js';
import { decodeShare } from './store.js';
import { key } from './common/host.js';
import { t } from './i18n.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const NAME = key('hep.name');
const myName = () => { try { return localStorage.getItem(NAME) ?? ''; } catch { return ''; } };
const PHOTO = { side: 1024, quality: 0.7 };

/** A photo from a phone or camera as a small JPEG (a data URL). */
export async function shrink(file) {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = Math.min(1, PHOTO.side / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); // a PNG may be see-through
  g.drawImage(img, 0, 0, c.width, c.height);
  img.close();
  return c.toDataURL('image/jpeg', PHOTO.quality);
}

/** The project inside a pasted link, or null. */
async function fromLink(text) {
  const m = /#p=([\w-]+)/.exec(text.trim());
  return m ? decodeShare(m[1]) : null;
}

function comment(c, where = '') {
  const who = [c.by, c.date?.slice(0, 10)].filter(Boolean).join(' · ');
  return `<div class="comment${c.done ? ' done' : ''}"><p>${esc(c.text)}</p><p class="muted">${esc(who)}${where}</p>
<button class="btn small" data-act="commentDone" data-comment="${esc(c.id)}" aria-pressed="${!!c.done}">${esc(c.done ? t('Open again') : t('Done'))}</button> <button class="btn small" data-act="commentDelete" data-comment="${esc(c.id)}">${esc(t('Delete'))}</button></div>`;
}

const form = (object) => `<div class="field"><label>${esc(object ? t('Remark about this') : t('Remark about the whole plan'))}</label><textarea data-new="comment" rows="2"></textarea></div>
<div class="field"><label>${esc(t('Your name (optional)'))}</label><input data-new="by" maxlength="60" value="${esc(myName())}"></div>
<div class="row"><button class="btn" data-act="commentAdd" data-object="${esc(object ?? '')}">${esc(t('Add the remark'))}</button></div>`;

/** Under the properties of one object: its note, its photos and the remarks about it. */
export function noteBox(side, o) {
  const p = side.store.project, list = (p.comments ?? []).filter((c) => c.object === o.id), open = list.filter((c) => !c.done).length, photos = o.photos ?? [];
  const now = [o.note ? t('Note') : '', photos.length ? t('Photos: {n}', { n: photos.length }) : '', open ? t('Remarks: {n}', { n: open }) : ''].filter(Boolean).join(' · ');
  return side.fold('note', t('Note, photos and remarks'), `<div class="field"><label>${esc(t('Note'))}</label><textarea data-prop="note" rows="3">${esc(o.note ?? '')}</textarea></div>
<div class="photos">${photos.map((x, i) => `<figure>${x.src ? `<img src="${esc(x.src)}" alt="${esc(t('Photo {n}', { n: i + 1 }))}">` : `<p class="muted">${esc(t('This photo is only in the file.'))}</p>`}<button class="btn small" data-act="photoDelete" data-photo="${esc(x.id)}" aria-label="${esc(t('Delete photo {n}', { n: i + 1 }))}">✕</button></figure>`).join('')}</div>
<div class="row"><button class="btn" data-act="photoAdd"${photos.length >= MAX_PHOTOS ? ' disabled' : ''}>${esc(t('Add a photo'))}</button></div>
<p class="muted">${esc(t('Photos stay in this browser and in a saved file, at most {n} each; a copied link leaves them out. The note and the remarks go with the link.', { n: MAX_PHOTOS }))}</p>
${list.map((c) => comment(c)).join('')}${form(o.id)}`, now);
}

/** The tab Notes. */
export function notesTab(side) {
  const p = side.store.project, list = (p.comments ?? []).slice().sort((a, b) => (!!a.done - !!b.done) || (b.date ?? '').localeCompare(a.date ?? ''));
  const place = (c) => {
    if (!c.object) return ` · ${esc(t('the whole plan'))}`;
    const f = findById(p, c.object);
    if (!f) return ` · ${esc(t('no longer on the plan'))}`;
    const n = nameOf(f.floor, f.kind, f.obj, t);
    return ` · <button class="btn small" data-select="${esc(c.object)}">${esc(n.what)}${n.where ? ` · ${esc(n.where)}` : ''}</button>`;
  };
  let h = `<h3 tabindex="-1">${esc(t('Remarks'))}</h3><p class="muted">${esc(t('Copy a link and send it to your electrician. They write their remarks in it and send you their link; here you take over the remarks.'))}</p>`;
  h += list.map((c) => comment(c, place(c))).join('') || `<p class="muted">${esc(t('No remarks yet.'))}</p>`;
  h += form(null);
  h += `<h3>${esc(t('Take over remarks'))}</h3><div class="field"><label>${esc(t('Link you got back'))}</label><input data-new="link" autocomplete="off"></div>
<div class="row"><button class="btn" data-act="mergeLink">${esc(t('Take over from the link'))}</button><button class="btn" data-act="mergeFile">${esc(t('Take over from a file'))}</button></div>`;
  const rows = [];
  for (const { floor } of floorsOf(p)) for (const { obj, note, photos } of marked(p).get(floor.id)?.values() ?? []) {
    if (!note && !photos) continue;
    const f = findById(p, obj.id), n = nameOf(floor, f.kind, obj, t);
    rows.push(`<button class="listrow" data-select="${esc(obj.id)}"><b>${esc(n.what)}</b>${esc(n.where)}<span class="muted">${esc([obj.note, photos ? t('Photos: {n}', { n: photos }) : ''].filter(Boolean).join(' · '))}</span></button>`);
  }
  return `${h}<h3>${esc(t('Notes and photos'))}</h3>${rows.join('') || `<p class="muted">${esc(t('Choose an object and write a note, or add photos.'))}</p>`}`;
}

const pick = (accept) => new Promise((ok) => {
  const i = Object.assign(document.createElement('input'), { type: 'file', accept });
  i.onchange = () => ok(i.files[0] ?? null);
  i.oncancel = () => ok(null);
  i.click();
});

function take(side, other) {
  const { app, store } = side;
  if (!samePlan(store.project, other)) { app.toast(t('This is another plan, so its remarks do not belong here.')); return; }
  const n = store.commit((p) => mergeComments(p, other));
  app.toast(n.added || n.updated ? t('Remarks taken over: {n}.', { n: n.added + n.updated }) : t('No new remarks in it.'));
}

/** The buttons of the notes. True: it was one of them. */
export async function notesClick(side, act, el) {
  const { store, app } = side, now = () => new Date().toISOString(), value = (k) => side.el.querySelector(`[data-new=${k}]`)?.value.trim() ?? '';
  if (act === 'commentAdd') {
    const text = value('comment'), by = value('by'), object = el.dataset.object || null;
    if (!text) { app.toast(t('Write the remark first.')); return; }
    try { localStorage.setItem(NAME, by); } catch { /* not allowed: ask again next time */ }
    store.commit((p) => addComment(p, { text, by, object, now: now() }));
  } else if (act === 'commentDone') {
    store.commit((p) => setDone(p, el.dataset.comment, el.getAttribute('aria-pressed') !== 'true', now()));
  } else if (act === 'commentDelete') {
    store.commit((p) => { p.comments = p.comments.filter((c) => c.id !== el.dataset.comment); if (!p.comments.length) delete p.comments; });
  } else if (act === 'photoDelete') {
    const id = [...store.selected][0];
    store.commit(() => { const o = store.find(id).obj; o.photos = o.photos.filter((x) => x.id !== el.dataset.photo); if (!o.photos.length) delete o.photos; });
  } else if (act === 'photoAdd') {
    const id = [...store.selected][0], f = await pick('image/*');
    if (!f) return;
    let src;
    try { src = await shrink(f); } catch { app.toast(t('This picture could not be read. Use a JPEG or PNG.')); return; }
    store.commit(() => { const o = store.find(id)?.obj; if (o && (o.photos?.length ?? 0) < MAX_PHOTOS) { (o.photos ??= []).push({ id: uid('i'), src, date: now().slice(0, 10) }); pin(o); } });
  } else if (act === 'mergeLink') {
    let other = null;
    try { other = await fromLink(value('link')); } catch { /* damaged */ }
    if (!other) { app.toast(t('The link could not be read.')); return; }
    take(side, normalise(other));
  } else if (act === 'mergeFile') {
    const f = await pick('.json,application/json');
    if (!f) return;
    let other;
    try { other = normalise(JSON.parse(await f.text())); } catch { app.toast(t('This file is not a plan.')); return; }
    take(side, other);
  }
}
export const NOTE_ACTS = new Set(['commentAdd', 'commentDone', 'commentDelete', 'photoAdd', 'photoDelete', 'mergeLink', 'mergeFile']);

/** Marks on the drawing (the screen only): a dot at an object with a note or photo, a balloon with the number of open remarks. */
export function marksSvg(project, floor, k) {
  const s = 1 / k;
  let h = '';
  for (const { obj, note, photos, comments } of marked(project).get(floor.id)?.values() ?? []) {
    const c = Number.isFinite(obj.x) ? obj : obj.poly ? { x: obj.poly.reduce((a, q) => a + q.x, 0) / obj.poly.length, y: obj.poly.reduce((a, q) => a + q.y, 0) / obj.poly.length } : null;
    if (!c) continue;
    const x = c.x + 12 * s, y = c.y - 12 * s;
    h += comments ? `<g class="mark comment"><path d="M ${x - 7 * s} ${y - 7 * s} h ${14 * s} v ${12 * s} h ${-7 * s} l ${-5 * s} ${5 * s} v ${-5 * s} h ${-2 * s} Z"/><text x="${x}" y="${y - s}" font-size="${9 * s}" text-anchor="middle" dominant-baseline="central">${comments}</text></g>`
      : note || photos ? `<circle class="mark" cx="${x}" cy="${y}" r="${4 * s}"/>` : '';
  }
  return h;
}

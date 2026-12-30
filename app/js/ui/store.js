// Editor state: the project, the current building/floor, selection, undo/redo, autosave and share links.
// Changes go through commit() so that every edit can be undone and is saved.
import { normalise, clone, findById, forLink, pictures } from '../core/model.js';

const KEY = 'hep.project.v1';
const MAX_HISTORY = 100;
const HISTORY_SIZE = 60e6; // characters: a plan with photos is large, and every step of Undo holds all of it
const MAX_SHARE = 20e6; // bytes of JSON in a share link: far above any house, below what stalls the browser

export class Store {
  /** @param {import('./shelf.js').Shelf | null} shelf in Nextcloud: a place for every plan; else there is one plan */
  constructor(shelf = null) {
    this.shelf = shelf;
    this.project = null;
    this.buildingId = null;
    this.floorId = null;
    this.selected = new Set();
    this.undoStack = [];
    this.redoStack = [];
    this.listeners = new Set();
    this.saveTimer = null;
  }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(what) { for (const fn of this.listeners) fn(what); }

  /**
   * Open a project. The plan that was open can be brought back with Undo. shared: from a link, so it is not saved
   * over the user's own plan until they change something (the link stays in the address bar until then).
   * With a shelf every plan has its own place: `id` of one that is there, else a new place. It keeps the plans apart, so Undo
   * does not go back to another one. same: a newer version of the open plan; the floor stays.
   */
  load(project, { shared = false, id = null, same = false } = {}) {
    const next = normalise(project);
    this.flush(); // a waiting change belongs to the plan that goes away
    const before = this.project ? JSON.stringify(this.project) : null;
    this.project = next;
    if (!same || !this.project.buildings.some((b) => b.id === this.buildingId && b.floors.some((f) => f.id === this.floorId))) {
      const b = this.project.buildings[0];
      this.buildingId = b.id;
      this.floorId = b.floors[0].id;
    }
    this.selected.clear();
    this.undoStack = before && !this.shelf ? [before] : [];
    if (this.shelf && !same) this.shelf.use(id ?? (shared ? null : this.shelf.newId()));
    this.redoStack = [];
    if (!shared) this.save();
    this.emit('load');
  }

  get building() { return this.project.buildings.find((b) => b.id === this.buildingId) ?? this.project.buildings[0]; }
  get floor() { const b = this.building; return b.floors.find((f) => f.id === this.floorId) ?? b.floors[0]; }

  setFloor(buildingId, floorId) {
    this.buildingId = buildingId;
    this.floorId = floorId ?? this.building.floors[0].id;
    this.selected.clear();
    this.emit('floor');
  }

  /** Make a change: fn mutates the project. Records undo, saves, notifies. */
  commit(fn, what = 'change') {
    const before = JSON.stringify(this.project);
    const res = fn(this.project);
    const after = JSON.stringify(this.project);
    if (after !== before) {
      this.remember(before);
      this.redoStack = [];
      this.save();
      this.emit(what);
    }
    return res;
  }

  /** A step for Undo; the oldest go when there are many, or when they are large. */
  remember(json) {
    this.undoStack.push(json);
    let size = this.undoStack.reduce((n, s) => n + s.length, 0);
    while (this.undoStack.length > 1 && (this.undoStack.length > MAX_HISTORY || size > HISTORY_SIZE)) size -= this.undoStack.shift().length;
  }

  /** Start a drag: one undo step for many small moves. */
  beginGesture() { this.gesture = JSON.stringify(this.project); }
  endGesture() {
    if (this.gesture == null) return;
    if (this.gesture !== JSON.stringify(this.project)) {
      this.remember(this.gesture);
      this.redoStack = [];
      this.save();
      this.emit('change');
    }
    this.gesture = null;
  }

  /** Stop a drag (Esc, a second finger): everything as it was, and no undo step. */
  cancelGesture() {
    const was = this.gesture;
    this.gesture = null;
    if (was == null || was === JSON.stringify(this.project)) return;
    this.project = normalise(JSON.parse(was));
    for (const id of [...this.selected]) if (!this.find(id)) this.selected.delete(id);
    this.emit('cancel');
  }

  undo() { this.swap(this.undoStack, this.redoStack); }
  redo() { this.swap(this.redoStack, this.undoStack); }
  swap(from, to) {
    if (!from.length) return;
    to.push(JSON.stringify(this.project));
    const keep = { b: this.buildingId, f: this.floorId };
    this.project = normalise(JSON.parse(from.pop()));
    if (!this.project.buildings.some((b) => b.id === keep.b)) { this.buildingId = this.project.buildings[0].id; this.floorId = null; }
    for (const id of [...this.selected]) if (!this.find(id)) this.selected.delete(id);
    this.save();
    this.emit('undo');
  }

  find(id) { return findById(this.project, id); }

  select(ids, add = false) {
    if (!add) this.selected.clear();
    for (const id of [].concat(ids)) if (id) this.selected.add(id);
    this.emit('select');
  }

  save() {
    if (this.shelf && !this.shelf.id) this.shelf.use(this.shelf.newId()); // the first change of an example: now it is a plan
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.saveNow(), 300);
  }

  /** Write a waiting change at once (also when the page is closed). */
  flush() { if (this.saveTimer) this.saveNow(); }

  saveNow() {
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (this.shelf) { this.full = !this.shelf.save(this.project); this.onSaved?.(); return; }
    try { localStorage.setItem(KEY, JSON.stringify(this.project)); } catch { /* quota: background image too large */
      try { const p = clone(this.project); for (const x of pictures(p)) x.src = null; localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* ignore */ }
      this.onLost?.();
    }
    this.onSaved?.();
  }

  static restore() {
    try { const s = localStorage.getItem(KEY); return s ? JSON.parse(s) : null; } catch { return null; }
  }
}

// --- share links: deflate + base64url in the URL hash (see forLink for what is left out) -----------------------------

const unb64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** Send bytes through a (de)compression stream; stops with an error above max bytes. */
async function pipe(bytes, stream, max = Infinity) {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) { await reader.cancel(); throw new Error('too large'); }
    parts.push(value);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

export async function encodeShare(project) {
  const bytes = new TextEncoder().encode(JSON.stringify(forLink(project)));
  const z = await pipe(bytes, new CompressionStream('deflate-raw'));
  let s = '';
  for (let i = 0; i < z.length; i += 0x8000) s += String.fromCharCode(...z.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function decodeShare(s) {
  const z = unb64url(s);
  const bytes = await pipe(z, new DecompressionStream('deflate-raw'), MAX_SHARE);
  return JSON.parse(new TextDecoder().decode(bytes));
}

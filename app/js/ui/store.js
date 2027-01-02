// Editor state: the project, the current building/floor, selection, undo/redo, autosave and share links.
// Changes go through commit() so that every edit can be undone and is saved.
import { normalise, findById, forLink } from '../core/model.js';
import { encodeLink, decodeLink } from './common/share.js';
import { bare, heal } from './shelf.js';

const MAX_HISTORY = 100;
const HISTORY_SIZE = 60e6; // characters: a plan with photos is large, and every step of Undo holds all of it

export class Store {
  /** @param {import('./shelf.js').Shelf} shelf a place for every plan */
  constructor(shelf) {
    this.shelf = shelf;
    this.project = null;
    this.buildingId = null;
    this.floorId = null;
    this.selected = new Set();
    this.undoStack = [];
    this.redoStack = [];
    this.listeners = new Set();
    this.saveTimer = null;
    /** what became of the last save of the open plan (Shelf.save) @type {'all' | 'bare' | 'no'} */ this.kept = 'all';
    this.told = 'all'; // what the user knows of it
  }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(what) { for (const fn of this.listeners) fn(what); }

  /**
   * Open a project in a place of its own on the shelf: `id` of one that is there, else a new place. Undo does not go back to
   * another plan. shared: from a link, or the example: it gets a place with the first change (until then the link stays in the
   * address bar). same: a newer version of the open plan; the floor stays.
   */
  load(project, { shared = false, id = null, same = false } = {}) {
    const next = normalise(project);
    this.flush(); // a waiting change belongs to the plan that goes away
    if (!same) this.kept = this.told = 'all';
    this.project = next;
    if (!same || !this.project.buildings.some((b) => b.id === this.buildingId && b.floors.some((f) => f.id === this.floorId))) {
      const b = this.project.buildings[0];
      this.buildingId = b.id;
      this.floorId = b.floors[0].id;
    }
    this.selected.clear();
    this.undoStack = [];
    if (!same) this.shelf.use(id ?? (shared ? null : this.shelf.newId()));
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
    if (!this.shelf.id) this.shelf.use(this.shelf.newId()); // the first change of an example: now it is a plan
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.saveNow(), 300);
  }

  /** Write a waiting change at once (also when the page is closed). */
  flush() { if (this.saveTimer) this.saveNow(); }

  saveNow() {
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    const kept = this.kept = this.shelf.save(this.project);
    if (kept !== 'all' && kept !== this.told) this.onLost?.(kept);
    this.told = kept;
    this.onSaved?.();
  }

  /** Is everything of the open plan kept in this browser? When the last save had no room, it is tried again: a plan can be gone since. */
  safe() {
    this.flush();
    if (this.kept !== 'all' && this.shelf.id) this.saveNow();
    return this.kept === 'all';
  }

  /**
   * The open plan was saved in another tab: take that version over, or the last tab to save would undo the other. Not in the middle
   * of something, or with a change of this tab that is about to be saved: then this one goes on. @returns {boolean} taken over
   */
  elsewhere(key, value) {
    if (!this.project || !value || !this.shelf.mine(key) || this.gesture != null || this.saveTimer) return false;
    let p;
    try { p = JSON.parse(value); if (JSON.stringify(normalise(p)) === JSON.stringify(this.project)) return false; } catch { return false; } // damaged: keep ours
    if (bare(p)) heal(p, this.project); // the other tab had no room for the pictures
    this.load(p, { same: true, shared: true });
    return true;
  }
}

// --- share links: the plan in the address after # (common/share.js; see forLink for what is left out) ---------------------

const MAX_SHARE = 20e6; // bytes of JSON in a share link: far above any house, below what stalls the browser
export const encodeShare = (project) => encodeLink(forLink(project));
export const decodeShare = (s) => decodeLink(s, MAX_SHARE);

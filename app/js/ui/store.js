// Editor state: the project, the current building/floor, selection, undo/redo, autosave and share links.
// Changes go through commit() so that every edit can be undone and is saved.
import { normalise, clone } from '../core/model.js';

const KEY = 'hep.project.v1';
const MAX_HISTORY = 100;

export class Store {
  constructor() {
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

  load(project, { keepHistory = false } = {}) {
    this.project = normalise(project);
    const b = this.project.buildings[0];
    this.buildingId = b.id;
    this.floorId = b.floors[0].id;
    this.selected.clear();
    if (!keepHistory) { this.undoStack = []; this.redoStack = []; }
    this.save();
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
      this.undoStack.push(before);
      if (this.undoStack.length > MAX_HISTORY) this.undoStack.shift();
      this.redoStack = [];
      this.save();
      this.emit(what);
    }
    return res;
  }

  /** Start a drag: one undo step for many small moves. */
  beginGesture() { this.gesture = JSON.stringify(this.project); }
  endGesture() {
    if (this.gesture == null) return;
    if (this.gesture !== JSON.stringify(this.project)) {
      this.undoStack.push(this.gesture);
      this.redoStack = [];
      this.save();
      this.emit('change');
    }
    this.gesture = null;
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

  find(id) {
    for (const b of this.project.buildings) for (const f of b.floors) {
      for (const k of ['walls', 'openings', 'rooms', 'fixtures', 'points', 'panels']) {
        const o = f[k].find((x) => x.id === id);
        if (o) return { building: b, floor: f, kind: k, obj: o };
      }
    }
    return null;
  }

  select(ids, add = false) {
    if (!add) this.selected.clear();
    for (const id of [].concat(ids)) if (id) this.selected.add(id);
    this.emit('select');
  }

  save() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      try { localStorage.setItem(KEY, JSON.stringify(this.project)); } catch { /* quota: background image too large */
        try { const p = clone(this.project); for (const b of p.buildings) for (const f of b.floors) if (f.background) f.background.src = null; localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* ignore */ }
      }
    }, 300);
  }

  static restore() {
    try { const s = localStorage.getItem(KEY); return s ? JSON.parse(s) : null; } catch { return null; }
  }
}

// --- share links: deflate + base64url in the URL hash (backgrounds left out) -----------------------------

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function pipe(bytes, stream) {
  const out = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

export async function encodeShare(project) {
  const p = clone(project);
  for (const b of p.buildings) for (const f of b.floors) if (f.background?.src?.startsWith('data:')) f.background.src = null;
  const bytes = new TextEncoder().encode(JSON.stringify(p));
  const z = await pipe(bytes, new CompressionStream('deflate-raw'));
  let s = '';
  for (let i = 0; i < z.length; i += 0x8000) s += String.fromCharCode(...z.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function decodeShare(s) {
  const z = unb64url(s);
  const bytes = await pipe(z, new DecompressionStream('deflate-raw'));
  return JSON.parse(new TextDecoder().decode(bytes));
}

export { b64url };

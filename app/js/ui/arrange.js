// Working on several objects at once: copy and paste, move together, line up, spread out, find the same. No DOM
// (testable in Node). What cannot stand at its new place stays where it was; nothing is put somewhere else in silence.
import { dist, closestOnSegment, sub, dot } from '../core/geom.js';
import { uid } from '../core/model.js';
import { POINT_TYPES } from '../core/types.js';
import { openingCentre } from '../suggest/roomgeo.js';
import { pin, moveObject, snapToWall, addOpening, jointAt, followWalls, roomAtPoint } from './edit.js';

const r3 = (v) => Math.round(v * 1000) / 1000;
const COPY = { walls: 'w', rooms: 'r', openings: 'o', fixtures: 'x', points: 'p' }; // a panel is not copied: a home has one of each
const ALL = ['walls', 'openings', 'rooms', 'fixtures', 'points', 'panels'];
const STEP = 0.3; // m: a copy on the same floor stands this much beside the original

/** Copy of all objects of a floor, for restoreFloor() at every step of a drag. */
export const snapObjects = (floor) => structuredClone(Object.fromEntries(ALL.map((k) => [k, floor[k]])));

const find = (floor, id) => { for (const kind of ALL) { const obj = floor[kind].find((o) => o.id === id); if (obj) return { kind, obj }; } return null; };
const onWall = (kind, o) => kind === 'panels' || (kind === 'points' && POINT_TYPES[o.type]?.mount === 'wall' && !o.outdoor);
/** Just inside the room of something on a wall: on the wall face itself it is not sure which room is meant. */
const inward = (o) => { const a = ((o.angle ?? 0) * Math.PI) / 180; return { x: o.x + Math.cos(a) * 0.05, y: o.y + Math.sin(a) * 0.05 }; };

// --- the clipboard ---------------------------------------------------------------------------------------

/** What is needed to paste these objects later, also on another floor; null when there is nothing to copy. */
export function copyObjects(floor, ids) {
  const items = [];
  for (const kind of Object.keys(COPY)) for (const obj of floor[kind]) {
    if (ids.includes(obj.id)) items.push({ kind, obj: structuredClone(obj), at: kind === 'openings' ? openingCentre(floor, obj) : null });
  }
  if (!items.length) return null;
  const all = items.flatMap(({ kind, obj, at }) => (kind === 'walls' ? [obj.a, obj.b] : kind === 'rooms' ? obj.poly : [at ?? obj]));
  const mid = (k) => (Math.min(...all.map((q) => q[k])) + Math.max(...all.map((q) => q[k]))) / 2;
  return { floorId: floor.id, items, centre: { x: mid('x'), y: mid('y') }, times: 0 };
}

/**
 * Paste on a floor. at: the middle of the copies comes there; else beside the originals (each time a step further), and
 * on another floor, or after a cut, at the same place. Returns { ids, missed }: missed found no wall to stand on.
 */
export function pasteObjects(floor, clip, at = null) {
  const steps = at || clip.floorId !== floor.id ? 0 : clip.times;
  const d = at ? { x: at.x - clip.centre.x, y: at.y - clip.centre.y } : { x: steps * STEP, y: steps * STEP };
  const ids = new Map(), made = [];
  let missed = 0;
  for (const { kind, obj, at: middle } of clip.items) {
    const c = { ...structuredClone(obj), id: uid(COPY[kind]), origin: 'user', pinned: true };
    if (kind === 'walls') for (const k of ['a', 'b']) c[k] = { x: r3(c[k].x + d.x), y: r3(c[k].y + d.y) };
    else if (kind === 'rooms') c.poly = c.poly.map((q) => ({ x: r3(q.x + d.x), y: r3(q.y + d.y) }));
    else if (kind === 'openings') {
      const own = ids.get(c.wallId), wall = !at && clip.floorId === floor.id ? floor.walls.find((w) => w.id === c.wallId) : null;
      if (own) c.wallId = own;
      else if (wall) c.t = r3(Math.max(c.width / 2, Math.min(dist(wall.a, wall.b) - c.width / 2, c.t + steps * (c.width + 0.1))));
      else {
        const o = middle && addOpening(floor, c.kind, { x: middle.x + d.x, y: middle.y + d.y }, { width: c.width, sill: c.sill });
        if (!o) { missed++; continue; }
        floor.openings.pop();
        Object.assign(c, { wallId: o.wallId, t: o.t, exterior: o.exterior });
      }
    } else {
      delete c.progress; // a copy is not built yet
      if (!place(floor, kind, c, d)) { missed++; continue; }
    }
    floor[kind].push(c);
    ids.set(obj.id, c.id); made.push(c);
  }
  // a switch goes with the copy of its light; else it keeps the light, when that is on this floor
  const here = new Set(floor.points.map((p) => p.id));
  for (const c of made) if (c.fixtureId) { c.fixtureId = ids.get(c.fixtureId); if (!c.fixtureId) delete c.fixtureId; } // the outlet of an appliance: of its copy, or of none
  for (const c of made) if (c.controls) c.controls = c.controls.map((id) => ids.get(id) ?? id).filter((id) => here.has(id));
  if (made.length) clip.times++;
  return { ids: made.map((c) => c.id), missed, of: ids };
}

/** Put a copied point or piece of furniture on this floor, moved by d. False: a point for a wall, and there is no wall. */
function place(floor, kind, c, d) {
  for (const k of ['roomId', 'wallId', 'edge', 's']) delete c[k];
  if (onWall(kind, c)) {
    const q = inward(c), to = { x: q.x + d.x, y: q.y + d.y };
    if (!snapToWall(floor, to)) return false;
    moveObject(floor, kind, c, to, d);
    return true;
  }
  const to = { x: r3(c.x + d.x), y: r3(c.y + d.y) };
  if (c.outdoor) { Object.assign(c, to, { roomId: snapToWall(floor, to, 1)?.roomId ?? null }); return true; }
  moveObject(floor, kind, c, to, d);
  c.roomId ??= null;
  return true;
}

// --- moving together -------------------------------------------------------------------------------------

/**
 * Move several objects by d, from where they stand now. The walls against moved walls keep touching them, and rooms and
 * points follow their walls; a door or window goes with its wall. loose: walls that were just copied, nothing belongs to them.
 */
export function moveGroup(floor, ids, d, { loose = false } = {}) {
  const sel = ids.map((id) => find(floor, id)).filter(Boolean), walls = sel.filter((x) => x.kind === 'walls').map((x) => x.obj), mine = new Set(walls);
  if (walls.length) {
    const before = structuredClone({ walls: floor.walls }), ends = new Map();
    if (!loose) for (const w of walls) {
      const L = dist(w.a, w.b) || 1, n = { x: -(w.b.y - w.a.y) / L, y: (w.b.x - w.a.x) / L };
      for (const key of ['a', 'b']) for (const j of jointAt(floor, w[key])) if (!mine.has(j.wall)) ends.set(j.wall[j.key], { ...j, d });
      // a wall that ends somewhere along this one follows only sideways, so it stays straight
      for (const o of floor.walls) if (!mine.has(o)) for (const key of ['a', 'b']) {
        if (ends.has(o[key]) || closestOnSegment(o[key], w.a, w.b).d > (w.thickness + o.thickness) / 2 + 0.02) continue;
        const k = dot(d, n);
        ends.set(o[key], { wall: o, key, d: { x: n.x * k, y: n.y * k } });
      }
    }
    for (const w of walls) { for (const key of ['a', 'b']) w[key] = { x: r3(w[key].x + d.x), y: r3(w[key].y + d.y) }; pin(w); }
    for (const { wall, key, d: by } of ends.values()) {
      const was = wall[key], keep = floor.openings.filter((o) => o.wallId === wall.id).map((o) => ({ o, c: openingCentre(floor, o) }));
      wall[key] = { x: r3(was.x + by.x), y: r3(was.y + by.y) };
      pin(wall);
      // its doors and windows keep their place in the home
      const L = dist(wall.a, wall.b) || 1, dir = { x: (wall.b.x - wall.a.x) / L, y: (wall.b.y - wall.a.y) / L };
      for (const { o, c } of keep) o.t = r3(Math.max(o.width / 2, Math.min(L - o.width / 2, dot(sub(c, wall.a), dir))));
    }
    if (!loose) followWalls(floor, before);
  }
  const moved = new Set(walls.map((w) => w.id));
  for (const { kind, obj } of sel) {
    if (kind === 'walls' || (walls.length && !loose && kind === 'rooms') || (obj.wallId && moved.has(obj.wallId))) continue;
    const c = kind === 'openings' ? openingCentre(floor, obj) : onWall(kind, obj) ? inward(obj) : obj;
    moveObject(floor, kind, obj, kind === 'rooms' ? null : { x: r3(c.x + d.x), y: r3(c.y + d.y) }, d);
  }
}

// --- lining up -------------------------------------------------------------------------------------------

/** Move one object by d if it can stand exactly there; what hangs on a wall only goes along it. */
function shift(floor, kind, o, d) {
  if (Math.hypot(d.x, d.y) < 0.0005) return false;
  const was = structuredClone(o), centre = () => (kind === 'openings' ? openingCentre(floor, o) : { x: o.x, y: o.y });
  const c = centre(), from = onWall(kind, o) ? inward(o) : c;
  moveObject(floor, kind, o, { x: r3(from.x + d.x), y: r3(from.y + d.y) }, d);
  if (dist(centre(), { x: c.x + d.x, y: c.y + d.y }) < 0.015) return true;
  for (const k of Object.keys(o)) delete o[k];
  Object.assign(o, was);
  return false;
}

const movable = (floor, ids, boxOf) => ids.map((id) => find(floor, id)).filter((x) => x && x.kind !== 'walls' && x.kind !== 'rooms')
  .map((x) => ({ ...x, box: boxOf(floor, x.kind, x.obj) })).filter((x) => x.box);
const SIDES = { left: ['x', 0], centre: ['x', 0.5], right: ['x', 1], top: ['y', 0], middle: ['y', 0.5], bottom: ['y', 1] };

/** Line objects up with the outermost one, or with the middle of them all. Returns { moved, stuck }. */
export function alignObjects(floor, ids, side, boxOf) {
  const list = movable(floor, ids, boxOf), [k, part] = SIDES[side];
  const at = (b) => b[`${k}0`] + (b[`${k}1`] - b[`${k}0`]) * part;
  const all = list.reduce((m, { box }) => ({ [`${k}0`]: Math.min(m[`${k}0`], box[`${k}0`]), [`${k}1`]: Math.max(m[`${k}1`], box[`${k}1`]) }), { [`${k}0`]: Infinity, [`${k}1`]: -Infinity });
  return apply(floor, list, (x) => at(all) - at(x.box), k);
}

/** The same free space between the objects from left to right (x) or top to bottom (y); the outer two stay. */
export function distributeObjects(floor, ids, k, boxOf) {
  const list = movable(floor, ids, boxOf).sort((p, q) => p.box[`${k}0`] + p.box[`${k}1`] - q.box[`${k}0`] - q.box[`${k}1`]);
  if (list.length < 3) return { moved: 0, stuck: 0 };
  const size = (b) => b[`${k}1`] - b[`${k}0`], gap = (list.at(-1).box[`${k}1`] - list[0].box[`${k}0`] - list.reduce((s, x) => s + size(x.box), 0)) / (list.length - 1);
  const to = new Map();
  let v = list[0].box[`${k}0`];
  for (const x of list) { to.set(x, v); v += size(x.box) + gap; }
  return apply(floor, list, (x) => to.get(x) - x.box[`${k}0`], k);
}

function apply(floor, list, by, k) {
  let moved = 0, stuck = 0;
  for (const x of list) {
    const v = by(x);
    if (Math.abs(v) < 0.0005) continue;
    if (shift(floor, x.kind, x.obj, k === 'x' ? { x: v, y: 0 } : { x: 0, y: v })) moved++; else stuck++;
  }
  return { moved, stuck };
}

/** Give the points on a wall the height of the first one that was selected. Returns how many changed. */
export function levelObjects(floor, ids) {
  const list = ids.map((id) => find(floor, id)).filter((x) => x?.kind === 'points' && x.obj.h != null).map((x) => x.obj);
  const rest = list.slice(1).filter((o) => o.h !== list[0].h);
  for (const o of rest) { o.h = list[0].h; pin(o); }
  return rest.length;
}

// --- finding ---------------------------------------------------------------------------------------------

/** The objects in a box drawn on the plan: walls and rooms when all of them lies in it, the rest by their middle. */
export function objectsIn(floor, box, kinds, boxOf) {
  const out = [];
  for (const kind of kinds) for (const o of floor[kind]) {
    const b = boxOf(floor, kind, o);
    if (!b) continue;
    const c = kind === 'walls' || kind === 'rooms' ? b : { x0: (b.x0 + b.x1) / 2, x1: (b.x0 + b.x1) / 2, y0: (b.y0 + b.y1) / 2, y1: (b.y0 + b.y1) / 2 };
    if (c.x0 >= box.x0 && c.x1 <= box.x1 && c.y0 >= box.y0 && c.y1 <= box.y1) out.push(o.id);
  }
  return out;
}

const typeOf = (kind, o) => (kind === 'openings' || kind === 'panels' ? o.kind : kind === 'walls' ? !!o.exterior : o.type ?? null);
/** Everything on the floor of the same kind and type as one of these objects. */
export function sameType(floor, ids) {
  const want = new Set(ids.map((id) => find(floor, id)).filter(Boolean).map((x) => `${x.kind}/${typeOf(x.kind, x.obj)}`));
  return ALL.flatMap((kind) => floor[kind].filter((o) => want.has(`${kind}/${typeOf(kind, o)}`)).map((o) => o.id));
}

/** The objects of these kinds in the room at p. */
export function inRoom(floor, p, kinds) {
  const room = roomAtPoint(floor, p);
  return room ? kinds.filter((k) => ['fixtures', 'points', 'panels'].includes(k)).flatMap((k) => floor[k].filter((o) => o.roomId === room.id).map((o) => o.id)) : [];
}

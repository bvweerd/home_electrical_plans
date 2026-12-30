// Editing operations on the model, without DOM (testable in Node). Every user edit pins the object, so a new
// suggestion run keeps it (CLAUDE.md rule 2).
import { dist, pointInPoly, closestOnSegment, sub, dot, centroid } from '../core/geom.js';
import { uid, findById, removeById } from '../core/model.js';
import { rememberRemoved } from '../core/removed.js';
import { POINT_TYPES, FIXTURE_TYPES } from '../core/types.js';
import { roomEdges, posOn, facing } from '../suggest/roomgeo.js';

export const pin = (o) => { o.pinned = true; return o; };

export const roomAtPoint = (floor, p) => floor.rooms.find((r) => pointInPoly(p, r.poly)) ?? null;

/** Nearest wall face of the room around p (any distance), else of any room within maxD: { x, y, angle, roomId, wallId, edge, s } or null. */
export function snapToWall(floor, p, maxD = 0.6) {
  let best = null;
  // inside a room the nearest of its own wall faces wins at any distance (a click in the middle of a room)
  const inRoom = roomAtPoint(floor, p);
  const rooms = inRoom ? [inRoom] : floor.rooms;
  if (inRoom) maxD = Infinity;
  for (const room of rooms) {
    for (const e of roomEdges(floor, room)) {
      const c = closestOnSegment(p, e.a, e.b);
      if (c.d > maxD || (best && c.d >= best.d)) continue;
      const s = Math.max(0.05, Math.min(e.len - 0.05, dot(sub(c.point, e.a), e.dir)));
      const q = posOn(e, s);
      best = { d: c.d, x: q.x, y: q.y, angle: facing(e), roomId: room.id, wallId: e.wall?.id ?? null, edge: e.i, s };
    }
  }
  return best;
}

/** A new point of a type at p (wall types snap to the nearest wall face). Returns the point or null. */
export function makePoint(floor, type, p, extra = {}) {
  const pt = POINT_TYPES[type];
  if (!pt) return null;
  const base = { id: uid('p'), type, origin: 'user', pinned: true, ...extra };
  if (type === 'meter' || type === 'ev_charger' || pt.outdoor) {
    const w = snapToWall(floor, p, 1.0);
    return { ...base, x: p.x, y: p.y, angle: w ? w.angle + 180 : 0, h: pt.h ?? 1.2, roomId: w?.roomId ?? null, outdoor: true };
  }
  if (pt.mount === 'ceiling') {
    const r = roomAtPoint(floor, p);
    return { ...base, x: p.x, y: p.y, angle: 0, h: null, roomId: r?.id ?? null };
  }
  const w = snapToWall(floor, p);
  if (!w) return null;
  const { d, ...pos } = w;
  return { ...base, ...pos, h: pt.h ?? 0.25, sockets: pt.sockets };
}

/** Move a point/panel/fixture/opening/wall/room to (or by) a position. */
export function moveObject(floor, kind, o, p, delta) {
  pin(o);
  if (kind === 'points' || kind === 'panels') {
    const pt = POINT_TYPES[o.type];
    if (kind === 'panels' || (pt && pt.mount === 'wall' && !o.outdoor)) {
      const w = snapToWall(floor, p);
      if (w) { const { d, ...pos } = w; Object.assign(o, pos); return; }
    }
    o.x = p.x; o.y = p.y;
    if (pt?.mount === 'ceiling') o.roomId = roomAtPoint(floor, p)?.id ?? o.roomId;
    return;
  }
  if (kind === 'fixtures') { o.x = p.x; o.y = p.y; o.roomId = roomAtPoint(floor, p)?.id ?? o.roomId; delete o.edge; delete o.s; return; }
  if (kind === 'openings') {
    const w = floor.walls.find((x) => x.id === o.wallId);
    if (!w) return;
    const L = dist(w.a, w.b);
    const t = dot(sub(p, w.a), { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L });
    o.t = Math.round(Math.max(o.width / 2, Math.min(L - o.width / 2, t)) * 100) / 100;
    return;
  }
  if (kind === 'walls' && delta) {
    for (const q of [o.a, o.b]) { q.x = r3(q.x + delta.x); q.y = r3(q.y + delta.y); }
    return;
  }
  if (kind === 'rooms' && delta) {
    for (const q of o.poly) { q.x = r3(q.x + delta.x); q.y = r3(q.y + delta.y); }
  }
}

const r3 = (v) => Math.round(v * 1000) / 1000;
const JOIN = 0.02; // wall ends closer than this are one joint

/**
 * Wall ends at a corner: [{ wall, key: 'a'|'b' }] for every wall end at p. Drawn walls meet end to end;
 * imported walls overlap at corners by about half a wall thickness, so "at p" allows for that.
 */
export function jointAt(floor, p, except = null) {
  const out = [];
  for (const w of floor.walls) for (const key of ['a', 'b']) {
    if (w !== except && dist(w[key], p) < Math.max(JOIN, w.thickness * 1.2)) out.push({ wall: w, key });
  }
  return out;
}

/**
 * Move one wall end to q and keep the plan consistent: openings on the wall keep their place in the world
 * (their distance from end a changes when a moves). Returns nothing.
 */
function moveEnd(w, key, q, floor) {
  const old = { ...w[key] };
  w[key] = { x: r3(q.x), y: r3(q.y) };
  if (key === 'a') {
    const L = dist(w.a, w.b) || 1;
    const dir = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L };
    const shift = dot(sub(old, w.a), dir);
    for (const o of floor.openings) if (o.wallId === w.id) o.t = r3(o.t + shift);
  }
  for (const o of floor.openings) if (o.wallId === w.id) {
    const L = dist(w.a, w.b);
    o.t = r3(Math.max(o.width / 2, Math.min(L - o.width / 2, o.t)));
  }
  pin(w);
}

/** Drag a corner from p to q: every wall end at the joint moves by the same amount (the corner stays closed). */
export function moveJoint(floor, joint, p, q) {
  const d = sub(q, p);
  for (const { wall, key } of joint) moveEnd(wall, key, { x: wall[key].x + d.x, y: wall[key].y + d.y }, floor);
}

/**
 * Move a wall sideways by the part of delta perpendicular to it. Walls joined at its ends follow (the corners
 * stay closed) and walls that end against it (T-junctions) are lengthened or shortened to keep touching it.
 * Rooms and points follow with followWalls().
 */
export function moveWall(floor, w, delta) {
  const L = dist(w.a, w.b) || 1;
  const dir = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L };
  const n = { x: -dir.y, y: dir.x };
  const k = delta.x * n.x + delta.y * n.y;
  if (Math.abs(k) < 1e-4) return;
  const d = { x: n.x * k, y: n.y * k };
  // walls that end against this one (corners and T-junctions): their end slides along its own wall, keeping
  // its distance to this wall's line (imported corners overlap a little)
  const ends = [];
  for (const o of floor.walls) {
    if (o === w) continue;
    for (const key of ['a', 'b']) {
      const e = o[key];
      if (closestOnSegment(e, w.a, w.b).d > (w.thickness + o.thickness) / 2 + JOIN) continue;
      const other = o[key === 'a' ? 'b' : 'a'];
      if (dist(other, e) < 1e-6 || closestOnSegment(other, w.a, w.b).d < (w.thickness + o.thickness) / 2 + JOIN) continue;
      ends.push({ o, key, off: dot(sub(e, w.a), n) });
    }
  }
  moveEnd(w, 'a', { x: w.a.x + d.x, y: w.a.y + d.y }, floor);
  moveEnd(w, 'b', { x: w.b.x + d.x, y: w.b.y + d.y }, floor);
  for (const { o, key, off } of ends) {
    const other = o[key === 'a' ? 'b' : 'a'], e = o[key];
    const u = sub(e, other), den = dot(u, n);
    if (Math.abs(den) < 1e-6) continue; // parallel: it continues this wall in line and stays where it is
    const s = (dot(sub(w.a, other), n) + off) / den;
    moveEnd(o, key, { x: other.x + u.x * s, y: other.y + u.y * s }, floor);
  }
}

/** Give a wall a new length: end b moves along the wall, the walls at that corner follow, and so do rooms. */
export function setWallLength(floor, w, len) {
  const snap = snapFloor(floor), L = dist(w.a, w.b) || 1;
  const q = { x: w.a.x + (w.b.x - w.a.x) * len / L, y: w.a.y + (w.b.y - w.a.y) * len / L };
  moveJoint(floor, jointAt(floor, w.b), { ...w.b }, q);
  followWalls(floor, snap);
}

/** Copy of what a wall edit changes, to start every drag step from (see restoreFloor). */
export function snapFloor(floor) {
  return structuredClone({ walls: floor.walls, openings: floor.openings, rooms: floor.rooms, points: floor.points, panels: floor.panels });
}

/** Put the objects of a floor back as they were in snap (same objects, so references and ids stay valid). */
export function restoreFloor(floor, snap) {
  for (const k of Object.keys(snap)) {
    const m = new Map(snap[k].map((o) => [o.id, o]));
    for (const o of floor[k]) {
      const s = m.get(o.id);
      if (!s) continue;
      for (const key of Object.keys(o)) delete o[key];
      Object.assign(o, structuredClone(s));
    }
  }
}

const lerp = (a, b, s) => ({ x: a.x + (b.x - a.x) * s, y: a.y + (b.y - a.y) * s });
const frame = (w) => {
  const L = dist(w.a, w.b) || 1;
  const dir = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L };
  return { L, dir, n: { x: -dir.y, y: dir.x } };
};

/**
 * After walls moved (before: the walls as they were, from snapFloor): room corners on a moved wall keep their
 * distance to it, so the room keeps its shape and still meets the wall face; points and panels on a moved wall
 * keep their place along it. Corners on two moved walls follow both.
 */
export function followWalls(floor, before) {
  const old = new Map(before.walls.map((w) => [w.id, w]));
  const moved = [];
  for (const w of floor.walls) {
    const o = old.get(w.id);
    if (o && (dist(o.a, w.a) > 1e-4 || dist(o.b, w.b) > 1e-4)) moved.push({ o, w, fo: frame(o), fw: frame(w) });
  }
  if (!moved.length) return;
  for (const r of floor.rooms) {
    r.poly = r.poly.map((q) => {
      // each nearby moved wall: the corner stays on the line parallel to the wall at the same distance
      const lines = [];
      for (const { o, w, fo, fw } of moved) {
        const v = sub(q, o.a), along = dot(v, fo.dir), off = dot(v, fo.n);
        if (along < -o.thickness || along > fo.L + o.thickness || Math.abs(off) > o.thickness / 2 + 0.1) continue;
        if (lines.some((l) => Math.abs(l.n.x * fw.n.y - l.n.y * fw.n.x) < 0.1)) continue; // parallel: one is enough
        lines.push({ n: fw.n, c: dot(w.a, fw.n) + off });
      }
      if (!lines.length) return q;
      if (lines.length === 1) {
        const { n, c } = lines[0], k = c - dot(q, n);
        return { x: r3(q.x + n.x * k), y: r3(q.y + n.y * k) };
      }
      const [A, B] = lines, det = A.n.x * B.n.y - A.n.y * B.n.x;
      return { x: r3((A.c * B.n.y - B.c * A.n.y) / det), y: r3((A.n.x * B.c - B.n.x * A.c) / det) };
    });
  }
  const byId = new Map(moved.map((m) => [m.w.id, m]));
  for (const p of [...floor.points, ...floor.panels]) {
    const m = p.wallId && byId.get(p.wallId);
    if (!m) continue;
    const { o, w, fo, fw } = m;
    const v = sub(p, o.a), s = Math.max(0, Math.min(1, dot(v, fo.dir) / fo.L)), off = dot(v, fo.n);
    const q = lerp(w.a, w.b, s);
    p.x = r3(q.x + fw.n.x * off); p.y = r3(q.y + fw.n.y * off);
    const turn = Math.atan2(fw.dir.y, fw.dir.x) - Math.atan2(fo.dir.y, fo.dir.x);
    if (p.angle != null && Math.abs(turn) > 1e-6) p.angle = Math.round((((p.angle + turn * 180 / Math.PI) % 360) + 360) % 360);
    delete p.edge; delete p.s;
  }
}

/**
 * Snap a drawing position: grid, existing wall ends, and 0/90° from the previous point. on: false gives whole centimetres
 * only. kind says what it snapped to: 'end' (a wall end), 'line' (straight from the previous point), 'grid' or null.
 */
export function snapAt(floor, p, prev = null, { grid = 0.05, on = true } = {}) {
  if (!on) return { x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100, kind: null };
  let q = { x: Math.round(p.x / grid) * grid, y: Math.round(p.y / grid) * grid }, kind = 'grid';
  for (const w of floor.walls) for (const e of [w.a, w.b]) if (dist(e, p) < 0.25) { q = { x: e.x, y: e.y }; kind = 'end'; }
  if (prev) {
    const was = { ...q }, dx = q.x - prev.x, dy = q.y - prev.y;
    if (Math.abs(dx) > 3 * Math.abs(dy)) q.y = prev.y;
    else if (Math.abs(dy) > 3 * Math.abs(dx)) q.x = prev.x;
    if (kind === 'grid' ? q.x === prev.x || q.y === prev.y : dist(was, q) > 1e-6) kind = 'line';
  }
  return { x: r3(q.x), y: r3(q.y), kind };
}
/** The position of snapAt alone. */
export function snapDraw(floor, p, prev = null, opts = {}) { const { x, y } = snapAt(floor, p, prev, opts); return { x, y }; }

export function addWall(floor, a, b, { thickness = 0.12, exterior = false } = {}) {
  if (dist(a, b) < 0.1) return null;
  const w = { id: uid('w'), a: { ...a }, b: { ...b }, thickness, exterior, origin: 'user', pinned: true };
  floor.walls.push(w);
  return w;
}

/** Door or window on the nearest wall at p. */
export function addOpening(floor, kind, p, { width = kind === 'door' ? 0.9 : 1.2, sill = kind === 'door' ? 0 : 0.8 } = {}) {
  let best = null;
  for (const w of floor.walls) {
    const c = closestOnSegment(p, w.a, w.b);
    if (c.d > w.thickness / 2 + 0.3 || (best && c.d >= best.d)) continue;
    best = { w, d: c.d };
  }
  if (!best) return null;
  const { w } = best;
  const L = dist(w.a, w.b);
  if (L < width + 0.1) return null;
  const t = dot(sub(p, w.a), { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L });
  const o = { id: uid('o'), wallId: w.id, kind, t: r3(Math.max(width / 2, Math.min(L - width / 2, t))), width, sill, exterior: !!w.exterior, origin: 'user', pinned: true };
  floor.openings.push(o);
  return o;
}

export function addFixture(floor, type, p) {
  const ft = FIXTURE_TYPES[type];
  if (!ft) return null;
  const r = roomAtPoint(floor, p);
  const x = { id: uid('x'), type, x: r3(p.x), y: r3(p.y), w: ft.w, d: ft.d, rot: 90, roomId: r?.id ?? null, origin: 'user', pinned: true };
  floor.fixtures.push(x);
  return x;
}

export function addRoom(floor, poly, type = null, name = null) {
  const r = { id: uid('r'), poly: poly.map((q) => ({ x: r3(q.x), y: r3(q.y) })), type, name, origin: 'user', pinned: true };
  floor.rooms.push(r);
  // fixtures and points inside get the room
  for (const o of [...floor.fixtures, ...floor.points]) if (!o.roomId && pointInPoly(o, r.poly)) o.roomId = r.id;
  return r;
}

export function addPanel(floor, kind, p, building) {
  const w = snapToWall(floor, p);
  if (!w) return null;
  const { d, ...pos } = w;
  const name = kind === 'main' ? 'Consumer unit' : kind === 'media' ? 'Media cabinet' : `Sub-panel ${building?.name ?? ''}`.trim();
  const o = { id: uid('c'), kind, name, ...pos, h: kind === 'media' ? 0.4 : 1.5, origin: 'user', pinned: true };
  floor.panels.push(o);
  return o;
}

/** Delete objects; deleting a room keeps its walls, deleting a wall removes its openings. A deleted suggestion stays away. */
export function deleteIds(project, ids) {
  let n = 0;
  for (const id of ids) {
    const fd = findById(project, id);
    if (!fd) continue;
    // a curved wall goes as a whole
    if (fd.obj.arc) for (const w of fd.floor.walls.filter((x) => x.arc === fd.obj.arc && x.id !== id)) removeById(project, w.id);
    rememberRemoved(fd.floor, fd.kind, fd.obj);
    if (removeById(project, id)) n++;
  }
  return n;
}

/**
 * A copy beside each point, piece of furniture, door or window; what hangs on a wall goes along that wall. Returns the
 * ids of the copies. A switch keeps what it controls; the copy of a light is not linked yet.
 */
export function duplicateObjects(floor, ids) {
  const out = [];
  for (const id of ids) for (const [kind, prefix] of [['points', 'p'], ['fixtures', 'x'], ['openings', 'o']]) {
    const o = floor[kind].find((x) => x.id === id);
    if (!o) continue;
    const c = { ...structuredClone(o), id: uid(prefix), origin: 'user', pinned: true };
    if (kind === 'openings') {
      const w = floor.walls.find((x) => x.id === o.wallId), L = w ? dist(w.a, w.b) : 0, step = o.width + 0.1;
      c.t = r3(o.t + step + o.width / 2 <= L ? o.t + step : Math.max(o.width / 2, o.t - step));
    } else {
      // beside it as it lies on the plan: furniture its own width further, a point 30 cm
      const turned = Math.round(((o.rot ?? 90) - 90) / 90) % 2 !== 0, a = ((o.angle ?? 0) * Math.PI) / 180, usual = FIXTURE_TYPES[o.type] ?? { w: 0.6, d: 0.6 };
      const d = kind === 'fixtures' ? { x: (turned ? o.d ?? usual.d : o.w ?? usual.w) + 0.05, y: 0 } : POINT_TYPES[o.type]?.mount === 'wall' ? { x: -Math.sin(a) * 0.3, y: Math.cos(a) * 0.3 } : { x: 0.5, y: 0 };
      const room = floor.rooms.find((r) => r.id === o.roomId), free = (q) => !room || pointInPoly(q, room.poly);
      const plus = { x: r3(o.x + d.x), y: r3(o.y + d.y) }, minus = { x: r3(o.x - d.x), y: r3(o.y - d.y) };
      moveObject(floor, kind, c, free(plus) || !free(minus) ? plus : minus, d);
    }
    floor[kind].push(c); out.push(c.id);
  }
  return out;
}

/** Rotate a fixture by 90°. */
export function rotateFixture(x) { pin(x); x.rot = ((x.rot ?? 90) + 90) % 360; }

/** Scale everything on a floor (after calibration): factor = real / measured. */
export function scaleFloor(floor, k) {
  const sp = (q) => { q.x = r3(q.x * k); q.y = r3(q.y * k); };
  for (const w of floor.walls) { sp(w.a); sp(w.b); }
  for (const o of floor.openings) { o.t = r3(o.t * k); o.width = r3(o.width * k); }
  for (const r of floor.rooms) r.poly.forEach(sp);
  for (const x of [...floor.fixtures, ...floor.points, ...floor.panels, ...(floor.removed ?? [])]) { sp(x); if (x.s != null) x.s = r3(x.s * k); }
  if (floor.background) { floor.background.scale /= k; floor.background.x = r3((floor.background.x ?? 0) * k); floor.background.y = r3((floor.background.y ?? 0) * k); }
}

export { centroid };

// Editing operations on the model, without DOM (testable in Node). Every user edit pins the object, so a new
// suggestion run keeps it (CLAUDE.md rule 2).
import { dist, pointInPoly, closestOnSegment, sub, dot, centroid } from '../core/geom.js';
import { uid, removeById } from '../core/model.js';
import { POINT_TYPES, FIXTURE_TYPES } from '../core/types.js';
import { roomEdges, posOn, facing } from '../suggest/roomgeo.js';

export const pin = (o) => { o.pinned = true; return o; };

export const roomAtPoint = (floor, p) => floor.rooms.find((r) => pointInPoly(p, r.poly)) ?? null;

/** Nearest wall face of any room within maxD: { x, y, angle, roomId, wallId, edge, s } or null. */
export function snapToWall(floor, p, maxD = 0.6) {
  let best = null;
  const rooms = roomAtPoint(floor, p) ? [roomAtPoint(floor, p)] : floor.rooms;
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

/** Snap a drawing position: grid, existing wall ends, and 0/90° from the previous point. */
export function snapDraw(floor, p, prev = null, grid = 0.05) {
  let q = { x: Math.round(p.x / grid) * grid, y: Math.round(p.y / grid) * grid };
  for (const w of floor.walls) for (const e of [w.a, w.b]) if (dist(e, p) < 0.25) q = { x: e.x, y: e.y };
  if (prev) {
    const dx = q.x - prev.x, dy = q.y - prev.y;
    if (Math.abs(dx) > 3 * Math.abs(dy)) q.y = prev.y;
    else if (Math.abs(dy) > 3 * Math.abs(dx)) q.x = prev.x;
  }
  return { x: r3(q.x), y: r3(q.y) };
}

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

/** Delete objects; deleting a room keeps its walls, deleting a wall removes its openings. */
export function deleteIds(project, ids) {
  let n = 0;
  for (const id of ids) if (removeById(project, id)) n++;
  return n;
}

/** Rotate a fixture by 90°. */
export function rotateFixture(x) { pin(x); x.rot = ((x.rot ?? 90) + 90) % 360; }

/** Scale everything on a floor (after calibration): factor = real / measured. */
export function scaleFloor(floor, k) {
  const sp = (q) => { q.x = r3(q.x * k); q.y = r3(q.y * k); };
  for (const w of floor.walls) { sp(w.a); sp(w.b); }
  for (const o of floor.openings) { o.t = r3(o.t * k); o.width = r3(o.width * k); }
  for (const r of floor.rooms) r.poly.forEach(sp);
  for (const x of [...floor.fixtures, ...floor.points, ...floor.panels]) { sp(x); if (x.s != null) x.s = r3(x.s * k); }
  if (floor.background) { floor.background.scale /= k; floor.background.x = r3((floor.background.x ?? 0) * k); floor.background.y = r3((floor.background.y ?? 0) * k); }
}

export { centroid };

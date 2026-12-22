// Where an object is, the way you measure it in the room: the distance along the wall to the corners, or to the
// walls around it. Also the names of objects, keyboard steps and resizing. No DOM (testable in Node).
import { sub, add, mul, dot, dist, edges, simplify, pointInPoly, closestOnSegment } from '../core/geom.js';
import { POINT_TYPES, FIXTURE_TYPES, ROOM_TYPES } from '../core/types.js';
import { roomEdges, openingCentre, wallInfo, facing } from '../suggest/roomgeo.js';
import { pin, moveObject, moveWall, followWalls, snapFloor } from './edit.js';

const r3 = (v) => Math.round(v * 1000) / 1000;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const BOX = 0.05; // half a box: the closest a box centre comes to a corner

/** The faces of a room from corner to corner (not cut where another wall meets the other side). */
const faces = (room) => edges(simplify(room.poly));

/** The face the position lies on: nearest within tol, facing the same way as the object when that is known. */
function faceAt(room, p, tol, angle = null) {
  let best = null;
  for (const e of faces(room)) {
    const d = closestOnSegment(p, e.a, e.b).d;
    if (d > tol) continue;
    const other = angle != null && Math.abs(((facing(e) - angle) % 360 + 540) % 360 - 180) > 5 ? 1 : 0;
    if (!best || other < best.other || (other === best.other && d < best.d)) best = { e, d, other };
  }
  return best?.e ?? null;
}

/** Which wall of the room a face is, as seen on the drawing (the drawing does not know where north is). */
export function sideName(normal) {
  if (Math.abs(normal.x) > 3 * Math.abs(normal.y)) return normal.x > 0 ? 'left wall' : 'right wall';
  if (Math.abs(normal.y) > 3 * Math.abs(normal.x)) return normal.y > 0 ? 'upper wall' : 'lower wall';
  return 'sloping wall';
}

/** The room an object belongs to. */
export function roomOf(floor, kind, o) {
  if (kind === 'rooms') return o;
  if (kind === 'walls') return null;
  if (kind === 'openings') {
    const c = openingCentre(floor, o), w = floor.walls.find((x) => x.id === o.wallId);
    if (!c) return null;
    // a door lies between two rooms: take the one where all of it is between the corners, with the most space
    let best = null;
    for (const r of floor.rooms) {
      const e = faceAt(r, c, w.thickness / 2 + 0.12);
      if (!e) continue;
      const s = dot(sub(c, e.a), e.dir), room = Math.min(s, e.len - s) - o.width / 2;
      if (!best || room > best.room + 0.02) best = { r, room };
    }
    return best?.r ?? null;
  }
  return floor.rooms.find((r) => r.id === o.roomId) ?? floor.rooms.find((r) => pointInPoly(o, r.poly)) ?? null;
}

/** Half the size of a piece of furniture along the x and y axis of the drawing (right-angled turns). */
function halfSize(x) {
  const w = x.w ?? FIXTURE_TYPES[x.type]?.w ?? 1, d = x.d ?? FIXTURE_TYPES[x.type]?.d ?? 0.6;
  return Math.round(((x.rot ?? 90) - 90) / 90) % 2 ? { x: d / 2, y: w / 2 } : { x: w / 2, y: d / 2 };
}

/** The room faces straight ahead of p in both ways along dir: the free length there, as an axis. */
function between(room, p, dir) {
  let lo = -Infinity, hi = Infinity;
  for (const e of faces(room)) {
    const k = dot(e.normal, dir);
    if (Math.abs(k) < 0.98) continue; // only walls square to this direction
    const along = dot(sub(p, e.a), e.dir);
    if (along < -1e-6 || along > e.len + 1e-6) continue;
    const s = dot(sub(e.a, p), dir);
    if (k > 0 && s <= 1e-6) lo = Math.max(lo, s);
    if (k < 0 && s >= -1e-6) hi = Math.min(hi, s);
  }
  return Number.isFinite(lo) && Number.isFinite(hi) ? { from: add(p, mul(dir, lo)), to: add(p, mul(dir, hi)) } : null;
}

const axis = (from, to, c, half, ends, face = null) => {
  const len = dist(from, to), dir = mul(sub(to, from), 1 / (len || 1)), s = dot(sub(c, from), dir);
  return { from, to, dir, len, half, s, a: r3(s - half), b: r3(len - s - half), ends, wall: face ? sideName(face.normal) : null, normal: face?.normal ?? null };
};
/** Name the ends by the drawing: left/right, or top/bottom for an upright line. */
const endNames = (from, to) => {
  const d = sub(to, from);
  if (Math.abs(d.x) >= Math.abs(d.y)) return d.x > 0 ? ['left', 'right'] : ['right', 'left'];
  return d.y > 0 ? ['top', 'bottom'] : ['bottom', 'top'];
};

/**
 * The position as one or two axes. On a wall: one, from corner to corner. Free in a room (ceiling light,
 * furniture): two, from wall to wall. a and b are the free distances from the object (half: half its size on the
 * axis; 0 for a box, measured to its centre) to both ends, near the end that is closest ('a' or 'b').
 */
export function positionOf(floor, kind, o) {
  let out = [];
  if (kind === 'openings') {
    const c = openingCentre(floor, o), w = floor.walls.find((x) => x.id === o.wallId);
    if (!w) return out;
    const room = roomOf(floor, kind, o), e = room && faceAt(room, c, w.thickness / 2 + 0.12);
    // the corners of the room, on the centre line of the wall
    const on = (q) => add(w.a, mul(wallInfo(w).dir, dot(sub(q, w.a), wallInfo(w).dir)));
    const [from, to] = e ? [on(e.a), on(e.b)] : [w.a, w.b];
    out = [axis(from, to, c, o.width / 2, endNames(from, to), e)];
  } else if (kind === 'fixtures') {
    const room = roomOf(floor, kind, o), h = halfSize(o);
    if (!room) return out;
    for (const [dir, half] of [[{ x: 1, y: 0 }, h.x], [{ x: 0, y: 1 }, h.y]]) {
      const g = between(room, o, dir);
      if (g) out.push(axis(g.from, g.to, o, half, endNames(g.from, g.to)));
    }
  } else if (kind === 'points' || kind === 'panels') {
    const room = roomOf(floor, kind, o);
    const onWall = kind === 'panels' || POINT_TYPES[o.type]?.mount === 'wall';
    if (o.outdoor) {
      // on the outside of the house: along the wall behind it
      const w = floor.walls.map((x) => ({ x, d: closestOnSegment(o, x.a, x.b).d })).filter((x) => x.d < 0.8).sort((u, v) => u.d - v.d)[0]?.x;
      if (w) out = [axis(w.a, w.b, o, 0, endNames(w.a, w.b))];
    } else if (room && onWall) {
      const e = faceAt(room, o, 0.3, o.angle);
      if (e) out = [axis(e.a, e.b, o, 0, endNames(e.a, e.b), e)];
    }
    if (room && !o.outdoor && !out.length) {
      // a ceiling light, or a box that is not on a wall (a kitchen island)
      for (const dir of [{ x: 1, y: 0 }, { x: 0, y: 1 }]) {
        const g = between(room, o, dir);
        if (g) out.push(axis(g.from, g.to, o, 0, endNames(g.from, g.to)));
      }
    }
  }
  // near: the end you would measure from
  return out.map((x) => ({ ...x, near: x.a <= x.b ? 'a' : 'b' }));
}

/** Put the object at a free distance (m) from end 'a' or 'b' of an axis; stays between the corners. */
export function placeAt(floor, kind, o, i, end, value) {
  const x = positionOf(floor, kind, o)[i];
  if (!x || !Number.isFinite(value)) return false;
  const min = x.half || (kind === 'fixtures' ? 0 : BOX);
  if (x.len < 2 * min) return false;
  shift(floor, kind, o, x, clamp(end === 'a' ? value + x.half : x.len - value - x.half, min, x.len - min) - x.s);
  return true;
}

/** Move along an axis by d metres. */
function shift(floor, kind, o, x, d) {
  if (kind === 'openings') {
    const w = floor.walls.find((q) => q.id === o.wallId);
    o.t = r3(o.t + d * Math.sign(dot(x.dir, wallInfo(w).dir)));
    pin(o);
    return;
  }
  o.x = r3(o.x + x.dir.x * d); o.y = r3(o.y + x.dir.y * d);
  pin(o);
  if (o.edge == null) return;
  // the piece of wall it is on now (a long face can have several walls behind it)
  const room = floor.rooms.find((r) => r.id === o.roomId);
  const e = room && roomEdges(floor, room).find((q) => Math.abs(dot(q.dir, x.dir)) > 0.99 && closestOnSegment(o, q.a, q.b).d < 0.02);
  delete o.edge; delete o.s;
  if (e) Object.assign(o, { edge: e.i, s: r3(dot(sub(o, e.a), e.dir)), wallId: e.wall?.id ?? null });
}

/** After a drag: put the nearest corner at a whole number of centimetres. */
export function roundPosition(floor, kind, o) {
  positionOf(floor, kind, o).forEach((x, i) => { if (x[x.near] > 0) placeAt(floor, kind, o, i, x.near, Math.round(x[x.near] * 100) / 100); });
}

/** One keyboard step: d is a small vector on the drawing. Wall objects move along their wall only. */
export function nudge(floor, kind, o, d) {
  if (kind === 'walls') { const snap = snapFloor(floor); moveWall(floor, o, d); followWalls(floor, snap); return; }
  const axes = positionOf(floor, kind, o);
  if (!axes.length) { if (kind === 'points' || kind === 'fixtures') moveObject(floor, kind, o, { x: r3(o.x + d.x), y: r3(o.y + d.y) }, d); return; }
  axes.forEach((x, i) => {
    const k = dot(d, x.dir);
    if (Math.abs(k) > 1e-6) placeAt(floor, kind, o, i, 'a', x.a + k);
  });
}

/** Drag the end ('a' or 'b', as on the wall) of a door or window: the other end stays. */
export function resizeOpening(floor, o, end, p) {
  const w = floor.walls.find((x) => x.id === o.wallId);
  if (!w) return;
  const { dir, len } = wallInfo(w), s = dot(sub(p, w.a), dir);
  const lo = o.t - o.width / 2, hi = o.t + o.width / 2, step = (v) => Math.round(v * 20) / 20;
  const width = end === 'a' ? clamp(step(hi - s), 0.4, Math.min(5, hi)) : clamp(step(s - lo), 0.4, Math.min(5, len - lo));
  o.t = r3(end === 'a' ? hi - width / 2 : lo + width / 2);
  o.width = r3(width);
  pin(o);
}

/** The middle of the four sides of a piece of furniture, for the resize handles. */
export function sidesOf(x) {
  const h = halfSize(x);
  return { left: { x: x.x - h.x, y: x.y }, right: { x: x.x + h.x, y: x.y }, top: { x: x.x, y: x.y - h.y }, bottom: { x: x.x, y: x.y + h.y } };
}

/** Drag one side of a piece of furniture: the opposite side stays. */
export function resizeFixture(x, side, p) {
  const h = halfSize(x), k = side === 'left' || side === 'right' ? 'x' : 'y', sign = side === 'right' || side === 'bottom' ? 1 : -1;
  const fixed = x[k] - sign * h[k];
  const size = clamp(Math.round((p[k] - fixed) * sign * 20) / 20, 0.2, 10);
  const turned = Math.round(((x.rot ?? 90) - 90) / 90) % 2 !== 0;
  x[(k === 'x') !== turned ? 'w' : 'd'] = r3(size);
  x[k] = r3(fixed + sign * size / 2);
  delete x.edge; delete x.s;
  pin(x);
}

/** The name of an object as people say it: what it is, the room and which wall. t translates. */
export function nameOf(floor, kind, o, t = (s) => s) {
  const room = roomOf(floor, kind, o);
  const rn = room ? room.name || t(ROOM_TYPES[room.type] ?? 'Room') : '';
  if (kind === 'rooms') return { what: rn, where: '' };
  const what = kind === 'points' ? t(POINT_TYPES[o.type]?.label ?? o.type)
    : kind === 'panels' ? t(o.name ?? 'Panel')
      : kind === 'fixtures' ? t(FIXTURE_TYPES[o.type]?.label ?? o.type)
        : kind === 'openings' ? t(o.kind === 'door' ? 'Door' : 'Window') : t('Wall');
  if (kind === 'walls') {
    // the rooms on both sides
    const names = floor.rooms.filter((r) => roomEdges(floor, r).some((e) => e.wall?.id === o.id)).map((r) => r.name || t(ROOM_TYPES[r.type] ?? 'Room'));
    return { what, where: names.slice(0, 3).join(' / ') };
  }
  const side = positionOf(floor, kind, o).find((x) => x.wall)?.wall;
  return { what, where: [o.outdoor ? t('outside') : '', rn, side ? t(side) : ''].filter(Boolean).join(', ') };
}

/** The objects of a floor in the order of the list: per room, clockwise along its walls. */
export function objectsByRoom(floor, kinds) {
  const groups = [...floor.rooms.map((room) => ({ room, items: [] })), { room: null, items: [] }];
  for (const kind of kinds) for (const obj of floor[kind]) {
    const room = roomOf(floor, kind, obj);
    groups.find((g) => g.room === room).items.push({ kind, obj });
  }
  for (const { room, items } of groups) {
    if (!room) continue;
    const c = { x: room.poly.reduce((s, q) => s + q.x, 0) / room.poly.length, y: room.poly.reduce((s, q) => s + q.y, 0) / room.poly.length };
    const turn = (i) => { const q = i.kind === 'openings' ? openingCentre(floor, i.obj) : i.obj; return Math.atan2(q.y - c.y, q.x - c.x); };
    items.sort((u, v) => kinds.indexOf(u.kind) - kinds.indexOf(v.kind) || turn(u) - turn(v));
  }
  return groups.filter((g) => g.room || g.items.length);
}

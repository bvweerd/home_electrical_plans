// Room geometry for placement: the edges of a room (wall faces) with the wall behind them, the openings on
// them and which side is outside; positions on an edge; free spans.
import { edges, sub, add, mul, dot, dist, pointInPoly, freeIntervals, angleOf, closestOnSegment, norm } from '../core/geom.js';

/** Wall direction and length. */
export function wallInfo(w) {
  const d = sub(w.b, w.a);
  const L = Math.hypot(d.x, d.y) || 1;
  return { dir: { x: d.x / L, y: d.y / L }, len: L };
}

/** Centre of an opening in world coordinates. */
export function openingCentre(floor, o) {
  const w = floor.walls.find((x) => x.id === o.wallId);
  if (!w) return null;
  const { dir } = wallInfo(w);
  return add(w.a, mul(dir, o.t));
}

/**
 * Split polygon edges where the wall behind them changes (T-junctions: one room face against two rooms),
 * so every edge has one wall and one neighbour. Indices are renumbered; edges stay in order.
 */
function splitEdges(floor, E) {
  const out = [];
  for (const e of E) {
    const cuts = [0, e.len];
    for (const w of floor.walls) {
      const wi = wallInfo(w);
      if (Math.abs(dot(wi.dir, e.dir)) < 0.98) {
        // a wall meeting the face end-on (T-junction): cut where its centre line hits the face
        for (const q of [w.a, w.b]) {
          const perpD = Math.abs(dot(sub(q, e.a), e.normal));
          if (perpD > w.thickness / 2 + 0.35) continue;
          const sq = dot(sub(q, e.a), e.dir);
          if (sq > 0.05 && sq < e.len - 0.05) cuts.push(sq);
        }
        continue;
      }
      const perpD = Math.abs(dot(sub(w.a, e.a), e.normal));
      if (perpD > w.thickness / 2 + 0.12) continue;
      for (const q of [w.a, w.b]) {
        const sq = dot(sub(q, e.a), e.dir);
        if (sq > 0.05 && sq < e.len - 0.05) cuts.push(sq);
      }
    }
    cuts.sort((a, b) => a - b);
    const keep = cuts.filter((c, k) => k === 0 || c - cuts[k - 1] > 0.15 || k === cuts.length - 1);
    if (keep.length > 2 && keep[keep.length - 1] - keep[keep.length - 2] < 0.15) keep.splice(keep.length - 2, 1);
    for (let k = 0; k + 1 < keep.length; k++) {
      const a = add(e.a, mul(e.dir, keep[k])), b = add(e.a, mul(e.dir, keep[k + 1]));
      out.push({ a: k === 0 ? e.a : a, b: k + 2 === keep.length ? e.b : b, i: out.length, len: keep[k + 1] - keep[k], dir: e.dir, normal: e.normal });
    }
  }
  return out;
}

/** Edges of the room polygon with wall, openings (as intervals along the edge) and exterior flag. */
export function roomEdges(floor, room) {
  const E = splitEdges(floor, edges(room.poly));
  const otherRooms = floor.rooms.filter((r) => r !== room);
  return E.map((e) => {
    const mid = { x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 };
    let wall = null, best = Infinity;
    for (const w of floor.walls) {
      const wi = wallInfo(w);
      if (Math.abs(dot(wi.dir, e.dir)) < 0.98) continue;
      const c = closestOnSegment(mid, w.a, w.b);
      const off = Math.abs(c.d - w.thickness / 2);
      if (c.d <= w.thickness / 2 + 0.12 && off < best) {
        // must overlap along the wall
        const s0 = dot(sub(e.a, w.a), wi.dir), s1 = dot(sub(e.b, w.a), wi.dir);
        if (Math.max(s0, s1) < 0 || Math.min(s0, s1) > wi.len) continue;
        best = off; wall = w;
      }
    }
    const openings = [];
    if (wall) {
      for (const o of floor.openings.filter((x) => x.wallId === wall.id)) {
        const c = openingCentre(floor, o);
        const s = dot(sub(c, e.a), e.dir);
        if (s + o.width / 2 < -0.05 || s - o.width / 2 > e.len + 0.05) continue;
        // the opening must be close to this face (not on the far part of a long wall)
        const perpD = Math.abs(dot(sub(c, e.a), e.normal));
        if (perpD > wall.thickness + 0.15) continue;
        openings.push({ o, s, s0: s - o.width / 2, s1: s + o.width / 2 });
      }
    }
    const t = (wall?.thickness ?? 0.15) + 0.2;
    const probe = add(mid, mul(e.normal, -t));
    const outside = !otherRooms.some((r) => pointInPoly(probe, r.poly)) && !pointInPoly(probe, room.poly);
    const neighbour = outside ? null : otherRooms.find((r) => pointInPoly(probe, r.poly)) ?? null;
    return { ...e, wall, openings, exterior: outside, neighbour };
  });
}

export const posOn = (e, s) => add(e.a, mul(e.dir, s));
export const facing = (e) => Math.round(angleOf(e.normal));

/** Hinge side of a door on an edge: the side nearest a corner (doors are usually hung near the corner). */
export function hingeSide(e, op) {
  return op.s0 <= e.len - op.s1 ? 'start' : 'end';
}

/**
 * Free intervals on an edge for wall points: not in openings (± from_frame), not within from_corner of the
 * ends, not behind an opening door leaf (when the door swings into this room), not in `extra` blocked spans.
 */
export function freeSpans(e, room, rules, extra = []) {
  const cl = rules.placement.clearances;
  const blocked = [[-1, cl.from_inside_corner], [e.len - cl.from_inside_corner, e.len + 1], ...extra];
  for (const op of e.openings) {
    blocked.push([op.s0 - cl.from_frame, op.s1 + cl.from_frame]);
    if (op.o.kind === 'door' && swingsInto(room, e, op)) {
      const w = op.o.width;
      if (hingeSide(e, op) === 'start') blocked.push([op.s0 - w, op.s0]);
      else blocked.push([op.s1, op.s1 + w]);
    }
  }
  return freeIntervals(e.len, blocked).filter(([a, b]) => b - a > 0.05);
}

const CIRCULATION = new Set(['hall', 'entrance', 'stairs', 'outdoor']);
/** Doors swing into rooms, not into halls; exterior doors swing in. */
export function swingsInto(room, e, op) {
  if (op.o.exterior || e.exterior) return true;
  if (CIRCULATION.has(room.type)) return false;
  return true;
}

/** Point on the nearest room edge to p, with the edge and parameter. */
export function nearestEdge(edgesList, p) {
  let best = null;
  for (const e of edgesList) {
    const c = closestOnSegment(p, e.a, e.b);
    if (!best || c.d < best.d) best = { e, s: c.t * e.len, d: c.d, point: c.point };
  }
  return best;
}

/** Distance between two positions along walls is approximated by the straight distance. */
export const spacing = (p, q) => dist(p, q);

export function unit(v) { return norm(v); }

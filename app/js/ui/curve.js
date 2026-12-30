// A curved wall is a chain of short straight walls with one `arc` id, so that everything that works with walls (wiring,
// openings, elevations, exports) works with it too. This makes one from a straight wall, bends it further or makes it straight.
// Everything is counted along the chord x (from end to end): walls that meet it at right angles then stay as they are.
import { uid } from '../core/model.js';
import { closestOnSegment, dist, pointInPoly } from '../core/geom.js';
import { pin } from './edit.js';

const r3 = (v) => Math.round(v * 1000) / 1000;
const STEP = 12;                       // degrees per piece
const JOIN = 0.05;
export const MAX_BOW = 0.5;            // of the length: a half circle

/** The pieces of the wall, in order from its start; one for a straight wall or a chain that is no longer closed. */
export function piecesOf(floor, w) {
  if (!w.arc) return [w];
  const list = floor.walls.filter((x) => x.arc === w.arc).sort((a, b) => a.seq - b.seq);
  return list.every((x, i) => !i || dist(list[i - 1].b, x.a) < 0.01) ? list : [w];
}

/** Bow in the middle (m) of a curved wall, 0 for a straight one; positive: to the right of a → b on the screen. */
export const bowOf = (floor, w) => (piecesOf(floor, w).length > 1 ? w.bow ?? 0 : 0);

function arcPoints(L, s, n) {
  if (!s) return [{ x: 0, y: 0 }, { x: L, y: 0 }];
  const R = (L * L / 4 + s * s) / (2 * Math.abs(s)), half = 2 * Math.atan((2 * Math.abs(s)) / L), cy = Math.abs(s) - R;
  return Array.from({ length: n + 1 }, (_, i) => { const f = -half + (2 * half * i) / n; return { x: L / 2 + R * Math.sin(f), y: Math.sign(s) * (cy + R * Math.cos(f)) }; });
}

/** The line `off` metres beside a polyline, with mitred corners. */
function beside(line, off) {
  const n = line.slice(1).map((q, i) => { const p = line[i], l = dist(p, q) || 1; return { x: -(q.y - p.y) / l, y: (q.x - p.x) / l }; });
  return line.map((q, i) => {
    const a = n[Math.max(0, i - 1)], b = n[Math.min(n.length - 1, i)], k = off / (1 + a.x * b.x + a.y * b.y);
    return { x: q.x + (a.x + b.x) * k, y: q.y + (a.y + b.y) * k };
  });
}

/** The point of a polyline at x, and the piece it is on. */
function at(line, x) {
  let i = 0;
  while (i < line.length - 2 && line[i + 1].x < x) i++;
  const a = line[i], b = line[i + 1], k = Math.max(0, Math.min(1, (x - a.x) / ((b.x - a.x) || 1)));
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, i };
}

const turnOf = (line, i) => Math.atan2(line[i + 1].y - line[i].y, line[i + 1].x - line[i].x);

/**
 * Give the wall a bow of s metres in the middle (0: straight). Openings, rooms, points and walls that end against it follow.
 * Returns the ids of its pieces, or null (nothing changed) when a door or window does not fit in a piece.
 */
export function bendWall(floor, w, bow) {
  const old = piecesOf(floor, w), A = old[0].a, B = old.at(-1).b, L = dist(A, B);
  if (!(L > 0.2) || !Number.isFinite(bow)) return null;
  const s = Math.sign(bow) * Math.min(Math.abs(bow), L * MAX_BOW), dir = { x: (B.x - A.x) / L, y: (B.y - A.y) / L };
  const inn = (p) => ({ x: (p.x - A.x) * dir.x + (p.y - A.y) * dir.y, y: -(p.x - A.x) * dir.y + (p.y - A.y) * dir.x });
  const out = (q) => ({ x: r3(A.x + q.x * dir.x - q.y * dir.y), y: r3(A.y + q.x * dir.y + q.y * dir.x) });
  const from = [inn(A), ...old.map((x) => inn(x.b))], thick = w.thickness;
  const openings = floor.openings.filter((o) => old.some((x) => x.id === o.wallId)).map((o) => { const i = old.findIndex((x) => x.id === o.wallId), a = from[i], b = from[i + 1], l = dist(a, b); return { o, x: a.x + ((b.x - a.x) * o.t) / l }; });
  // every opening needs a straight piece
  const half = s ? 2 * Math.atan((2 * Math.abs(s)) / L) : 0, len = s ? (half * (L * L / 4 + s * s)) / Math.abs(s) : L, widest = Math.max(0, ...openings.map(({ o }) => o.width));
  const n = s ? Math.max(2, Math.min(Math.ceil((2 * half * 180) / Math.PI / STEP), widest ? Math.floor(len / (widest + 0.1)) : 60)) : 1;
  const to = arcPoints(L, s, n);
  const placed = openings.map(({ o, x }) => { const q = at(to, x), a = to[q.i], l = dist(a, to[q.i + 1]); return { o, i: q.i, l, t: Math.max(o.width / 2, Math.min(l - o.width / 2, dist(a, q))) }; });
  if (placed.some((p) => p.o.width > p.l + 1e-6 || placed.some((q) => q !== p && q.i === p.i && Math.abs(q.t - p.t) < (q.o.width + p.o.width) / 2 - 1e-3))) return null;

  /** Where a place near the old wall is along it, and how far beside it; null when it is not at this wall. */
  const near = (p, far) => {
    let best = null;
    for (const [i, a] of from.slice(0, -1).entries()) {
      const b = from[i + 1], q = inn(p), c = closestOnSegment(q, a, b);
      if (!best || c.d < best.d) { const l = dist(a, b) || 1; best = { d: c.d, i, x: q.x, off: (-(q.x - a.x) * (b.y - a.y) + (q.y - a.y) * (b.x - a.x)) / l }; }
    }
    return best.d <= far && best.x > -far && best.x < L + far ? best : null;
  };
  const inside = (x) => x > thick && x < L - thick;                    // corners at the ends stay where they are

  for (const r of floor.rooms) {
    const on = r.poly.map((q) => near(q, thick / 2 + 0.1));
    if (!on.some(Boolean)) continue;
    const N = on.length, side = (i) => Math.sign(on[i]?.off ?? 0), start = on.findIndex((x, i) => !(x && on[(i + N - 1) % N] && side(i) === side((i + N - 1) % N)));
    if (start < 0) continue;
    const poly = [];
    for (let k = 0; k < N;) {
      const i = (start + k) % N;
      if (!on[i]) { poly.push(r.poly[i]); k++; continue; }
      let m = 1;
      while (k + m < N && on[(i + m) % N] && side((i + m) % N) === side(i)) m++;
      // how far the room is from the wall: at a corner away from the ends, where the pieces lean
      const run = Array.from({ length: m }, (_, j) => on[(i + j) % N]), last = (i + m - 1) % N, line = beside(to, (run.find((x) => inside(x.x)) ?? run[m >> 1]).off), end = (j) => (inside(on[j].x) ? out(at(line, on[j].x)) : r.poly[j]);
      poly.push(end(i));
      if (m > 1) {
        const up = on[last].x > on[i].x, lo = Math.min(on[i].x, on[last].x) + 0.02, hi = Math.max(on[i].x, on[last].x) - 0.02;
        const mid = line.slice(1, -1).filter((q) => q.x > lo && q.x < hi);
        poly.push(...(up ? mid : mid.reverse()).map(out), end(last));
      }
      k += m;
    }
    r.poly = poly;
  }
  for (const p of [...floor.points, ...floor.panels]) {
    if (p.h == null && p.wallId == null) continue;                    // on the ceiling
    if (!(p.wallId ? old.some((x) => x.id === p.wallId) : near(p, thick / 2 + 0.1))) continue;
    const q = near(p, 1);
    if (!q) continue;
    const line = beside(to, q.off), z = at(line, q.x), turn = ((turnOf(to, z.i) - turnOf(from, q.i)) * 180) / Math.PI;
    Object.assign(p, out(z));
    if (p.angle != null) { const g = ((p.angle + turn) % 360 + 360) % 360, whole = Math.round(g); p.angle = Math.abs(g - whole) < 0.2 ? whole % 360 : Math.round(g * 10) / 10; }
    p.newPiece = z.i;
    delete p.edge; delete p.s;
  }
  // walls that end against it slide along their own line
  for (const o of floor.walls) {
    if (old.includes(o)) continue;
    for (const key of ['a', 'b']) {
      const q = near(o[key], (thick + o.thickness) / 2 + JOIN);
      if (!q || !inside(q.x)) continue;
      const e = inn(o[key]), other = inn(o[key === 'a' ? 'b' : 'a']), u = { x: e.x - other.x, y: e.y - other.y };
      let best = null;
      for (let i = 0; i < to.length - 1; i++) {
        const a = to[i], v = { x: to[i + 1].x - a.x, y: to[i + 1].y - a.y }, den = u.x * v.y - u.y * v.x;
        if (Math.abs(den) < 1e-9) continue;
        const g = ((a.x - other.x) * v.y - (a.y - other.y) * v.x) / den, h = ((a.x - other.x) * u.y - (a.y - other.y) * u.x) / den;
        if (h < -1e-6 || h > 1 + 1e-6 || g <= 0) continue;
        const c = { x: other.x + u.x * g, y: other.y + u.y * g };
        if (!best || dist(c, e) < dist(best, e)) best = c;
      }
      if (!best) continue;
      const wasA = { ...o.a };
      o[key] = out(best);
      if (key === 'a') { const l = dist(o.a, o.b) || 1, d = ((wasA.x - o.a.x) * (o.b.x - o.a.x) + (wasA.y - o.a.y) * (o.b.y - o.a.y)) / l; for (const x of floor.openings) if (x.wallId === o.id) x.t = r3(x.t + d); }
      pin(o);
    }
  }
  // the pieces themselves; the wall that was chosen keeps its id at the start
  const { arc, seq, bow: _, ...base } = old[0], id = arc ?? uid('a');
  const made = to.slice(1).map((q, i) => pin({ ...base, id: i ? uid('w') : old[0].id, a: i ? out(to[i]) : { ...A }, b: i === n - 1 ? { ...B } : out(q), ...(s ? { arc: id, seq: i, bow: r3(s) } : {}) }));
  const first = floor.walls.indexOf(old[0]);
  floor.walls = floor.walls.filter((x) => !old.includes(x));
  floor.walls.splice(first, 0, ...made);
  for (const p of placed) { p.o.wallId = made[p.i].id; p.o.t = r3(p.t); pin(p.o); }
  for (const p of [...floor.points, ...floor.panels]) if (p.newPiece != null) { if (p.wallId) p.wallId = made[p.newPiece].id; delete p.newPiece; }
  for (const p of floor.points) if (p.h == null && !floor.rooms.some((r) => r.id === p.roomId && pointInPoly(p, r.poly))) { const r = floor.rooms.find((x) => pointInPoly(p, x.poly)); if (r) p.roomId = r.id; }
  return made.map((x) => x.id);
}

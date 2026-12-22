// Geometry helpers. World units are metres, x to the right, y down (like the image).
// Pure functions, no imports.

export const pt = (x, y) => ({ x, y });
export const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
export const mul = (a, s) => ({ x: a.x * s, y: a.y * s });
export const dot = (a, b) => a.x * b.x + a.y * b.y;
export const len = (a) => Math.hypot(a.x, a.y);
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const manhattan = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
export const norm = (a) => { const l = len(a) || 1; return { x: a.x / l, y: a.y / l }; };
export const perp = (a) => ({ x: -a.y, y: a.x });
export const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
export const round = (v, step = 0.01) => Math.round(v / step) * step;

/** Signed area (positive = clockwise in y-down screen coordinates). */
export function signedArea(poly) {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}
export const area = (poly) => Math.abs(signedArea(poly));

export function centroid(poly) {
  let cx = 0, cy = 0, a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    const f = p.x * q.y - q.x * p.y;
    cx += (p.x + q.x) * f; cy += (p.y + q.y) * f; a += f;
  }
  if (Math.abs(a) < 1e-9) {
    const n = poly.length || 1;
    return { x: poly.reduce((s, p) => s + p.x, 0) / n, y: poly.reduce((s, p) => s + p.y, 0) / n };
  }
  return { x: cx / (3 * a), y: cy / (3 * a) };
}

export function perimeter(poly) {
  let s = 0;
  for (let i = 0; i < poly.length; i++) s += dist(poly[i], poly[(i + 1) % poly.length]);
  return s;
}

export function bbox(points) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of points) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

export function pointInPoly(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Closest point on segment ab to p, with parameter t (0..1) and distance. */
export function closestOnSegment(p, a, b) {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  const t = l2 ? Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2)) : 0;
  const q = add(a, mul(ab, t));
  return { point: q, t, d: dist(p, q) };
}

/** Distance from a point to the outline of a polygon. */
export const outlineDistance = (p, poly) => Math.min(...poly.map((q, i) => closestOnSegment(p, q, poly[(i + 1) % poly.length]).d));

/** Do two rooms share a wall (outlines at most a wall thickness apart)? */
export const adjacent = (a, b, gap = 0.6) => a.some((p) => outlineDistance(p, b) < gap) || b.some((p) => outlineDistance(p, a) < gap);

/** Edges of a polygon as {a, b, i, len, dir, normal (pointing into the polygon)}. */
export function edges(poly) {
  const cw = signedArea(poly) > 0;
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const d = norm(sub(b, a));
    // y-down: for a clockwise polygon the inside is to the right of the direction of travel
    const n = cw ? { x: -d.y, y: d.x } : { x: d.y, y: -d.x };
    out.push({ a, b, i, len: dist(a, b), dir: d, normal: n });
  }
  return out;
}

/** Remove collinear and duplicate vertices of an orthogonal-ish polygon. */
export function simplify(poly, eps = 1e-6) {
  let pts = poly.filter((p, i) => dist(p, poly[(i + 1) % poly.length]) > eps);
  let changed = true;
  while (changed && pts.length > 3) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i - 1 + pts.length) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
      const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
      if (Math.abs(cross) < eps * Math.max(1, dist(a, c))) { pts.splice(i, 1); changed = true; break; }
    }
  }
  return pts;
}

/** Subtract intervals from [0, L]; returns the free intervals [[s, e], …]. */
export function freeIntervals(L, blocked) {
  const bl = blocked.map(([s, e]) => [Math.max(0, Math.min(s, e)), Math.min(L, Math.max(s, e))])
    .filter(([s, e]) => e > s).sort((p, q) => p[0] - q[0]);
  const out = [];
  let cur = 0;
  for (const [s, e] of bl) {
    if (s > cur) out.push([cur, s]);
    cur = Math.max(cur, e);
  }
  if (cur < L) out.push([cur, L]);
  return out;
}

/** Angle in degrees of a direction vector. */
export const angleOf = (d) => (Math.atan2(d.y, d.x) * 180) / Math.PI;

/** Seeded random generator (mulberry32) for repeatable tests. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

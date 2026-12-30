// Conduits that run between the same two places are drawn as one line with a stroke through it and their number, as on an
// installation drawing. A group shown alone keeps all its lines, and so does a line that somebody drew.

/** Ends closer than this (m) are the same place on a drawing of 1:50: boxes side by side. */
const NEAR = 0.35;
const FONT = 0.13;
const near = (p, q) => Math.hypot(p.x - q.x, p.y - q.y) < NEAR;

/**
 * The bundles on one floor. items: { sg, key (the circuit), wall (in the wall, else via the ceiling) }.
 * Returns a Map from each segment in a bundle to { list, keys }.
 */
export function bundlesOf(items) {
  const groups = [];
  for (const x of items) {
    const { a, b } = x.sg;
    const g = groups.find(([y]) => y.wall === x.wall && ((near(y.sg.a, a) && near(y.sg.b, b)) || (near(y.sg.a, b) && near(y.sg.b, a))));
    if (g) g.push(x); else groups.push([x]);
  }
  const out = new Map();
  for (const list of groups) {
    if (list.length < 2) continue;
    const bundle = { list, keys: [...new Set(list.map((x) => x.key))] };
    for (const x of list) out.set(x.sg, bundle);
  }
  return out;
}

const covers = (taken, b) => taken.some((o) => Math.min(o.x1, b.x1) > Math.max(o.x0, b.x0) && Math.min(o.y1, b.y1) > Math.max(o.y0, b.y0));

/**
 * The stroke and the number at a line: { from, to, at }. pts: the line. The number keeps clear of what is in `taken`
 * (symbols, walls, texts) where it can, and is added to it.
 */
export function bundleMark(pts, taken) {
  let best = null;
  for (const t of [0.5, 0.4, 0.6, 0.3, 0.7]) for (const side of [1, -1]) {
    const i = Math.max(1, Math.min(pts.length - 1, Math.round(t * (pts.length - 1)))), a = pts[i - 1], b = pts[i], L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const d = { x: (b.x - a.x) / L, y: (b.y - a.y) / L }, c = pts.length > 2 ? b : { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, n = { x: -d.y * side, y: d.x * side };
    const s = { x: (d.x + n.x) * 0.07, y: (d.y + n.y) * 0.07 }, at = { x: c.x + s.x + n.x * 0.08, y: c.y + s.y + n.y * 0.08 };
    const box = { x0: at.x - 0.05, x1: at.x + 0.05, y0: at.y - FONT / 2, y1: at.y + FONT / 2 }, m = { from: { x: c.x - s.x, y: c.y - s.y }, to: { x: c.x + s.x, y: c.y + s.y }, at, box };
    if (!covers(taken, box)) { taken.push(box); return m; }
    best ??= m;
  }
  taken.push(best.box);
  return best;
}
export const BUNDLE_FONT = FONT;

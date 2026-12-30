// Home runs: in the drawing of all groups the way to the consumer unit is a short arrow with the number of the group, as all
// those lines come together at one place. A group on its own is drawn in full, and so is a run that somebody drew.
import { textWidth, symbolBoxes, wallBoxes } from './labels.js';

/** A run shorter than this on the plan (m) stays a line: an arrow would not be shorter. */
const WHOLE = 1.3;
export const HOME_FONT = 0.15;

const hyp = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
const lengthOf = (pts) => pts.slice(1).reduce((s, q, i) => s + hyp(pts[i], q), 0);
const shared = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
const grown = (b, d) => ({ x0: b.x0 - d, x1: b.x1 + d, y0: b.y0 - d, y1: b.y1 + d });

/** The first `len` metres of a line. */
function start(pts, len) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], d = hyp(a, b);
    if (d >= len) { out.push({ x: a.x + ((b.x - a.x) * len) / d, y: a.y + ((b.y - a.y) * len) / d }); return out; }
    out.push(b); len -= d;
  }
  return out;
}

/** The arc from a to b with its middle `bend` metres beside the straight line, as points. */
export function arc(a, b, bend) {
  const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1, m = { x: (a.x + b.x) / 2 - (dy / L) * bend, y: (a.y + b.y) / 2 + (dx / L) * bend };
  return Array.from({ length: 25 }, (_, i) => { const t = i / 24, u = 1 - t; return { x: u * u * a.x + 2 * u * t * m.x + t * t * b.x, y: u * u * a.y + 2 * u * t * m.y + t * t * b.y }; });
}

/** What an arrow and its number should keep clear of: symbols, walls and the texts that have their place. */
export function obstacles(floor, symbols, texts) {
  return [...symbols.flatMap(({ p, key }) => symbolBoxes(p, key)), ...floor.walls.flatMap(wallBoxes), ...[...(texts?.points.values() ?? []), ...(texts?.rooms.values() ?? [])].filter(Boolean).map((x) => x.box)];
}

/**
 * The arrow of a home run. ways: the lines it may follow, each from the point to the consumer unit, the best one first.
 * Returns { path, tip, dir, at } (at: the middle of the number), or null when the run is short enough to draw. Its place
 * is added to `taken`.
 */
export function homeArrow(ways, label, taken) {
  if (lengthOf(ways[0]) < WHOLE) return null;
  const w = textWidth(label, HOME_FONT) + 0.04, h = HOME_FONT + 0.04;
  let best = null, cost = Infinity;
  ways.forEach((way, n) => {
    for (let len = 0.5; len <= Math.min(1.6, lengthOf(way) - 0.4); len += 0.1) {
      const path = start(way, len), tip = path.at(-1), before = path.at(-2), d = hyp(before, tip) || 1, dir = { x: (tip.x - before.x) / d, y: (tip.y - before.y) / d };
      const off = 0.07 + Math.abs(dir.x) * (w / 2) + Math.abs(dir.y) * (h / 2), at = { x: tip.x + dir.x * off, y: tip.y + dir.y * off };
      const box = { x0: at.x - w / 2, x1: at.x + w / 2, y0: at.y - h / 2, y1: at.y + h / 2 }, head = grown({ x0: tip.x, x1: tip.x, y0: tip.y, y1: tip.y }, 0.06);
      const c = (len - 0.5) * 2 + n * 0.4 + taken.reduce((s, b) => s + (shared(b, box) > 0 ? 3 + (30 * shared(b, box)) / (w * h) : 0) + (shared(b, head) > 0 ? 3 : 0), 0);
      if (c < cost - 1e-9) { cost = c; best = { path, tip, dir, at, box, head }; }
    }
  });
  taken.push(best.box, best.head);
  return best;
}

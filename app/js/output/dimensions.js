// Dimension lines of a plan, in mm: on each side of the house a chain along the façade (corners and openings) and the overall
// size. Outer faces of the exterior walls as they stand in the plan; walls at an angle count in the overall size only.
import { pointInPoly } from '../core/geom.js';

const f3 = (v) => (Math.round(v * 1000) / 1000).toString();
/** The sides: the axis along the façade, the axis across it, and the way out. */
export const SIDES = { top: { u: 'x', v: 'y', out: -1 }, bottom: { u: 'x', v: 'y', out: 1 }, left: { u: 'y', v: 'x', out: -1 }, right: { u: 'y', v: 'x', out: 1 } };

/** The box round the outer faces of the exterior walls, or null. */
export function outerBox(floor) {
  const W = floor.walls.filter((w) => w.exterior);
  if (!W.length) return null;
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const w of W) {
    const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1, h = w.thickness / 2, ex = (h * Math.abs(w.b.y - w.a.y)) / L, ey = (h * Math.abs(w.b.x - w.a.x)) / L;
    b.x0 = Math.min(b.x0, w.a.x - ex, w.b.x - ex); b.x1 = Math.max(b.x1, w.a.x + ex, w.b.x + ex);
    b.y0 = Math.min(b.y0, w.a.y - ey, w.b.y - ey); b.y1 = Math.max(b.y1, w.a.y + ey, w.b.y + ey);
  }
  return b;
}

/** Places (metres along the façade) where the chain of one side has a mark, in order. */
export function chainStops(floor, side) {
  const { u, v, out } = SIDES[side], box = outerBox(floor);
  if (!box) return [];
  const inside = (p) => floor.rooms.some((r) => pointInPoly(p, r.poly));
  const along = (w, a) => Math.abs(w.a[a === 'x' ? 'y' : 'x'] - w.b[a === 'x' ? 'y' : 'x']) < 0.02;
  const ext = floor.walls.filter((w) => w.exterior);
  const stops = [box[`${u}0`], box[`${u}1`]];
  for (const w of ext.filter((x) => along(x, u))) {
    // does this side of the wall look out? Judged at a few places: a wall can pass more than one room
    const at = (k, way) => ({ [u]: w.a[u] + (w.b[u] - w.a[u]) * k, [v]: w.a[v] + way * (w.thickness / 2 + 0.25) });
    if (![0.2, 0.5, 0.8].some((k) => !inside(at(k, out)) && inside(at(k, -out)))) continue;
    // its ends: the outer face of the exterior wall it meets there (none: the façade goes on in the next wall)
    for (const end of [w.a, w.b]) {
      const c = ext.find((x) => x !== w && along(x, v) && Math.abs(x.a[u] - end[u]) < w.thickness + 0.05 && end[v] > Math.min(x.a[v], x.b[v]) - 0.3 && end[v] < Math.max(x.a[v], x.b[v]) + 0.3);
      if (!c) continue;
      const mid = (c.a[v] + c.b[v]) / 2, h = c.thickness / 2;
      stops.push(c.a[u] + (inside({ [u]: c.a[u] + h + 0.25, [v]: mid }) ? -h : h));
    }
    const way = Math.sign(w.b[u] - w.a[u]) || 1;
    for (const o of floor.openings.filter((x) => x.wallId === w.id)) stops.push(w.a[u] + way * (o.t - o.width / 2), w.a[u] + way * (o.t + o.width / 2));
  }
  stops.sort((a, b) => a - b);
  return stops.filter((s, i) => i === 0 || s - stops[i - 1] > 0.02);
}

/**
 * The dimension lines as SVG in plan metres. k: mm on paper per metre; off: per side the distance (m) from the façade to the
 * first line. The labels of a chain add up to the overall size.
 */
export function dimensionsSvg(floor, k, off) {
  const box = outerBox(floor);
  if (!box) return '';
  const mm = 1 / k, size = 2.1 * mm;
  let s = `<g class="dims" stroke="#333" stroke-width="${f3(0.18 * mm)}">`;
  for (const [side, { u, v, out }] of Object.entries(SIDES)) {
    const edge = box[`${v}${out < 0 ? 0 : 1}`], all = chainStops(floor, side), ends = [all[0], all.at(-1)];
    const P = (a, b) => (u === 'x' ? `${f3(a)} ${f3(b)}` : `${f3(b)} ${f3(a)}`);
    (all.length > 2 ? [all, ends] : [ends]).forEach((stops, i) => {
      const at = edge + out * (off[side] + i * 6 * mm);
      s += `<path d="M ${P(stops[0], at)} L ${P(stops.at(-1), at)}"/>`;
      let low = false;
      stops.forEach((q, j) => {
        s += `<path d="M ${P(q, at - 1.2 * mm)} L ${P(q, at + 1.2 * mm)}"/><path d="M ${P(q - 0.8 * mm, at + (u === 'x' ? 0.8 : -0.8) * mm)} L ${P(q + 0.8 * mm, at - (u === 'x' ? 0.8 : -0.8) * mm)}" stroke-width="${f3(0.35 * mm)}"/>`;
        if (!j) return;
        const from = Math.round((stops[j - 1] - stops[0]) * 1000), label = String(Math.round((q - stops[0]) * 1000) - from);
        // a short piece: every other number goes to the other side of the line
        low = label.length * size * 0.58 > q - stops[j - 1] ? !low : false;
        const m = (stops[j - 1] + q) / 2, y = at + (low ? 2.6 : -0.8) * mm;
        s += `<text ${u === 'x' ? `x="${f3(m)}" y="${f3(y)}"` : `transform="translate(${f3(y)} ${f3(m)}) rotate(-90)"`} font-size="${f3(size)}" text-anchor="middle" stroke="none" fill="#222">${label}</text>`;
      });
    });
  }
  return `${s}</g>`;
}

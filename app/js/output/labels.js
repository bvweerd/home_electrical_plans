// Where the texts of a floor stand on paper. There is no zoom, so group numbers, heights, names of rooms and of furniture
// are placed together: each goes to the cheapest free spot, and some rounds of moving them again settle small rooms.
import { centroid, pointInPoly } from '../core/geom.js';
import { SYMBOLS, LABEL_AT } from './symbols.js';

const around = (x, y, w, h) => ({ x0: x - w / 2, x1: x + w / 2, y0: y - h / 2, y1: y + h / 2 });
const shared = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
const size = (b) => (b.x1 - b.x0) * (b.y1 - b.y0);
/** Width of a text in metres; an estimate on the wide side, as there is no DOM here. */
export const textWidth = (s, font) => String(s).length * font * 0.62;

/** The boxes of a symbol on the plan: its drawing, and every text in it (those stay upright). */
export function symbolBoxes(p, key) {
  const wall = p.h != null || key.startsWith('panel');
  const a = wall ? (((p.angle ?? 0) - 90) * Math.PI) / 180 : 0, c = Math.cos(a), s = Math.sin(a);
  const at = (x, y) => ({ x: p.x + x * c - y * s, y: p.y + x * s + y * c });
  const [x0, y0, x1, y1] = !wall ? [-0.16, -0.16, 0.16, 0.16] : key === 'panel_main' ? [-0.35, 0, 0.35, 0.22] : key.startsWith('panel') ? [-0.3, 0, 0.3, 0.2] : key === 'meter' ? [-0.25, -0.06, 0.25, 0.22] : key === 'switch2' ? [-0.2, 0, 0.2, 0.38] : [-0.17, 0, 0.17, 0.33];
  const q = [at(x0, y0), at(x1, y0), at(x0, y1), at(x1, y1)];
  const boxes = [{ x0: Math.min(...q.map((v) => v.x)), x1: Math.max(...q.map((v) => v.x)), y0: Math.min(...q.map((v) => v.y)), y1: Math.max(...q.map((v) => v.y)) }];
  for (const m of (SYMBOLS[key] ?? SYMBOLS.outlet)(p).matchAll(/data-up="(\S+) (\S+)"[^>]*font-size="([\d.]+)"[^>]*>([^<]*)</g)) {
    const v = at(Number(m[1]), Number(m[2])), font = Number(m[3]);
    if (m[4]) boxes.push(around(v.x, v.y, textWidth(m[4], font), font));
  }
  return boxes;
}

/** The boxes that cover a wall; a slanting one in pieces. */
export function wallBoxes(w) {
  const dx = w.b.x - w.a.x, dy = w.b.y - w.a.y, T = w.thickness, straight = Math.abs(dx) < 0.02 || Math.abs(dy) < 0.02;
  const n = straight ? 1 : Math.ceil(Math.hypot(dx, dy) / 0.2);
  return Array.from({ length: n }, (_, i) => around(w.a.x + (dx * (i + 0.5)) / n, w.a.y + (dy * (i + 0.5)) / n, Math.abs(dx) / n + T, Math.abs(dy) / n + T));
}

/**
 * points: [{ id, p, key, label, note }] (points and panels with their symbol), rooms: [{ id, poly, name, area }], fixtures:
 * [{ id, x, y, w, d, rot, label }]. Returns { points: Map(id → { x, y, box, leader }), rooms: Map(id → { x, y, k }), fixtures:
 * Map(id → { x, y, font } | null when it finds no place: the shape says enough) }. k: size of the name (1 = normal).
 */
export function placeTexts(floor, { points, rooms, fixtures }) {
  const symbols = points.flatMap(({ p, key }) => symbolBoxes(p, key)), walls = floor.walls.flatMap(wallBoxes);
  const items = [];
  for (const r of rooms) {
    const c = centroid(r.poly), xs = r.poly.map((q) => q.x), ys = r.poly.map((q) => q.y), spots = [];
    for (const k of [1, 0.8, 0.65]) {
      const w = Math.max(textWidth(r.name, 0.24), textWidth(r.area, 0.17)) * k, h = 0.56 * k;
      const step = Math.max(0.1, Math.min(0.25, (Math.max(...xs) - Math.min(...xs)) / 24));
      for (let x = Math.min(...xs) + w / 2; x <= Math.max(...xs) - w / 2 + 1e-6; x += step) for (let y = Math.min(...ys) + h / 2; y <= Math.max(...ys) - h / 2 + 1e-6; y += step) spots.push([x, y, k, w, h]);
      spots.push([c.x, c.y, k, w, h]);
    }
    items.push({
      kind: 'room', id: r.id,
      spots: spots.map(([x, y, k, w, h]) => {
        const box = around(x, y, w, h), out = [[box.x0, box.y0], [box.x1, box.y0], [box.x0, box.y1], [box.x1, box.y1]].filter(([u, v]) => !pointInPoly({ x: u, y: v }, r.poly)).length;
        return { x, y: y - 0.02 * k, k, box, base: Math.hypot(x - c.x, y - c.y) * 0.5 + (1 - k) * 4 + out * 3 };
      }),
    });
  }
  for (const { id, p, key, label, note } of points) {
    if (!label && !note) continue;
    const wall = p.h != null || key.startsWith('panel'), a = ((p.angle ?? 0) * Math.PI) / 180, d = wall ? { x: Math.cos(a), y: Math.sin(a) } : { x: 1, y: 0 };
    const w = Math.max(textWidth(label, 0.15), textWidth(note, 0.12)) + 0.03, h = note && label ? 0.3 : 0.16;
    const room = floor.rooms.find((r) => r.id === p.roomId), home = wall ? { x: p.x + d.x * 0.17, y: p.y + d.y * 0.17 } : p;
    const spots = [];
    const spot = (x, y, base) => {
      const box = around(x, y, w, h), gap = Math.hypot(Math.max(box.x0 - home.x, 0, home.x - box.x1), Math.max(box.y0 - home.y, 0, home.y - box.y1));
      const leader = gap > 0.42, away = !p.outdoor && room && !pointInPoly({ x, y }, room.poly);
      spots.push({ x, y: note && label ? y - 0.07 : y, box, leader, home, base: base + (leader ? 0.5 : 0) + (away ? 1.5 : 0) });
    };
    if (wall) for (let out = 0.25; out <= 1.9; out += 0.11) for (let side = -1.1; side <= 1.11; side += 0.1) spot(p.x + d.x * out - d.y * side, p.y + d.y * out + d.x * side, Math.abs(out - LABEL_AT) * (out < LABEL_AT ? 0.3 : 0.8) + Math.abs(side) * 0.9);
    else for (let r = 0.26; r <= 1.5; r += 0.11) for (let i = 0; i < 20; i++) { const q = (i * Math.PI) / 10; spot(p.x + Math.cos(q) * (r + w / 2 - 0.05), p.y + Math.sin(q) * r, r * 0.8 + (Math.sin(q) > 0 ? 0.03 : 0)); }
    items.push({ kind: 'point', id, spots });
  }
  // a text over a symbol, a wall or another text costs more than any distance
  for (const it of items) {
    const x0 = Math.min(...it.spots.map((s) => s.box.x0)), x1 = Math.max(...it.spots.map((s) => s.box.x1)), y0 = Math.min(...it.spots.map((s) => s.box.y0)), y1 = Math.max(...it.spots.map((s) => s.box.y1));
    it.reach = { x0, x1, y0, y1 };
    const near = [...symbols, ...walls].filter((b) => shared(b, it.reach) > 0);
    for (const s of it.spots) s.base += near.reduce((t, b) => { const v = shared(b, s.box); return v > 0 ? t + 5 + (40 * v) / size(s.box) : t; }, 0);
    it.spots.sort((a, b) => a.base - b.base);
  }
  const order = [...items].sort((a, b) => (a.kind === b.kind ? b.spots[0].base - a.spots[0].base : a.kind === 'room' ? -1 : 1));
  for (let round = 0; round < 5; round++) {
    let moved = false;
    for (const it of order) {
      const others = items.filter((o) => o !== it && o.at && shared(o.at.box, it.reach) > 0).map((o) => o.at.box);
      let best = null, cost = Infinity;
      for (const s of it.spots) {
        if (s.base >= cost) break;
        const c = others.reduce((t, b) => { const v = shared(b, s.box); return v > 0 ? t + 6 + (40 * v) / size(s.box) : t; }, s.base);
        if (c < cost) { cost = c; best = s; }
      }
      if (best !== it.at) { it.at = best; moved = true; }
    }
    if (!moved) break;
  }
  const of = (kind) => new Map(items.filter((i) => i.kind === kind).map((i) => [i.id, i.at]));
  // names of furniture last: inside their own shape, or not at all
  const taken = [...symbols, ...walls, ...items.map((i) => i.at.box)], named = new Map();
  for (const x of fixtures) {
    const turned = Math.abs(Math.sin((((x.rot ?? 90) - 90) * Math.PI) / 180)) > 0.7, W = turned ? x.d : x.w, H = turned ? x.w : x.d;
    let at = null;
    for (const font of [0.16, 0.12]) {
      const w = textWidth(x.label, font);
      for (const v of [0, -0.25, 0.25, -0.38, 0.38]) for (const u of [0, -0.2, 0.2, -0.4, 0.4]) {
        const dx = u * (W - w), box = around(x.x + dx, x.y + v * H, w, font);
        if (at || w > W || taken.some((b) => shared(b, box) > 0)) continue;
        at = { x: x.x + dx, y: x.y + v * H, font };
        taken.push(box);
      }
    }
    named.set(x.id, at);
  }
  return { points: of('point'), rooms: of('room'), fixtures: named };
}

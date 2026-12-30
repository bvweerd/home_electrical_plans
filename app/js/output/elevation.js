// Wall elevations (väggvyer) of one room: every wall face unrolled, with doors and windows, the boxes at their
// height and their distance from the left corner, and the bathroom zones shaded. What the installer marks out
// on site. SVG strings in metres, no DOM.
import { POINT_TYPES, WET_ROOMS, FIXTURE_TYPES } from '../core/types.js';
import { dot, sub, pointInPoly } from '../core/geom.js';
import { zoneFn, isWetFixture } from '../core/zones.js';
import { roomEdges } from '../suggest/roomgeo.js';
import { ceilingOf } from '../core/model.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const ident = (s) => s;
const f2 = (v) => (Math.round(v * 100) / 100).toString();
const SHORT = { outlet: 'W', worktop_outlet: 'W', window_outlet: 'Wf', appliance: 'A', fixed: 'F', hob: 'H', switch: 'S', switch2: 'S2', dimmer: 'D', motion: 'PIR', thermostat: 'T', blind: 'M', blind_switch: 'J', wall_light: 'L', under_cabinet: 'L', data: 'RJ', tv: 'TV', cee: 'CEE', outdoor_outlet: 'W' };
/** Point type behind each short code, for the legend of the sheet. */
export const CODES = [['W', 'outlet'], ['Wf', 'window_outlet'], ['A', 'appliance'], ['F', 'fixed'], ['H', 'hob'], ['S', 'switch'], ['S2', 'switch2'], ['D', 'dimmer'], ['PIR', 'motion'], ['T', 'thermostat'], ['M', 'blind'], ['J', 'blind_switch'], ['L', 'wall_light'], ['RJ', 'data'], ['TV', 'tv'], ['CEE', 'cee']].map(([code, type]) => [code, POINT_TYPES[type].label]);
/** Lengths on a drawing: whole mm. */
const mm = (v) => String(Math.round(v * 1000));

/** One elevation per wall face of the room that is longer than 0.4 m. */
export function roomElevations(project, floor, room, rules) {
  const H = ceilingOf(project, floor);
  const wet = floor.fixtures.filter((x) => isWetFixture(x) && (x.roomId === room.id || pointInPoly(x, room.poly)));
  const zone = wet.length ? zoneFn(wet, rules) : null;
  const pts = floor.points.filter((p) => p.h != null && POINT_TYPES[p.type]?.mount === 'wall' && (p.roomId === room.id || pointInPoly(p, room.poly)));
  const out = [];
  for (const e of roomEdges(floor, room)) {
    if (e.len < 0.4) continue;
    const boxes = [];
    for (const p of pts) {
      const v = sub(p, e.a), s = dot(v, e.dir), off = Math.abs(dot(v, e.normal));
      if (off > 0.2 || s < -0.05 || s > e.len + 0.05) continue;
      if (p.roomId === room.id && p.edge != null && p.edge !== e.i) continue; // near a corner: only on its own wall
      boxes.push({ p, s, h: p.h });
    }
    const openings = e.openings.map(({ o, s0, s1 }) => ({ kind: o.kind, s0: Math.max(0, s0), s1: Math.min(e.len, s1), sill: o.kind === 'door' ? 0 : (o.sill ?? 0.8), top: o.kind === 'door' ? (o.height ?? 2.1) : Math.min(H - 0.2, (o.sill ?? 0.8) + (o.height ?? 1.2)) }));
    // zones along this face: sample 5 cm × 10 cm a little into the room
    const cells = [];
    if (zone) {
      for (let s = 0.025; s < e.len; s += 0.05) {
        const q = { x: e.a.x + e.dir.x * s + e.normal.x * 0.05, y: e.a.y + e.dir.y * s + e.normal.y * 0.05 };
        for (let h = 0.05; h < H; h += 0.1) { const z = zone(q, h); if (z) cells.push({ s, h, z }); }
      }
    }
    // furniture against this face (worktops, beds): helps to read the heights
    const fix = floor.fixtures.filter((x) => (x.roomId === room.id) && Math.abs(dot(sub(x, e.a), e.normal)) < (x.d ?? 0.6) / 2 + 0.15).map((x) => {
      const s = dot(sub(x, e.a), e.dir), w = x.w ?? FIXTURE_TYPES[x.type]?.w ?? 1;
      return { type: x.type, s0: Math.max(0, s - w / 2), s1: Math.min(e.len, s + w / 2), h: { worktop: 0.9, island: 0.9, bed_double: 0.5, bed_single: 0.5, sofa: 0.8, desk: 0.72, table: 0.72, tv: 0.5 }[x.type] ?? 0.9 };
    }).filter((x) => x.s1 > x.s0);
    out.push({ i: e.i, a: e.a, b: e.b, normal: e.normal, len: e.len, H, boxes: boxes.sort((a, b) => a.s - b.s), openings, cells, fix, wall: e.wall?.id ?? null });
  }
  return out;
}

/** The elevations as one SVG (width in metres: the walls next to each other in rows). */
export function elevationsSvg(project, floor, room, rules, { t = ident, title = '' } = {}) {
  const list = roomElevations(project, floor, room, rules);
  const gap = 0.9, rowW = 11.8;
  let x = 0, y = title ? 1.0 : 0.6, rowH = 0;
  const parts = [];
  list.forEach((el, n) => {
    if (x > 0 && x + el.len > rowW) { x = 0; y += rowH + 1.4; rowH = 0; }
    const ox = x, oy = y + el.H; // floor line at oy, up is minus
    let g = `<g class="elev">`;
    g += `<text x="${f2(ox)}" y="${f2(y - 0.2)}" font-size="0.2" font-weight="700">${esc(t('Wall'))} ${n + 1} · ${mm(el.len)}</text>`;
    for (const c of el.cells) g += `<rect x="${f2(ox + c.s - 0.026)}" y="${f2(oy - c.h - 0.051)}" width="0.052" height="0.102" class="z${c.z}"/>`;
    g += `<rect x="${f2(ox)}" y="${f2(oy - el.H)}" width="${f2(el.len)}" height="${f2(el.H)}" class="face"/>`;
    for (const f of el.fix) g += `<rect x="${f2(ox + f.s0)}" y="${f2(oy - f.h)}" width="${f2(f.s1 - f.s0)}" height="${f2(f.h)}" class="fix"/>`;
    for (const o of el.openings) g += `<rect x="${f2(ox + o.s0)}" y="${f2(oy - o.top)}" width="${f2(o.s1 - o.s0)}" height="${f2(o.top - o.sill)}" class="open ${o.kind}"/>`;
    // boxes: a 7 cm square at the box centre, its height and type; distances along the floor line
    let prev = 0, low = false;
    // the number of a short distance next to another short one goes a line lower
    const dim = (s0, s1) => { const tight = `${mm(s1 - s0)}`.length * 0.075 > s1 - s0; low = tight && !low; g += dimH(ox + s0, ox + s1, oy + 0.18, s1 - s0, low); };
    const labels = []; // placed label boxes: a label that would overlap one moves down a line
    for (const b of el.boxes) {
      const bx = ox + b.s, by = oy - b.h;
      const text = `${SHORT[b.p.type] ?? b.p.type} ${mm(b.h)}`, w = text.length * 0.065;
      let ly = by - 0.05;
      while (labels.some((q) => bx + 0.06 < q.x1 && bx + 0.06 + w > q.x0 && Math.abs(ly - q.y) < 0.12)) ly += 0.13;
      labels.push({ x0: bx + 0.06, x1: bx + 0.06 + w, y: ly });
      g += `<rect x="${f2(bx - 0.035)}" y="${f2(by - 0.035)}" width="0.07" height="0.07" class="box"/>`;
      g += `<text x="${f2(bx + 0.06)}" y="${f2(ly)}" font-size="0.11">${esc(text)}</text>`;
      g += `<line x1="${f2(bx)}" y1="${f2(by + 0.04)}" x2="${f2(bx)}" y2="${f2(oy + 0.12)}" class="lead"/>`;
      if (b.s - prev > 0.04) dim(prev, b.s);
      prev = b.s;
    }
    if (el.len - prev > 0.04) dim(prev, el.len);
    g += `<line x1="${f2(ox - 0.1)}" y1="${f2(oy)}" x2="${f2(ox + el.len + 0.1)}" y2="${f2(oy)}" class="floor"/>`;
    g += '</g>';
    parts.push(g);
    x += el.len + gap; rowH = Math.max(rowH, el.H);
  });
  // key plan: the room with the wall numbers, top right
  const xs = room.poly.map((q) => q.x), ys = room.poly.map((q) => q.y);
  const bx = Math.min(...xs), by = Math.min(...ys), k = 2.2 / Math.max(Math.max(...xs) - bx, Math.max(...ys) - by, 0.5);
  const K = (q) => `${f2(rowW + 0.6 + (q.x - bx) * k)},${f2(0.7 + (q.y - by) * k)}`;
  let key = `<g class="key"><polygon points="${room.poly.map(K).join(' ')}"/>`;
  list.forEach((el, n) => {
    const m = { x: (el.a.x + el.b.x) / 2 + el.normal.x * 0.25 / k, y: (el.a.y + el.b.y) / 2 + el.normal.y * 0.25 / k };
    const [mx, my] = K(m).split(',');
    key += `<circle cx="${mx}" cy="${my}" r="0.12"/><text x="${mx}" y="${my}" font-size="0.14" text-anchor="middle" dominant-baseline="central">${n + 1}</text>`;
  });
  key += '</g>';
  parts.push(key);
  const W = Math.max(rowW + 3.2, x), Hh = Math.max(y + rowH + 0.9, 3.4);
  const css = `.elev .face{fill:none;stroke:#222;stroke-width:0.02}.elev .floor{stroke:#222;stroke-width:0.03}.elev .open{fill:#fff;stroke:#555;stroke-width:0.015}.elev .open.window{fill:#e8f1fb}
.elev .fix{fill:#f1ede6;stroke:#aaa;stroke-width:0.01}.elev .box{fill:#fff;stroke:#c0392b;stroke-width:0.02}.elev .lead{stroke:#c0392b;stroke-width:0.006;stroke-dasharray:0.03 0.03}
.elev .z1{fill:#9cc3ea}.elev .z2{fill:#d6e7f7}.elev .dim line{stroke:#1a73e8;stroke-width:0.008}.elev .dim text{fill:#1a73e8}.elev text,.key text{font-family:system-ui,sans-serif}
.key polygon{fill:#f6f7f9;stroke:#222;stroke-width:0.03}.key circle{fill:#fff;stroke:#1a73e8;stroke-width:0.015}.key text{fill:#1a73e8}`;
  const legend = list.some((e) => e.cells.length) ? `<g transform="translate(0 ${f2(Hh - 0.35)})" font-size="0.15"><rect width="0.25" height="0.15" fill="#9cc3ea"/><text x="0.32" y="0.13">${esc(t('Zone 1'))}</text><rect x="1.3" width="0.25" height="0.15" fill="#d6e7f7"/><text x="1.62" y="0.13">${esc(t('Zone 2'))}</text><text x="2.8" y="0.13">${esc(t('In mm. Heights: box centre above the finished floor; distances from the left corner.'))}</text></g>` : `<text x="0" y="${f2(Hh - 0.2)}" font-size="0.15">${esc(t('In mm. Heights: box centre above the finished floor; distances from the left corner.'))}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-0.3 0 ${f2(W + 0.6)} ${f2(Hh)}" width="100%"><style>${css}</style>${title ? `<text x="0" y="0.3" font-size="0.25" font-weight="700">${esc(title)}</text>` : ''}${parts.join('')}${legend}</svg>`;
}

function dimH(x0, x1, y, L, low = false) {
  return `<g class="dim"><line x1="${f2(x0)}" y1="${f2(y)}" x2="${f2(x1)}" y2="${f2(y)}"/><line x1="${f2(x0)}" y1="${f2(y - 0.05)}" x2="${f2(x0)}" y2="${f2(y + 0.05)}"/><line x1="${f2(x1)}" y1="${f2(y - 0.05)}" x2="${f2(x1)}" y2="${f2(y + 0.05)}"/><text x="${f2((x0 + x1) / 2)}" y="${f2(y + (low ? 0.29 : 0.17))}" font-size="0.1" text-anchor="middle">${mm(L)}</text></g>`;
}

/** Rooms worth an elevation sheet: wet rooms and kitchens always, others when they have wall boxes. */
export function elevationRooms(floor) {
  return floor.rooms.filter((r) => WET_ROOMS.has(r.type) || r.type === 'kitchen');
}

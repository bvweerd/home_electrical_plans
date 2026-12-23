// DXF export (R12 ASCII) of one floor, for the electrician's or architect's CAD. Units: metres (R12 has no
// units header: set them on import), y up (the plan's y is
// flipped). Layers: WALLS, OPENINGS, ROOMS, POINTS, PANELS, RUNS, DATA, TEXT. No DOM.
const n = (v) => (Math.round(v * 10000) / 10000).toString();
import { runParts } from '../analysis/runs.js';
import { detailLines } from './drawing.js';

// R12 files are not UTF-8: non-ASCII characters (å, ä, ö, ·) go as \U+XXXX, which CAD programs read.
const ascii = (s) => String(s).replace(/[\r\n]+/g, ' ').replace(/[^\x20-\x7e]/g, (c) => `\\U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`);
const LAYERS = [['WALLS', 7], ['OPENINGS', 4], ['ROOMS', 8], ['POINTS', 1], ['PANELS', 6], ['RUNS', 5], ['DATA', 3], ['TEXT', 7]];

export function floorDxf(project, building, floor, analysis, { t = (s) => s } = {}) {
  const out = [];
  const g = (code, v) => out.push(String(code), String(v));
  const X = (x) => n(x), Y = (y) => n(-y);
  const line = (layer, a, b) => { g(0, 'LINE'); g(8, layer); g(10, X(a.x)); g(20, Y(a.y)); g(30, 0); g(11, X(b.x)); g(21, Y(b.y)); g(31, 0); };
  const poly = (layer, pts, closed) => {
    g(0, 'POLYLINE'); g(8, layer); g(66, 1); g(10, 0); g(20, 0); g(30, 0); g(70, closed ? 1 : 0);
    for (const p of pts) { g(0, 'VERTEX'); g(8, layer); g(10, X(p.x)); g(20, Y(p.y)); g(30, 0); }
    g(0, 'SEQEND'); g(8, layer);
  };
  const circle = (layer, p, r) => { g(0, 'CIRCLE'); g(8, layer); g(10, X(p.x)); g(20, Y(p.y)); g(30, 0); g(40, n(r)); };
  const text = (layer, p, h, s) => { g(0, 'TEXT'); g(8, layer); g(10, X(p.x)); g(20, Y(p.y)); g(30, 0); g(40, n(h)); g(1, ascii(s)); };

  g(0, 'SECTION'); g(2, 'HEADER'); g(9, '$ACADVER'); g(1, 'AC1009'); g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'TABLES'); g(0, 'TABLE'); g(2, 'LAYER'); g(70, LAYERS.length);
  for (const [name, colour] of LAYERS) { g(0, 'LAYER'); g(2, name); g(70, 0); g(62, colour); g(6, 'CONTINUOUS'); }
  g(0, 'ENDTAB'); g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'ENTITIES');

  const walls = new Map(floor.walls.map((w) => [w.id, w]));
  for (const w of floor.walls) {
    const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1, nx = -(w.b.y - w.a.y) / L * w.thickness / 2, ny = (w.b.x - w.a.x) / L * w.thickness / 2;
    poly('WALLS', [{ x: w.a.x + nx, y: w.a.y + ny }, { x: w.b.x + nx, y: w.b.y + ny }, { x: w.b.x - nx, y: w.b.y - ny }, { x: w.a.x - nx, y: w.a.y - ny }], true);
  }
  for (const o of floor.openings) {
    const w = walls.get(o.wallId);
    if (!w) continue;
    const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1, ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L;
    const a = { x: w.a.x + ux * (o.t - o.width / 2), y: w.a.y + uy * (o.t - o.width / 2) }, b = { x: w.a.x + ux * (o.t + o.width / 2), y: w.a.y + uy * (o.t + o.width / 2) };
    line('OPENINGS', a, b);
    text('TEXT', { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, 0.1, t(o.kind));
  }
  for (const r of floor.rooms) {
    poly('ROOMS', r.poly, true);
    const c = r.poly.reduce((s, p) => ({ x: s.x + p.x / r.poly.length, y: s.y + p.y / r.poly.length }), { x: 0, y: 0 });
    text('TEXT', c, 0.2, r.name || t(r.type));
  }
  const byPoint = analysis?.plan?.byPoint;
  for (const p of floor.points) {
    if (p.status === 'remove') continue;
    circle('POINTS', p, 0.12);
    const c = byPoint?.get?.(p.id);
    text('TEXT', { x: p.x + 0.15, y: p.y - 0.05 }, 0.1, `${t(p.type)}${c?.numberLabel ? ` [${c.numberLabel}]` : ''}${p.h != null ? ` h=${n(p.h)}` : ''}`);
  }
  for (const b of floor.panels ?? []) {
    poly('PANELS', [{ x: b.x - 0.25, y: b.y - 0.08 }, { x: b.x + 0.25, y: b.y - 0.08 }, { x: b.x + 0.25, y: b.y + 0.08 }, { x: b.x - 0.25, y: b.y + 0.08 }], true);
    text('TEXT', { x: b.x + 0.3, y: b.y }, 0.15, b.name || t(b.kind));
  }
  const ox = building.offset?.x ?? 0, oy = building.offset?.y ?? 0;
  const local = (path) => path.map((q) => ({ x: q.x - ox, y: q.y - oy }));
  for (const r of analysis?.runs?.circuits?.values?.() ?? []) {
    for (const sg of [...r.segments, ...(r.switchSegs ?? [])]) for (const pt of runParts(sg)) if (pt.floorId === floor.id && pt.path?.length > 1) poly('RUNS', local(pt.path), false);
  }
  for (const d of analysis?.runs?.data ?? []) for (const pt of runParts(d)) if (pt.floorId === floor.id && pt.path?.length > 1) poly('DATA', local(pt.path), false);
  const maxY = Math.max(0, ...floor.walls.flatMap((w) => [w.a.y, w.b.y]));
  text('TEXT', { x: 0, y: maxY + 1 }, 0.25, `${project.name} · ${building.name} · ${floor.name} · ${t('Planning basis, not an installation drawing')}`);
  detailLines(project, t).forEach((s, i) => text('TEXT', { x: 0, y: maxY + 1.4 + 0.4 * i }, 0.25, s));
  g(0, 'ENDSEC'); g(0, 'EOF');
  return out.join('\n') + '\n';
}

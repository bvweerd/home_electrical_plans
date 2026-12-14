// npm run detect: draw generated houses as floor-plan images in varied styles (scale, wall thickness,
// window symbols, door arcs, furniture, dimension lines, text) and check that the detection finds the
// rooms back: each real room must be matched by a detected room of about the same area.
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { ROOT } from './lib.mjs';
import { generateHouse } from '../app/js/import/generate.js';
import { detectPlan } from '../app/js/import/detect.js';
import { area, centroid, pointInPoly, rng } from '../app/js/core/geom.js';

const N = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? 40);
const save = process.argv.includes('--save');
const outDir = path.join(ROOT, 'tools/out/detect');
if (save) fs.mkdirSync(outDir, { recursive: true });

function draw(floor, style, r) {
  const s = style.scale, m = 1.5; // margin in m
  const xs = floor.walls.flatMap((w) => [w.a.x, w.b.x]), ys = floor.walls.flatMap((w) => [w.a.y, w.b.y]);
  const x0 = Math.min(...xs) - m, y0 = Math.min(...ys) - m;
  const W = Math.ceil((Math.max(...xs) + m - x0) * s), H = Math.ceil((Math.max(...ys) + m - y0) * s);
  const png = new PNG({ width: W, height: H });
  png.data.fill(255);
  const px = (x, y, g = 0) => { if (x < 0 || y < 0 || x >= W || y >= H) return; const i = (y * W + x) * 4; png.data[i] = png.data[i + 1] = png.data[i + 2] = g; png.data[i + 3] = 255; };
  const X = (x) => (x - x0) * s, Y = (y) => (y - y0) * s;
  const rect = (ax, ay, bx, by, g = 0) => { for (let y = Math.round(Math.min(ay, by)); y < Math.round(Math.max(ay, by)); y++) for (let x = Math.round(Math.min(ax, bx)); x < Math.round(Math.max(ax, bx)); x++) px(x, y, g); };
  const line = (ax, ay, bx, by, w = 1, g = 0) => { const n = Math.ceil(Math.hypot(bx - ax, by - ay)); for (let k = 0; k <= n; k++) { const x = ax + ((bx - ax) * k) / n, y = ay + ((by - ay) * k) / n; rect(x - w / 2, y - w / 2, x + w / 2 + 1, y + w / 2 + 1, g); } };
  // walls (thickness scaled by style), with a grey fill style option
  for (const w of floor.walls) {
    const h = (w.thickness * style.wallK) / 2;
    const hor = Math.abs(w.a.y - w.b.y) < 1e-6;
    const ext = h; // extend ends so corners close
    if (hor) rect(X(Math.min(w.a.x, w.b.x) - ext), Y(w.a.y - h), X(Math.max(w.a.x, w.b.x) + ext), Y(w.a.y + h), style.wallGrey);
    else rect(X(w.a.x - h), Y(Math.min(w.a.y, w.b.y) - ext), X(w.a.x + h), Y(Math.max(w.a.y, w.b.y) + ext), style.wallGrey);
  }
  // openings: clear the gap, then the symbol
  for (const o of floor.openings) {
    const w = floor.walls.find((q) => q.id === o.wallId);
    const hor = Math.abs(w.a.y - w.b.y) < 1e-6;
    const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y), ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L;
    const cx = w.a.x + ux * o.t, cy = w.a.y + uy * o.t, hw = o.width / 2, h = (w.thickness * style.wallK) / 2 + 0.02;
    if (hor) rect(X(cx - hw), Y(cy - h), X(cx + hw), Y(cy + h), 255); else rect(X(cx - h), Y(cy - hw), X(cx + h), Y(cy + hw), 255);
    if (o.kind === 'window') {
      const lines = style.windowLines;
      for (let k = 0; k < lines; k++) {
        const off = lines === 1 ? 0 : -h * 0.6 + (1.2 * h * k) / (lines - 1);
        if (hor) line(X(cx - hw), Y(cy + off), X(cx + hw), Y(cy + off), 1); else line(X(cx + off), Y(cy - hw), X(cx + off), Y(cy + hw), 1);
      }
      if (style.windowFrame) { if (hor) { line(X(cx - hw), Y(cy - h), X(cx - hw), Y(cy + h)); line(X(cx + hw), Y(cy - h), X(cx + hw), Y(cy + h)); } else { line(X(cx - h), Y(cy - hw), X(cx + h), Y(cy - hw)); line(X(cx - h), Y(cy + hw), X(cx + h), Y(cy + hw)); } }
    } else if (style.doorArcs && o.width < 1.5) {
      // leaf + quarter arc on one side
      const nx = -uy, ny = ux, sd = r() < 0.5 ? 1 : -1;
      const hx = cx - ux * hw, hy = cy - uy * hw;
      line(X(hx), Y(hy), X(hx + nx * sd * o.width), Y(hy + ny * sd * o.width), 1);
      for (let a = 0; a <= 90; a += 2) {
        const t = (a * Math.PI) / 180;
        const qx = hx + (ux * Math.sin(t) + nx * sd * Math.cos(t)) * o.width, qy = hy + (uy * Math.sin(t) + ny * sd * Math.cos(t)) * o.width;
        px(Math.round(X(qx)), Math.round(Y(qy)), 60);
      }
    }
  }
  // furniture outlines (thin)
  if (style.furniture) for (const room of floor.rooms) {
    const c = centroid(room.poly);
    if (area(room.poly) > 8) { const w = 1.4, d = 0.9; line(X(c.x - w / 2), Y(c.y - d / 2), X(c.x + w / 2), Y(c.y - d / 2)); line(X(c.x + w / 2), Y(c.y - d / 2), X(c.x + w / 2), Y(c.y + d / 2)); line(X(c.x + w / 2), Y(c.y + d / 2), X(c.x - w / 2), Y(c.y + d / 2)); line(X(c.x - w / 2), Y(c.y + d / 2), X(c.x - w / 2), Y(c.y - d / 2)); }
  }
  // dimension line along the top
  if (style.dims) {
    const yy = Y(Math.min(...ys) - 0.9);
    line(X(Math.min(...xs)), yy, X(Math.max(...xs)), yy, 1);
    for (const x of [...new Set(xs)]) line(X(x), yy - 5, X(x), yy + 5, 1);
  }
  // text blobs (room names): small dark glyph-like strokes
  if (style.text) for (const room of floor.rooms) {
    const c = centroid(room.poly);
    for (let k = 0; k < 5; k++) rect(X(c.x) - 20 + k * 9, Y(c.y) - 6, X(c.x) - 20 + k * 9 + 2, Y(c.y) + 6);
  }
  return { png, x0, y0 };
}

let pass = 0, total = 0, roomsOk = 0, roomsAll = 0, scaleErr = [];
for (let seed = 1; seed <= N; seed++) {
  const r = rng(seed * 31);
  const p = generateHouse({ seed: 100 + seed, bedrooms: 1 + Math.floor(r() * 4), shape: r() < 0.4 ? 'L' : 'rect' });
  const floor = p.buildings[0].floors[0];
  const style = {
    scale: [40, 55, 70, 90, 110][Math.floor(r() * 5)], wallK: [0.8, 1, 1.2][Math.floor(r() * 3)], wallGrey: r() < 0.3 ? 70 : 0,
    windowLines: [1, 2, 3][Math.floor(r() * 3)], windowFrame: r() < 0.5, doorArcs: r() < 0.8, furniture: r() < 0.5, dims: r() < 0.5, text: r() < 0.7,
  };
  const { png, x0, y0 } = draw(floor, style, r);
  if (save) fs.writeFileSync(path.join(outDir, `plan-${seed}.png`), PNG.sync.write(png));
  total++;
  let det;
  try { det = detectPlan(png); } catch (e) { console.log(`✗ ${seed}: ${e.message}`); continue; }
  const k = det.scale / style.scale; // detected px per m / real px per m
  scaleErr.push(Math.abs(k - 1));
  // compare rooms in metres (detected coordinates are in detected metres from the image origin)
  let ok = 0;
  for (const room of floor.rooms) {
    const c = centroid(room.poly);
    const q = { x: ((c.x - x0) * style.scale) / det.scale, y: ((c.y - y0) * style.scale) / det.scale };
    const d = det.rooms.find((x) => pointInPoly(q, x.poly));
    const A = d ? area(d.poly) * k * k : 0;
    if (d && Math.abs(A / area(room.poly) - 1) < 0.2) ok++;
  }
  roomsOk += ok; roomsAll += floor.rooms.length;
  const good = ok >= floor.rooms.length - 1 && Math.abs(k - 1) < 0.15;
  if (good) pass++;
  else console.log(`✗ ${seed}: ${ok}/${floor.rooms.length} rooms, scale ${det.scale.toFixed(1)} vs ${style.scale} ${JSON.stringify(style)}`);
}
scaleErr.sort((a, b) => a - b);
console.log(`${pass}/${total} plans ok · rooms ${roomsOk}/${roomsAll} (${Math.round((100 * roomsOk) / roomsAll)} %) · median scale error ${Math.round(scaleErr[scaleErr.length >> 1] * 100)} %`);
process.exit(pass / total >= 0.8 ? 0 : 1);

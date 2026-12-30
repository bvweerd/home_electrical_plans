// The triangles of the 3D view, from the solids of solid.js. No DOM: ui/view3d.js draws them.
import { ceilingOf, floorsOf } from '../core/model.js';
import { bbox } from '../core/geom.js';
import { wallParts, fixtureBox, objectBox, triangles, runLines, levelZ } from './solid.js';
import { runColour } from './drawing.js';

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const COLOUR = { floor: rgb('#e9e3d8'), wall: rgb('#d9d6cf'), ext: rgb('#b9b3a6'), door: rgb('#c49a6c'), window: rgb('#9ec9e2'), fixture: rgb('#c7ccd3'), plain: rgb('#5f6368'), panel: rgb('#b3261e') };
const UP = [0, 0, 1];

/** Collects triangles: 9 numbers per corner (place, normal, colour). */
class Mesh {
  constructor() { this.data = []; }
  tri(a, b, c, n, col) { for (const p of [a, b, c]) this.data.push(...p, ...n, ...col); }
  quad(a, b, c, d, n, col) { this.tri(a, b, c, n, col); this.tri(a, c, d, n, col); }
  box({ corners, z0, z1 }, dx, dy, dz, col) {
    const lo = corners.map((p) => [p.x + dx, p.y + dy, z0 + dz]), hi = corners.map((p) => [p.x + dx, p.y + dy, z1 + dz]);
    this.quad(...hi, UP, col); this.quad(...lo, [0, 0, -1], col);
    corners.forEach((p, i) => {
      const j = (i + 1) % corners.length, q = corners[j], l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      this.quad(lo[i], lo[j], hi[j], hi[i], [(q.y - p.y) / l, -(q.x - p.x) / l, 0], col);
    });
  }
  /** A square tube of width w from p to q. */
  tube(p, q, w, col) {
    const d = [q.x - p.x, q.y - p.y, q.z - p.z], l = Math.hypot(...d) || 1, u = d.map((x) => x / l);
    const a = Math.abs(u[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1], cross = (m, n) => [m[1] * n[2] - m[2] * n[1], m[2] * n[0] - m[0] * n[2], m[0] * n[1] - m[1] * n[0]];
    const s0 = cross(u, a), sl = Math.hypot(...s0) || 1, s = s0.map((x) => x / sl), v = cross(s, u), h = w / 2;
    const ring = (o, e) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [0, 1, 2].map((k) => [o.x, o.y, o.z][k] + s[k] * i * h + v[k] * j * h + u[k] * e * h));
    const A = ring(p, -1), B = ring(q, 1), N = [v.map((x) => -x), s, v, s.map((x) => -x)];
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; this.quad(A[i], A[j], B[j], B[i], N[i], col); }
    this.quad(...A, u.map((x) => -x), col); this.quad(...B, u, col);
  }
}

/**
 * { solid, walls: Float32Array (9 numbers per corner), centre: [x, y, z], size (m) }. The walls apart, so that they can be drawn
 * see-through. floorId: only that floor; runs, furniture: with the conduits and the furniture.
 */
export function buildScene(project, analysis, { floorId = null, runs = true, furniture = true } = {}) {
  const solid = new Mesh(), walls = new Mesh(), all = [];
  const numberOf = new Map((analysis?.plan.boards ?? []).flatMap((b) => b.circuits.map((c) => [c.key, c.number])));
  for (const { building: b, floor: f } of floorsOf(project)) {
    if (floorId && f.id !== floorId) continue;
    const H = ceilingOf(project, f), z = levelZ(f), dx = b.offset?.x ?? 0, dy = b.offset?.y ?? 0;
    for (const r of f.rooms) {
      for (const ids of triangles(r.poly)) solid.tri(...ids.map((i) => [r.poly[i].x + dx, r.poly[i].y + dy, z]), UP, COLOUR.floor);
      all.push(...r.poly.map((p) => ({ x: p.x + dx, y: p.y + dy, z })));
    }
    for (const w of f.walls) {
      const { solids, openings } = wallParts(f, w, H);
      for (const s of solids) walls.box(s, dx, dy, z, w.exterior ? COLOUR.ext : COLOUR.wall);
      for (const { o, corners: c, z0, z1 } of openings) {
        const thin = (i, j) => ({ x: c[i].x + (c[j].x - c[i].x) * 0.4, y: c[i].y + (c[j].y - c[i].y) * 0.4 });
        (o.kind === 'door' ? solid : walls).box({ corners: [thin(0, 3), thin(1, 2), thin(2, 1), thin(3, 0)], z0, z1 }, dx, dy, z, COLOUR[o.kind] ?? COLOUR.window);
      }
      all.push({ x: w.a.x + dx, y: w.a.y + dy, z: z + H }, { x: w.b.x + dx, y: w.b.y + dy, z });
    }
    if (furniture) for (const x of f.fixtures) solid.box(fixtureBox(x), dx, dy, z, COLOUR.fixture);
    for (const p of f.points) { const c = analysis?.plan.byPoint.get(p.id); solid.box(objectBox(p, 'points', H), dx, dy, z, c ? rgb(runColour(c.number)) : COLOUR.plain); }
    for (const p of f.panels) solid.box(objectBox(p, 'panels', H), dx, dy, z, COLOUR.panel);
  }
  if (runs) for (const r of runLines(project, analysis)) {
    if (floorId && !r.floorIds.includes(floorId)) continue;
    const col = rgb(runColour(numberOf.get(r.key) ?? 1));
    r.path.slice(1).forEach((q, i) => solid.tube(r.path[i], q, 0.03, col));
  }
  const box = all.length ? bbox(all) : { x0: 0, y0: 0, x1: 1, y1: 1 }, zs = all.map((p) => p.z), z0 = Math.min(0, ...zs), z1 = Math.max(1, ...zs);
  const X = box.x1 - box.x0 || 1, Y = box.y1 - box.y0 || 1;
  return { solid: new Float32Array(solid.data), walls: new Float32Array(walls.data), centre: [box.x0 + X / 2, box.y0 + Y / 2, (z0 + z1) / 2], size: Math.hypot(X, Y, z1 - z0) };
}

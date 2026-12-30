// The house in three dimensions, in metres: x and y as on the plan (y down the sheet), z up from the ground floor. Used by the 3D
// view and the IFC file. No DOM.
import { ceilingOf, floorsOf } from '../core/model.js';
import { POINT_TYPES, FIXTURE_TYPES } from '../core/types.js';
import { dist, signedArea } from '../core/geom.js';
import { FLOOR_HEIGHT, runParts } from '../analysis/runs.js';

/** Height of furniture (m), for a drawing only. */
export const FIXTURE_HEIGHT = { worktop: 0.9, island: 0.9, bed_double: 0.5, bed_single: 0.5, sofa: 0.8, desk: 0.72, table: 0.72, tv: 0.5, sink: 0.9, hob: 0.9, oven: 0.9, fridge: 1.85, freezer: 1.85, fridge_freezer: 1.85, water_heater: 1.6, heat_pump: 1.8, bath: 0.55, washbasin: 0.85, toilet: 0.42, shower: 0.05, wood_stove: 1.1, stairs: 0.2, parking: 0.02, hood: 0.1, microwave: 0.3 };
const above = { hood: 1.5, microwave: 1.4 };                          // these hang
export const openingTop = (o, H) => (o.kind === 'door' ? Math.min(H, o.height ?? 2.1) : Math.min(H - 0.2, (o.sill ?? 0.8) + (o.height ?? 1.2)));
export const levelZ = (floor) => floor.level * FLOOR_HEIGHT;

/** A box: its four corners on the plan, from z0 to z1. */
const box = (corners, z0, z1) => ({ corners, z0, z1 });
const strip = (a, b, half) => {
  const l = dist(a, b) || 1, n = { x: (-(b.y - a.y) / l) * half, y: ((b.x - a.x) / l) * half };
  return [{ x: a.x + n.x, y: a.y + n.y }, { x: b.x + n.x, y: b.y + n.y }, { x: b.x - n.x, y: b.y - n.y }, { x: a.x - n.x, y: a.y - n.y }];
};

/** The solid parts of a wall (around its doors and windows) and the openings: { solids, openings: [{ o, corners, z0, z1 }] }. */
export function wallParts(floor, w, H) {
  const L = dist(w.a, w.b) || 1, at = (s) => ({ x: w.a.x + ((w.b.x - w.a.x) * s) / L, y: w.a.y + ((w.b.y - w.a.y) * s) / L }), half = w.thickness / 2;
  const solids = [], openings = [];
  const solid = (s0, s1, z0, z1) => { if (s1 - s0 > 1e-3 && z1 - z0 > 1e-3) solids.push(box(strip(at(s0), at(s1), half), z0, z1)); };
  let s = 0;
  for (const o of floor.openings.filter((x) => x.wallId === w.id).sort((a, b) => a.t - b.t)) {
    const s0 = Math.max(s, o.t - o.width / 2), s1 = Math.min(L, o.t + o.width / 2), z0 = o.kind === 'door' ? 0 : o.sill ?? 0.8, z1 = openingTop(o, H);
    if (s1 - s0 < 0.01 || z1 - z0 < 0.01) continue;
    solid(s, s0, 0, H); solid(s0, s1, 0, z0); solid(s0, s1, z1, H);
    openings.push({ o, ...box(strip(at(s0), at(s1), half), z0, z1) });
    s = s1;
  }
  solid(s, L, 0, H);
  return { solids, openings };
}

export function fixtureBox(x) {
  const ft = FIXTURE_TYPES[x.type] ?? {}, w = (x.w ?? ft.w ?? 0.6) / 2, d = (x.d ?? ft.d ?? 0.6) / 2, r = (((x.rot ?? 90) - 90) * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r), z = above[x.type] ?? 0;
  return box([[-w, -d], [w, -d], [w, d], [-w, d]].map(([u, v]) => ({ x: x.x + u * c - v * s, y: x.y + u * s + v * c })), z, z + (FIXTURE_HEIGHT[x.type] ?? 0.8));
}

/** The box of a point or panel, on its wall (it looks along its angle) or under the ceiling. */
export function objectBox(o, kind, H) {
  const panel = kind === 'panels', [w, h, d] = panel ? [0.45, 0.6, 0.12] : [0.085 * (POINT_TYPES[o.type]?.sockets === 2 && (o.sockets ?? 2) > 1 ? 1.7 : 1), 0.085, 0.03];
  const r = ((o.angle ?? 0) * Math.PI) / 180, f = { x: Math.cos(r), y: Math.sin(r) }, n = { x: -f.y, y: f.x };
  if (o.h == null) return box([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => ({ x: o.x + u * 0.07, y: o.y + v * 0.07 })), H - 0.05, H);
  return box([[-w / 2, 0], [w / 2, 0], [w / 2, d], [-w / 2, d]].map(([u, v]) => ({ x: o.x + n.x * u + f.x * v, y: o.y + n.y * u + f.y * v })), o.h - h / 2, o.h + h / 2);
}

/** Flat triangles of a room outline (ear clipping): indices into the outline. */
export function triangles(poly) {
  const turn = Math.sign(signedArea(poly)), left = poly.map((_, i) => i), out = [];
  const cross = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  let guard = poly.length * poly.length;
  while (left.length > 3 && guard-- > 0) {
    let cut = false;
    for (let k = 0; k < left.length; k++) {
      const ids = [left[(k + left.length - 1) % left.length], left[k], left[(k + 1) % left.length]], [a, b, c] = ids.map((i) => poly[i]), z = cross(a, b, c) * turn;
      if (z < -1e-9) continue;
      if (z > 1e-9 && left.some((i) => !ids.includes(i) && cross(a, b, poly[i]) * turn > -1e-9 && cross(b, c, poly[i]) * turn > -1e-9 && cross(c, a, poly[i]) * turn > -1e-9)) continue; // a corner in it or on its side
      if (z > 1e-9) out.push(ids);
      left.splice(k, 1); cut = true;
      break;
    }
    if (!cut) break;
  }
  if (left.length === 3) out.push(left);
  return out;
}

/** Every conduit as a line in space, in site coordinates: [{ key (group or 'data'), kind, floorIds, from, to, path: [{ x, y, z }] }]. */
export function runLines(project, analysis) {
  const where = new Map(), floors = new Map();
  for (const { building: b, floor: f } of floorsOf(project)) {
    floors.set(f.id, { f, H: ceilingOf(project, f) });
    for (const o of [...f.points, ...f.panels]) where.set(o.id, levelZ(f) + (o.h ?? ceilingOf(project, f)));
  }
  const out = [], ceil = (id) => levelZ(floors.get(id).f) + floors.get(id).H;
  const line = (key, sg, kind, fromFloor, toFloor) => {
    const parts = runParts(sg), pts = [], z0 = where.get(sg.from) ?? ceil(fromFloor), z1 = where.get(sg.to) ?? ceil(toFloor);
    const add = (q, z) => { const l = pts.at(-1); if (!l || Math.hypot(l.x - q.x, l.y - q.y, l.z - z) > 1e-3) pts.push({ x: q.x, y: q.y, z }); };
    if (kind === 'wall') { const p = parts[0].path; p.forEach((q, i) => add(q, i < p.length - 1 || !i ? z0 : z1)); if (p.length > 1) { pts.pop(); add(p.at(-1), z0); add(p.at(-1), z1); } } else {
      add(parts[0].path[0], z0);
      parts.forEach((x, i) => x.path.forEach((q) => add(q, ceil(parts.length > 1 ? x.floorId : i ? toFloor : fromFloor))));
      const end = parts.at(-1).path.at(-1);
      add(end, ceil(toFloor)); add(end, z1);
    }
    if (pts.length > 1) out.push({ key, kind, floorIds: [...new Set([fromFloor, toFloor])], from: sg.from, to: sg.to, path: pts });
  };
  for (const [key, r] of analysis?.runs.circuits ?? []) {
    for (const sg of r.segments) if (floors.has(sg.floorA) && floors.has(sg.floorB)) line(key, sg, sg.kind, sg.floorA, sg.floorB);
    for (const sg of r.switchSegs ?? []) if (floors.has(sg.floorA) && floors.has(sg.floorB)) line(key, sg, sg.route === 'wall' ? 'wall' : 'ceiling', sg.floorA, sg.floorB);
  }
  return out;
}

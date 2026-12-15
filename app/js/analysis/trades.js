// Notes for the other trades: where conduits go through walls (holes in the top plate, fire-separating walls,
// the building envelope, wet-room walls) and which boxes must be airtight or sealed. From the planned routes.
import { WET_ROOMS } from '../core/types.js';
import { pointInPoly } from '../core/geom.js';
import { runParts } from './runs.js';

/** Do the segments p1–p2 and q1–q2 cross (not just touch at their ends)? */
function crosses(p1, p2, q1, q2) {
  const d = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const d1 = d(q1, q2, p1), d2 = d(q1, q2, p2), d3 = d(p1, p2, q1), d4 = d(p1, p2, q2);
  return d1 * d2 < -1e-9 && d3 * d4 < -1e-9;
}

/** Rooms on both sides of a wall (probe 0.3 m from the middle on each side). */
function sides(floor, w) {
  const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1, n = { x: -(w.b.y - w.a.y) / L, y: (w.b.x - w.a.x) / L };
  const m = { x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 }, o = w.thickness / 2 + 0.3;
  return [1, -1].map((k) => floor.rooms.find((r) => pointInPoly({ x: m.x + n.x * o * k, y: m.y + n.y * o * k }, r.poly)) ?? null);
}

export function tradeNotes(project, runs) {
  const crossing = new Map(); // wall id → { wall, floor, building, n }
  const floors = new Map();
  for (const b of project.buildings) for (const f of b.floors) floors.set(f.id, { b, f });
  const segsAll = [];
  for (const r of runs.circuits.values()) for (const sg of [...r.segments, ...(r.switchSegs ?? [])]) segsAll.push(...runParts(sg));
  for (const sg of segsAll) {
    const at = floors.get(sg.floorId);
    if (!at || !sg.path) continue;
    const o = at.b.offset ?? { x: 0, y: 0 };
    const path = sg.path.map((p) => ({ x: p.x - o.x, y: p.y - o.y }));
    for (const w of at.f.walls) {
      let hit = false;
      for (let i = 1; i < path.length && !hit; i++) hit = crosses(path[i - 1], path[i], w.a, w.b);
      if (!hit) continue;
      const c = crossing.get(w.id) ?? { wall: w, floor: at.f, building: at.b, n: 0 };
      c.n++;
      crossing.set(w.id, c);
    }
  }
  const rows = [];
  for (const c of crossing.values()) {
    const [r1, r2] = sides(c.floor, c.wall);
    const wet = [r1, r2].some((r) => r && WET_ROOMS.has(r.type));
    const kind = c.wall.fire ? 'fire' : c.wall.exterior ? 'envelope' : wet ? 'wet' : 'plate';
    rows.push({ wallId: c.wall.id, floor: c.floor.name, building: c.building.name, rooms: [r1, r2].map((r) => r?.name ?? r?.type ?? null), kind, n: c.n });
  }
  const order = { fire: 0, envelope: 1, wet: 2, plate: 3 };
  rows.sort((a, b) => order[a.kind] - order[b.kind] || b.n - a.n);
  // boxes: airtight in exterior walls (timber frame) and in the top floor's ceiling; sealed in wet-room walls
  let airtightWall = 0, airtightCeiling = 0, wetBoxes = 0;
  for (const b of project.buildings) {
    const top = Math.max(...b.floors.map((f) => f.level ?? 0));
    for (const f of b.floors) for (const p of f.points) {
      if (p.status === 'existing' || p.status === 'remove' || p.outdoor) continue;
      const room = f.rooms.find((r) => r.id === p.roomId);
      if (p.h == null) { if ((f.level ?? 0) === top) airtightCeiling++; continue; }
      const w = f.walls.find((x) => x.id === p.wallId);
      if (w?.exterior) airtightWall++;
      if (room && WET_ROOMS.has(room.type)) wetBoxes++;
    }
  }
  return { rows, airtightWall, airtightCeiling, wetBoxes, timber: project.settings.construction === 'timber' };
}


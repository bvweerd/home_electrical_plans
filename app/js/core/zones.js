// Bathroom zones (SS 436 40 00 § 701), simplified to distances from showers and baths.
import { FIXTURE_TYPES } from './types.js';
import { pointInPoly, outlineDistance } from './geom.js';

/** Distance in plan from p to the footprint of a fixture (a rectangle turned by its rotation; 0 inside it). */
export function footprintDistance(f, p) {
  const ft = FIXTURE_TYPES[f.type] ?? { w: 0.6, d: 0.6 };
  const w = f.w ?? ft.w, d = f.d ?? ft.d;
  // rot is the direction the fixture faces: 90 = its width along x
  const r = (((f.rot ?? 90) - 90) * Math.PI) / 180;
  const x = p.x - f.x, y = p.y - f.y;
  const u = x * Math.cos(r) + y * Math.sin(r), v = -x * Math.sin(r) + y * Math.cos(r);
  return Math.hypot(Math.max(Math.abs(u) - w / 2, 0), Math.max(Math.abs(v) - d / 2, 0));
}

/**
 * Does a panel stand in this room? In a plan whose rooms meet on the centre line of the wall, a panel on that wall
 * lies on the outline of both rooms: then it is in its own room when it faces that room. Without a room or a
 * direction it counts for every room it touches (the safe side).
 */
export function panelIn(p, room, rooms) {
  if (p.roomId === room.id) return true;
  if (!pointInPoly(p, room.poly)) return false;
  const own = rooms.find((r) => r.id === p.roomId);
  if (!own || p.angle == null || outlineDistance(p, own.poly) > 0.05) return true;
  const a = (p.angle * Math.PI) / 180, front = { x: p.x + 0.1 * Math.cos(a), y: p.y + 0.1 * Math.sin(a) };
  return !pointInPoly(front, own.poly);
}

export const isWetFixture = (f) => f.type === 'shower' || f.type === 'bath';

/** Bathroom zones from showers/baths: returns a function (point, h) → zone number (0 = outside zones). */
export function zoneFn(fixtures, rules) {
  const z = rules.placement.bathroom_zones;
  const wet = fixtures.filter(isWetFixture);
  return (p, h) => {
    if (h != null && h > z.zone_height + 1e-9) return 0;
    let zone = 0;
    for (const f of wet) {
      const ft = FIXTURE_TYPES[f.type];
      // a shower may have no tray: zone 1 is then a radius around the shower head, taken from its centre and
      // widened to its corners; zone 2 beyond it is a margin
      const r1 = f.type === 'shower' ? Math.max(0, z.zone1_radius - Math.max(f.w ?? ft.w, f.d ?? ft.d) / 2) : 0;
      const d = footprintDistance(f, p) - r1;
      if (d <= 1e-9) return 1;
      if (d <= z.zone2_extra + 1e-9) zone = 2;
    }
    return zone;
  };
}

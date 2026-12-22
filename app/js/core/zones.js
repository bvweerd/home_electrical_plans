// Bathroom zones (SS 436 40 00 § 701), simplified to distances from showers and baths.
import { FIXTURE_TYPES } from './types.js';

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

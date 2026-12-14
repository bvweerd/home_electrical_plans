// Bathroom zones (SS 436 40 00 § 701), simplified to distances from showers and baths.

/** Bathroom zones from showers/baths: returns a function (point, h) → zone number (0 = outside zones). */
export function zoneFn(fixtures, rules) {
  const z = rules.placement.bathroom_zones;
  const wet = fixtures.filter((f) => f.type === 'shower' || f.type === 'bath');
  return (p, h) => {
    if (h != null && h >= z.zone_height) return 0;
    let zone = 0;
    for (const f of wet) {
      // distance to the wet fixture's footprint (rectangle, axis-aligned approximation)
      const dx = Math.max(Math.abs(p.x - f.x) - f.w / 2, 0), dy = Math.max(Math.abs(p.y - f.y) - f.d / 2, 0);
      const d = Math.hypot(dx, dy);
      const r1 = f.type === 'shower' ? Math.max(0, z.zone1_radius - Math.max(f.w, f.d) / 2) : 0;
      if (d <= r1) zone = zone ? Math.min(zone, 1) : 1;
      else if (d <= r1 + z.zone2_extra) zone = zone ? Math.min(zone, 2) : 2;
    }
    return zone;
  };
}


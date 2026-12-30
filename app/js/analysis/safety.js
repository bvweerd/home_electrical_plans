// What lies around the plain dimensioning: selectivity between the fuse and the breakers, surge protection, arc-fault
// detection, electric heating, the DC side of solar panels and the existing installation. The values and their
// sources are in rules/placement.yaml, `safety`. The checks inform and warn; the electrician decides.
import { APPLIANCES } from '../core/types.js';
import { area } from '../core/geom.js';

/**
 * Selectivity of a breaker behind the main fuse at a short circuit of ik (A): { limit (A, null = not in the table), full }.
 */
export function behindFuse(rules, fuse, curve, prot, ik) {
  const ka = rules.placement.safety.selectivity.fuse_ka[curve]?.[prot]?.[fuse];
  return ka == null ? { limit: null, full: false } : { limit: ka * 1000, full: ka * 1000 >= ik };
}

/** Electric heating: per heated room its need (W) from the floor area and what its drawn heaters give. */
export function heatingNeed(project, rules) {
  const H = rules.placement.safety.heating, each = H.w_m2[project.settings.insulation] ?? H.w_m2.older;
  const rooms = [];
  for (const b of project.buildings) for (const f of b.floors) for (const r of f.rooms) {
    if (!r.type || H.not_heated.includes(r.type)) continue;
    const heaters = f.points.filter((p) => p.roomId === r.id && ['floor_heating', 'radiator'].includes(p.appliance));
    const W = heaters.reduce((t, p) => t + (p.load > 0 ? p.load : APPLIANCES[p.appliance].W), 0);
    rooms.push({ room: r, needW: Math.round(area(r.poly) * each), plannedW: W, heaters });
  }
  return { rooms, each, needW: rooms.reduce((t, r) => t + r.needW, 0), plannedW: rooms.reduce((t, r) => t + r.plannedW, 0) };
}

/** Open-circuit voltage of a string of panels on the coldest day; null when it is not known. */
export function stringVoltage(settings, rules) {
  const D = rules.placement.safety.solar_dc;
  if (!(settings.pvSeries > 0 && settings.pvVoc > 0)) return null;
  return Math.round(settings.pvSeries * settings.pvVoc * (1 + (D.tc_pct / 100) * (D.t_min - 25)));
}

export function safety(project, plan, runs, load, rules) {
  const S = rules.placement.safety, s = project.settings;
  const out = [];
  const msg = (level, code, text, params = {}, ids = [], source = '') => out.push({ level, code, text, params, ids, source });
  const main = plan.boards.find((b) => b.panel.kind === 'main');
  const numbers = (list) => list.map((c) => c.numberLabel).join(', ');

  // selectivity: the main fuse against each breaker of the main panel, at a short circuit close to the panel
  if (main?.circuits.length) {
    const full = [], part = [], none = [];
    for (const c of main.circuits) {
      const x = behindFuse(rules, s.mainFuse, c.curve, c.prot, main.ikMax);
      c.selective = x;
      (x.full ? full : x.limit ? part : none).push(c);
    }
    if (full.length && !part.length && !none.length) msg('info', 'selective', 'Selectivity: at a short circuit (up to about {ik} A at the panel) only the breaker of the group opens, not the main fuse of {f} A.', { ik: main.ikMax, f: s.mainFuse }, [main.panel.id], S.selectivity.source);
    if (part.length) msg('info', 'selective_part', 'Groups {n}: selective behind the main fuse of {f} A up to about {a} A. A short circuit close to the panel can give {ik} A and may blow the main fuse too.', { n: numbers(part), f: s.mainFuse, a: Math.min(...part.map((c) => c.selective.limit)), ik: main.ikMax }, [main.panel.id], S.selectivity.source);
    if (none.length) msg('info', 'selective_none', 'Groups {n}: no selectivity stated behind a main fuse of {f} A. A short circuit there may blow the main fuse too; keep spare fuses at the meter.', { n: numbers(none), f: s.mainFuse }, [main.panel.id], S.selectivity.source);
  }
  for (const board of plan.boards.filter((b) => b.fedBy)) {
    const f = board.fedBy, a = S.selectivity.breaker_a[f.curve]?.[f.prot];
    const big = Math.max(0, ...board.circuits.map((c) => c.prot));
    if (big === f.prot) msg('info', 'sub_same', '"{name}": a breaker of {f} A behind a feed of {f} A: an overload may open either of them.', { name: board.building.name, f: f.prot }, [board.panel.id], S.selectivity.source);
    if (big > f.prot) msg('warn', 'sub_selective', '"{name}": a {p} A breaker behind a feed of {f} A: an overload can switch off the whole building. Use smaller breakers there, or a larger feed.', { name: board.building.name, p: big, f: f.prot }, [board.panel.id], S.selectivity.source);
    if (!a || board.ikMax > a) msg('info', 'sub_short', '"{name}": a short circuit above about {a} A in one of its groups may also open the {f} A breaker of the feed (up to {ik} A is possible there).', { name: board.building.name, a: a ?? f.prot * 5, f: `${f.curve}${f.prot}`, ik: board.ikMax }, [board.panel.id], S.selectivity.source);
  }

  // surge protection and lightning
  if (main && main.panel.status !== 'existing') {
    if (main.spd === 'type12') msg('warn', 'surge_type1', 'A lightning rod or an overhead line: surge protection type 1+2 at the main panel, with at least {A} mm² Cu to the main earthing terminal. Antenna, data and telephone lines that come in need their own protection there.', { A: S.surge.earth_mm2.type12 }, [main.panel.id], S.surge.source);
    else if (main.spd) msg('info', 'surge', 'Surge protection type 2 in the main panel, with at least {A} mm² Cu to the main earthing terminal and wires as short as possible. With a lightning rod or an overhead line it must be type 1+2: set that in the settings.', { A: S.surge.earth_mm2.type2 }, [main.panel.id], S.surge.source);
  } else if (main) msg('info', 'surge_existing', 'The existing consumer unit: check whether it has surge protection.', {}, [main.panel.id], S.surge.source);
  if (s.lightningRod) msg('warn', 'lightning', 'The lightning rod itself (conductors, distances, earth electrodes) is not in this plan: a company for lightning protection designs it. Keep cables away from its down conductors.', {}, [], 'SS-EN 62305-3 (verify)');
  for (const board of plan.boards.filter((b) => b.fedBy && !b.spd)) {
    const L = runs.feeds.find((f) => f.key === board.fedBy.key)?.length ?? 0;
    if (L > S.surge.far_m) msg('warn', 'surge_sub', '"{name}" is {L} m of cable away: it needs surge protection of its own.', { name: board.building.name, L: Math.round(L) }, [board.panel.id], S.surge.source);
  }

  // arc-fault detection
  const beds = plan.boards.flatMap((b) => b.circuits).filter((c) => c.bedroom);
  if (beds.length) {
    const without = beds.filter((c) => !c.afdd), wood = s.construction === 'timber';
    const p = { n: numbers(beds) }, ids = beds.flatMap((c) => c.points);
    if (!s.afdd && wood) msg('info', 'afdd', 'Arc-fault detection (AFDD) is recommended, not required, for bedrooms and for buildings of wood: groups {n}. You can choose it in the settings.', p, ids, S.afdd.source);
    else if (!s.afdd) msg('info', 'afdd', 'Arc-fault detection (AFDD) is recommended, not required, for bedrooms: groups {n}. You can choose it in the settings.', p, ids, S.afdd.source);
    else if (without.length) msg('warn', 'afdd_none', 'Groups {n} with a bedroom have no arc-fault detection: the device exists here for 1-phase C{r} breakers only, or you chose another RCD.', { n: numbers(without), r: S.afdd.ratings.join('/') }, without.flatMap((c) => c.points), S.afdd.source);
  }

  // electric heating
  if (load?.heat) {
    const h = load.heat;
    msg('info', 'heating', 'Electric heating: about {need} W for the house at {each} W/m²; the heaters on the plan give {planned} W. The load estimate counts the difference ({extra} W) too. An estimate only: the heating need follows from an energy calculation.', { need: h.needW, each: h.each, planned: h.plannedW, extra: h.extraW }, [], S.heating.source);
    const less = h.rooms.filter((r) => r.heaters.length && r.plannedW < r.needW * 0.9);
    for (const r of less) msg('warn', 'heating_room', 'Electric heating in "{name}": {w} W, while the room needs about {need} W on a cold day.', { name: r.room.name ?? r.room.type, w: r.plannedW, need: r.needW }, r.heaters.map((p) => p.id), S.heating.source);
    const cold = h.rooms.filter((r) => !r.heaters.length && area(r.room.poly) >= 4);
    if (cold.length) msg('info', 'heating_none', '{n} rooms have no electric heater on the plan, while the settings say that the house is heated with electricity. Place a radiator or floor heating there.', { n: cold.length }, cold.map((r) => r.room.id), S.heating.source);
  }

  // solar panels: the DC side
  if ((s.pvKw ?? 0) > 0) {
    const D = S.solar_dc, V = stringVoltage(s, rules);
    if (V == null) msg('info', 'pv_dc_data', 'Solar panels: fill in the panels per string and their open-circuit voltage in the settings, then the app checks the highest DC voltage.', {}, [], D.source);
    else {
      const p = { v: V, n: s.pvSeries, t: D.t_min };
      if (V > D.max_v) msg('error', 'pv_dc_high', 'Solar string: {n} panels give up to about {v} V DC at {t} °C, above {max} V, the highest voltage on a house. Use shorter strings.', { ...p, max: D.max_v }, [], D.source);
      else if (s.pvMaxV > 0 && V > s.pvMaxV) msg('error', 'pv_dc_inverter', 'Solar string: {n} panels give up to about {v} V DC at {t} °C, more than the {max} V of the inverter. Use shorter strings or another inverter.', { ...p, max: s.pvMaxV }, [], D.source);
      else if (!(s.pvMaxV > 0)) msg('warn', 'pv_dc_max', 'Solar string: {n} panels give up to about {v} V DC at {t} °C. Fill in the highest DC voltage of the inverter to check it.', p, [], D.source);
      else msg('info', 'pv_dc', 'Solar string: {n} panels give up to about {v} V DC at {t} °C, within the {max} V of the inverter (estimated with {tc} % per °C; see the data sheet).', { ...p, max: s.pvMaxV, tc: D.tc_pct }, [], D.source);
    }
    if (s.pvDcM > D.spd_both_m) msg('warn', 'pv_dc_spd', 'The DC cable of the solar panels is {L} m: surge protection at both ends, at the panels and at the inverter.', { L: s.pvDcM }, [], D.source);
    else msg('info', 'pv_dc_surge', 'Solar DC side: surge protection at the inverter (often built in; check the manual). Above {m} m of DC cable also at the panels.', { m: D.spd_both_m }, [], D.source);
    msg('info', 'pv_dc_parts', 'Solar DC side: a DC isolator at the inverter, plugs and sockets of the same make and type, warning labels, and plus and minus laid close together. The DC cables stay live in daylight.', {}, [], D.source);
  }

  // the existing installation: only when something existing is drawn
  const E = S.existing.source, all = project.buildings.flatMap((b) => b.floors.map((f) => ({ b, f })));
  const kept = new Set(all.flatMap(({ f }) => [...f.points, ...f.panels]).filter((o) => o.status === 'existing').map((o) => o.id));
  if (kept.size) {
    msg('info', 'existing', 'The existing installation follows the rules of the year it was made; it need not be replaced because of its age. The owner sees to it that it stays safe. New parts follow the rules of today.', {}, [], E);
    const mixed = plan.boards.flatMap((b) => b.circuits).filter((c) => c.points.some((id) => kept.has(id)) && c.points.some((id) => !kept.has(id)));
    const p = { n: numbers(mixed) }, ids = mixed.flatMap((c) => c.points).filter((id) => !kept.has(id));
    if (s.existingRcd === 'no' && mixed.length) msg('warn', 'existing_rcd', 'Groups {n}: new points on an existing group without an RCD. New outlets need a 30 mA RCD: put the group behind one.', p, ids, E);
    else if (s.existingRcd !== 'yes' && mixed.length) msg('warn', 'existing_rcd', 'Groups {n}: new points on an existing group. New outlets need a 30 mA RCD: check whether the group has one, and set it in the settings.', p, ids, E);
    if (s.existingRcd === 'no') msg('info', 'existing_rcd_advice', 'An RCD in front of the existing groups is allowed and recommended, also for outlets without earth.', {}, [], E);
    if (s.existingEarth !== 'yes') for (const { f } of all) for (const r of f.rooms) {
      const outlets = f.points.filter((p) => p.roomId === r.id && ['outlet', 'worktop_outlet', 'window_outlet'].includes(p.type));
      if (!outlets.some((p) => kept.has(p.id)) || outlets.every((p) => kept.has(p.id))) continue;
      const p = { name: r.name ?? r.type }, ids = outlets.map((p) => p.id);
      if (s.existingEarth === 'no') msg('warn', 'existing_earth', 'New earthed outlets beside unearthed ones in "{name}": do not mix them in one room. Replace the old ones too.', p, ids, E);
      else msg('info', 'existing_earth', 'New outlets beside existing ones in "{name}": if the old ones have no earth, replace them too; do not mix them in one room.', p, ids, E);
    }
  }
  return out;
}

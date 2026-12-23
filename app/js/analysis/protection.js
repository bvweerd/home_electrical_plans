// Protection per group, as the electrician dimensions it: current-carrying capacity of the cable for the
// installation method and the bunching (Ib ≤ In ≤ Iz), the loop impedance at the far end and whether the breaker
// still trips magnetically there, the short-circuit current at each panel against the breaking capacity, and the
// conduits per box. Estimates for a planning basis; the electrician measures (egenkontroll).
import { crossSection, isGenerator } from './circuits.js';

const angle = (s) => Math.atan2(s.b.y - s.a.y, s.b.x - s.a.x);

/** Capacity in A of a cable for a reference method and number of loaded conductors (interpolates none). */
export function capacity(rules, cable, method, loaded) {
  const tab = rules.placement.protection.capacity[String(loaded)]?.[method] ?? {};
  const A = crossSection(cable);
  const key = Object.keys(tab).map(Number).sort((a, b) => a - b).find((k) => k >= A - 1e-9);
  return key != null ? tab[key] : null;
}

/** Grouping factor for n circuits together (the next row up). */
export function groupingFactor(rules, n) {
  const g = rules.placement.protection.grouping;
  const k = Object.keys(g).map(Number).sort((a, b) => a - b).find((x) => x >= n) ?? Math.max(...Object.keys(g).map(Number));
  return g[k];
}

/**
 * Adds c.protection = { method, loaded, iz0, grouping, factor, iz, ib, zs, zsMax, ikMin, ok } to every group and
 * board.ikMax / board.zs to every board. Returns the messages for the checks.
 */
export function protection(project, plan, runs, rules) {
  const P = rules.placement.protection, s = project.settings;
  const out = [];
  const msg = (level, code, text, params, ids, source) => out.push({ level, code, text, params, ids, source });
  const SRC = {
    iz: 'SS 436 40 00 § 433.1 and § 523 (IEC 60364-5-52 B.52; verify)',
    zs: 'SS 436 40 00 § 411.4 (0.4 s at 230 V)',
    ik: 'SS 436 40 00 § 434.5; SS-EN 60898-1',
    box: 'Practice (knock-outs of the box)',
  };
  const zsSupply = Number(s.zsSupply) > 0 ? Number(s.zsSupply) : P.zs_supply_ohm;
  // a three-phase fault carries more current than one between a phase and neutral
  const ikMaxK = P.u_max_factor * (s.phases === 1 ? 1 : P.ik3_factor);
  const loop = (cable, L) => 2 * L * P.rho_hot / crossSection(cable);
  // loop impedance at each panel: the main panel from the supply, a sub-panel through its feed
  const main = plan.boards.find((b) => b.panel.kind === 'main');
  for (const board of plan.boards) {
    const feed = board.fedBy ? runs.feeds.find((f) => f.key === board.fedBy.key) : null;
    board.zs = board === main || !feed ? zsSupply : zsSupply + loop(board.fedBy.cable, feed.length);
    board.ikMax = Math.round((P.u0 * ikMaxK) / board.zs);
    if (board.ikMax > P.breaking_capacity_ka * 1000)
      msg('warn', 'ik_max', '{name}: short-circuit current about {ik} A, above the {ka} kA breaking capacity of standard breakers.', { name: board.panel.name ?? 'Consumer unit', ik: board.ikMax, ka: P.breaking_capacity_ka }, [board.panel.id], SRC.ik);
  }
  const method0 = s.installMethod && s.installMethod !== 'auto' ? s.installMethod : P.method[s.construction] ?? 'B1';
  for (const board of plan.boards) {
    // bundles: groups whose first conduit leaves the panel in the same direction. A group loaded to at most 30 %
    // of its grouped rating does not count for the others (IEC 60364-5-52, note to Table B.52.17).
    const first = new Map();
    // design current: a single appliance runs at its rated power; a feed at the busiest phase of its sub-panel
    const ibOf = (c) => {
      if (c.kind === 'feed') {
        const made = c.subBoard.circuits.filter(isGenerator).reduce((t, x) => t + x.loadW, 0);
        return Math.max(Math.max(...Object.values(c.subBoard.phaseW)) / 230, made / (c.poles === 3 ? 400 * Math.sqrt(3) : 230));
      }
      if (c.on) return Math.max(c.demandW, c.peakW) / (c.on.length * 230);
      return Math.max(c.demandW ?? 0, c.peakW ?? 0) / (c.poles === 3 ? 400 * Math.sqrt(3) : 230);
    };
    for (const c of board.circuits) {
      const sg = runs.circuits.get(c.key)?.segments[0];
      if (sg && sg.length >= P.bundle_min_m) first.set(c.key, { a: angle(sg), c });
    }
    const lim = P.bundle_angle_deg * Math.PI / 180;
    const together = (me, o) => Math.abs(Math.atan2(Math.sin(me.a - o.a), Math.cos(me.a - o.a))) <= lim;
    // the share counts from the grouped rating: with the factor of every group that leaves in the same direction. The load of
    // a group with outlets is an estimate (NOT_CHECKED in checks.js says so)
    for (const o of first.values()) {
      const all = [...first.values()].filter((x) => together(o, x)).length, iz = capacity(rules, o.c.cable, method0, o.c.poles === 3 ? 3 : 2) ?? Infinity;
      o.light = ibOf(o.c) <= P.light_load_share * iz * groupingFactor(rules, all);
    }
    const bundle = (c) => {
      if (Number(s.bundled) > 0) return Number(s.bundled);
      const me = first.get(c.key);
      if (!me) return 1;
      let n = 1;
      for (const [k, o] of first) {
        if (k === c.key || o.light) continue;
        if (together(me, o)) n++;
      }
      return n;
    };
    for (const c of board.circuits) {
      const feed = c.kind === 'feed' ? runs.feeds.find((f) => f.key === c.key) : null;
      const r = feed ?? runs.circuits.get(c.key);
      const outdoorFeed = feed && c.subBoard?.panel && feed.trench > 0;
      const loaded = c.poles === 3 ? 3 : 2;
      // a feed lies in the ground and in the walls at both ends: the lower capacity counts
      const methods = c.override?.method ? [c.override.method] : outdoorFeed ? [P.method.ground, method0] : [method0];
      const method = methods.sort((a, b) => (capacity(rules, c.cable, a, loaded) ?? 0) - (capacity(rules, c.cable, b, loaded) ?? 0))[0];
      const iz0 = capacity(rules, c.cable, method, loaded);
      const n = c.kind === 'feed' ? 1 : bundle(c);
      const factor = groupingFactor(rules, n);
      const iz = iz0 != null ? Math.round(iz0 * factor * 10) / 10 : null;
      const ib = Math.round(ibOf(c) * 10) / 10;
      const far = r ? (r.farthest ?? r.rawLength ?? r.length) : 0;
      const zs = Math.round((board.zs + loop(c.cable, far)) * 100) / 100;
      const ia = (P.trip_multiple[c.curve] ?? 10) * c.prot;
      const zsMax = Math.floor((P.u0 * P.u_min_factor / ia) * 100) / 100;
      const ikMin = Math.round((P.u0 * P.u_min_factor) / zs);
      const rcd = c.kind === 'feed' ? c.feed.rcd !== 'none' : !!c.rcd && c.rcd !== 'none';
      c.protection = { method, loaded, iz0, grouping: n, factor, iz, ib, zs, zsMax, ikMin, rcd };
      const ids = c.kind === 'feed' ? [c.subBoard?.panel.id].filter(Boolean) : c.points;
      if (iz0 == null) msg('warn', 'iz_unknown', 'Group {n}: no current-carrying capacity known for {cable}; the electrician checks this cable.', { n: c.numberLabel, cable: c.cable }, ids, SRC.iz);
      // only the bunching makes it too small: the electrician judges how far the conduits really run together
      if (iz != null && c.prot > iz + 0.05 && iz0 >= c.prot)
        msg('warn', 'iz_group', 'Group {n}: {cable} is enough on its own ({iz0} A), but with {g} groups together (factor {f}) about {iz} A, less than the {prot} A breaker. Check how far the conduits run together near the panel; spread them if needed.', { n: c.numberLabel, cable: c.cable, iz0, iz, g: n, f: factor, prot: c.prot }, ids, SRC.iz);
      else if (iz != null && c.prot > iz + 0.05)
        msg('error', 'iz', 'Group {n}: {cable} carries about {iz} A here (method {m}), less than the {prot} A breaker: it can overheat before the breaker trips. Use a larger cable or a smaller breaker.', { n: c.numberLabel, cable: c.cable, iz: iz0, m: method, prot: c.prot }, ids, SRC.iz);
      if (ib > c.prot) msg('warn', 'ib', 'Group {n}: design current about {ib} A is above the {prot} A breaker.', { n: c.numberLabel, ib, prot: c.prot }, ids, SRC.iz);
      if (zs > zsMax) {
        if (rcd) msg('warn', 'zs_rcd', 'Group {n}: loop impedance about {zs} Ω at {L} m is above {max} Ω for {curve}{prot}: the RCD disconnects an earth fault, but a short circuit may not trip the breaker quickly. Use a larger cable or a B curve.', { n: c.numberLabel, zs, L: Math.round(far), max: zsMax, curve: c.curve, prot: c.prot }, ids, SRC.zs);
        else msg('error', 'zs', 'Group {n}: loop impedance about {zs} Ω at {L} m is above {max} Ω for {curve}{prot}, and there is no RCD: automatic disconnection is not met.', { n: c.numberLabel, zs, L: Math.round(far), max: zsMax, curve: c.curve, prot: c.prot }, ids, SRC.zs);
      }
    }
  }
  // conduits per box: every run segment and switch line that starts or ends at a point
  const entries = new Map();
  const count = (id) => entries.set(id, (entries.get(id) ?? 0) + 1);
  for (const r of runs.circuits.values()) for (const sg of [...r.segments, ...(r.switchSegs ?? [])]) { count(sg.from); count(sg.to); }
  const panels = new Set(plan.boards.map((b) => b.panel.id));
  for (const [id, k] of entries) {
    if (k <= P.box_entries_max || panels.has(id) || String(id).startsWith('J:')) continue;
    msg('info', 'box_entries', '{k} conduits enter one box: use a deeper box (or a junction box) there.', { k }, [id], SRC.box);
  }
  return out;
}

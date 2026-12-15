// Checks on a plan. Each message: { level: error | warn | info, code, text, params, ids, source }.
// Texts are English keys with {placeholders} (translated in the UI). Checks warn; they never change the plan.
import { WET_ROOMS, LIVING_ROOMS, isSwitch, POINT_TYPES, APPLIANCES } from '../core/types.js';
import { pointInPoly, area } from '../core/geom.js';
import { zoneFn } from '../core/zones.js';
import { voltageDrop } from './runs.js';
import { crossSection } from './circuits.js';
import { protection } from './protection.js';

const SRC = {
  zones: 'SS 436 40 00 § 701',
  rcd: 'SS 436 40 00 § 411.3.3 (ed. 4)',
  ev: 'SS 436 40 00 § 722.531.2.3.4',
  vd: 'SS 437 01 02 § 9 / SS 436 40 00 § 525 (verify)',
  load: 'SS 437 01 02 § 8 (simplified)',
  smoke: 'Boverket (BBR) brandvarnare',
  count: 'SS 437 01 02 § 7 / Swedish practice',
  data: 'SS-EN 50173-1 (90 m permanent link)',
  worktop: 'Voltimum kök (≤ 1 m between worktop outlets)',
  feed: 'SS 436 40 00 § 411 / § 536 (selectivity); Hager: 300 mA type S only as installation protection',
  isolator: 'SS 436 40 00 § 537 (switching off for maintenance); manufacturer instructions',
  bonding: 'SS 436 40 00 § 411.3.1.2 and § 544.1',
  tt: 'SS 436 40 00 § 411.5 (TT system: fault protection by RCD)',
  pv: 'SS 436 40 00 § 712; Energiföretagen, Anslutning av mikroproduktion (verify)',
};

export function runChecks(project, plan, runs, load, rules) {
  const out = [];
  const msg = (level, code, text, params = {}, ids = [], source = '') => out.push({ level, code, text, params, ids, source });

  for (const b of project.buildings) {
    for (const f of b.floors) {
      for (const room of f.rooms) {
        const pts = f.points.filter((p) => p.roomId === room.id);
        const name = room.name ?? room.type;
        if (!room.type) msg('info', 'room_type', 'Room "{name}" has no type: suggestions use a guess.', { name }, [room.id]);
        // wet rooms: zones
        if (WET_ROOMS.has(room.type)) {
          // zones end at walls: only the showers and baths of this room count
          const zone = zoneFn(f.fixtures.filter((x) => x.roomId === room.id || pointInPoly(x, room.poly)), rules);
          for (const p of pts) {
            if (p.h == null || p.outdoor) continue;
            const z = zone(p, p.h);
            if (!z) continue;
            if (['outlet', 'worktop_outlet', 'appliance', 'window_outlet'].includes(p.type) || isSwitch(p.type))
              msg('error', 'zone', '{type} in bathroom zone {zone} in "{name}": not allowed.', { type: POINT_TYPES[p.type].label, zone: z, name }, [p.id], SRC.zones);
            else if (p.type === 'fixed' || p.type === 'wall_light') msg('info', 'zone_ip', '{type} in zone {zone} in "{name}": needs IPX4 (IPX5 with water jets).', { type: POINT_TYPES[p.type].label, zone: z, name }, [p.id], SRC.zones);
          }
        }
        if (!['outdoor', 'stairs'].includes(room.type) && area(room.poly) > 1.2) {
          const lightPts = f.points.filter((p) => p.roomId === room.id && ['ceiling', 'wall_light'].includes(p.type));
          if (!lightPts.length) msg('warn', 'no_light', 'No lighting point in "{name}".', { name }, [room.id], SRC.count);
          else {
            const controlled = f.points.some((p) => isSwitch(p.type) && (p.controls ?? []).some((id) => lightPts.some((l) => l.id === id)));
            if (!controlled) msg('warn', 'no_switch', 'The light in "{name}" has no switch.', { name }, [room.id], SRC.count);
          }
        }
        if (LIVING_ROOMS.has(room.type) && !pts.some((p) => ['outlet', 'worktop_outlet'].includes(p.type)))
          msg('warn', 'no_outlet', 'No outlets in "{name}".', { name }, [room.id], SRC.count);
      }
      // points outside every room
      for (const p of f.points) {
        if (p.outdoor || p.island) continue;
        const inside = f.rooms.some((r) => pointInPoly({ x: p.x + Math.cos((p.angle ?? 0) * Math.PI / 180) * 0.05, y: p.y + Math.sin((p.angle ?? 0) * Math.PI / 180) * 0.05 }, r.poly));
        if (!inside && p.h != null) msg('warn', 'outside', '{type} is not inside a room.', { type: POINT_TYPES[p.type]?.label ?? p.type }, [p.id]);
      }
      // smoke alarms per floor
      if (f.rooms.length && !f.points.some((p) => p.type === 'smoke'))
        msg('warn', 'smoke', 'No smoke alarm on floor "{floor}".', { floor: f.name }, [], SRC.smoke);
    }
  }
  // circuits
  for (const board of plan.boards) {
    for (const c of board.circuits) {
      const A = crossSection(c.cable);
      if ((A <= 1.5 && c.prot > 16) || (A <= 2.5 && c.prot > 20)) msg('error', 'cable', 'Group {n}: {prot} A on {cable} is too much.', { n: c.numberLabel, prot: c.prot, cable: c.cable }, c.points);
      else if (A <= 1.5 && c.prot > 10) msg('warn', 'cable16', 'Group {n}: 16 A on 1.5 mm² only for some installation methods; check with the electrician.', { n: c.numberLabel }, c.points);
      const maxLoad = c.prot * 230 * (c.poles === 3 ? 3 : 1);
      if (c.loadW * c.diversity > maxLoad) msg('warn', 'overload', 'Group {n} ({label}): estimated load {w} W is above {max} W.', { n: c.numberLabel, label: c.label, w: Math.round(c.loadW * c.diversity), max: maxLoad }, c.points);
      if (c.kind === 'general' && c.points.length > rules.placement.circuits.general.max_boxes) msg('warn', 'boxes', 'Group {n}: {k} boxes on one group.', { n: c.numberLabel, k: c.points.length }, c.points);
      const r = runs.circuits.get(c.key) ?? runs.feeds.find((x) => x.key === c.key);
      if (r) {
        const vd = voltageDrop(c, r);
        c.voltageDrop = Math.round(vd * 10) / 10;
        if (vd > rules.placement.limits.voltage_drop_pct) msg('warn', 'vd', 'Group {n}: voltage drop {vd} % at {L} m; use a larger cable.', { n: c.numberLabel, vd: c.voltageDrop, L: Math.round(r.length) }, c.points, SRC.vd);
      }
      if (!c.rcd || c.rcd === 'none') {
        if (c.override?.rcd === 'none') msg('error', 'rcd_user', 'Group {n}: you chose no RCD; outlets and lighting in homes need 30 mA.', { n: c.numberLabel }, c.points, SRC.rcd);
        else if (c.kind !== 'feed') msg('error', 'rcd', 'Group {n} has no RCD (30 mA).', { n: c.numberLabel }, c.points, SRC.rcd);
      }
      if (c.needsThreePhase && board.phases === 1) msg('error', 'three_phase', 'Group {n} ({label}) needs three phases, but this panel has a single-phase supply.', { n: c.numberLabel, label: c.label }, c.points);
      if (c.kind === 'feed') {
        const fd = c.feed;
        const n = c.numberLabel, name = c.rooms[0] ?? '';
        if (c.prot >= project.settings.mainFuse) msg('warn', 'feed_selective', 'Group {n} (feed to {name}): {prot} A is not below the main fuse {f} A, so a fault may blow the main fuse too. Choose a smaller breaker.', { n, name, prot: c.prot, f: project.settings.mainFuse }, [c.subBoard.panel.id], SRC.feed);
        if (fd.rcd === 'rcd30') msg('warn', 'feed_rcd30', 'Group {n} (feed to {name}): a 30 mA RCD before the 30 mA RCDs in the sub-panel is not selective: one fault switches off the whole building. Use 300 mA type S or none.', { n, name }, [c.subBoard.panel.id], SRC.feed);
        else if (fd.rcd === 'rcd300s') msg('info', 'feed_rcd300', 'Group {n} (feed to {name}): 300 mA type S RCD as installation protection; the 30 mA RCDs for people stay in the sub-panel.', { n, name }, [c.subBoard.panel.id], SRC.feed);
        else msg('info', 'feed_none', 'Group {n} (feed to {name}): no RCD in the main panel; the breaker gives fault protection (the electrician measures the loop impedance). 30 mA RCDs in the sub-panel.', { n, name }, [c.subBoard.panel.id], SRC.feed);
      }
      if (APPLIANCES[c.appliance]?.isolator) msg('info', 'isolator', 'Group {n} ({label}): a lockable safety switch beside the outdoor unit.', { n: c.numberLabel, label: c.label }, c.points, SRC.isolator);
      if (c.kind === 'ev') msg('info', 'ev', 'EV charger: type B RCD, or type A with 6 mA DC detection (often built into the charger).', {}, c.points, SRC.ev);
    }
    if (board.panel.kind === 'sub' && !board.fedBy) msg('warn', 'sub_feed', 'Sub-panel without a feed from the main panel.', {}, [board.panel.id]);
  }
  // earthing and bonding
  const s = project.settings;
  const main = plan.boards.find((b) => b.panel.kind === 'main');
  if (main && main.panel.status !== 'existing') msg('info', 'bonding', 'Main protective bonding (skyddsutjämning): connect incoming metal water, district-heating and gas pipes to the main earthing terminal with at least 6 mm² Cu.', {}, [main.panel.id], SRC.bonding);
  if (s.earthing === 'TT') {
    msg('info', 'tt_electrode', 'TT system: an earth electrode (jordtag) per building; the electrician measures its resistance (RA × IΔn ≤ 50 V).', {}, [], SRC.tt);
    for (const board of plan.boards) for (const c of board.circuits) if (!c.rcd && c.kind !== 'feed') msg('error', 'tt_rcd', 'Group {n} ({label}): without an RCD in a TT system; fault protection needs one.', { n: c.numberLabel, label: c.label }, c.points, SRC.tt);
  }
  // solar PV and battery
  if ((s.pvKw ?? 0) > 0) {
    const has = project.buildings.some((b) => b.floors.some((f) => f.points.some((p) => p.appliance === 'pv_inverter')));
    if (!has) msg('warn', 'pv_point', 'Solar PV of {kw} kW in the settings, but no inverter connection is placed.', { kw: s.pvKw }, [], SRC.pv);
    if (s.phases === 1 && s.pvKw > 3.68) msg('warn', 'pv_phase', 'Solar PV of {kw} kW on a single-phase supply: grid operators usually allow up to 16 A (3.7 kW) on one phase.', { kw: s.pvKw }, [], SRC.pv);
    msg('info', 'pv', 'Solar PV: notify the grid operator before installation (föranmälan, installationsmedgivande); DC isolator and labels by the installer.', {}, [], SRC.pv);
  }
  for (const w of plan.warnings) if (w.code === 'no_panel') msg('error', 'no_panel', 'No consumer unit placed: run the suggestions or place one.', {}, []);
  // kitchen worktop spacing
  // load and main fuse
  if (load) {
    if (load.worst > load.mainFuse) msg('error', 'main_fuse', 'Estimated load {a} A on the busiest phase is above the main fuse {f} A.', { a: load.worst, f: load.mainFuse }, [], SRC.load);
    else if (load.worst > 0.8 * load.mainFuse) msg('warn', 'main_fuse_near', 'Estimated load {a} A is close to the main fuse {f} A.', { a: load.worst, f: load.mainFuse }, [], SRC.load);
    if (load.evA > 0 && project.settings.evLoadBalancing && load.evWithBalancingA < load.evA) msg('info', 'ev_balancing', 'EV charger: with load balancing about {a} A per phase is left for charging.', { a: load.evWithBalancingA }, [], SRC.load);
    if (load.evA > 0 && !project.settings.evLoadBalancing && load.totalA > load.mainFuse) msg('error', 'ev_fuse', 'EV charger without load balancing exceeds the main fuse.', {}, [], SRC.load);
    if (project.settings.phases !== 1 && load.imbalancePct > rules.placement.limits.phase_imbalance_pct) msg('info', 'imbalance', 'Phase loads differ by {p} %.', { p: load.imbalancePct }, []);
  }
  // dimensioning: capacity, loop impedance, short-circuit current, boxes
  out.push(...protection(project, plan, runs, rules));
  // data link length
  for (const d of runs.data) if (d.length > rules.placement.limits.data_link_m) msg('error', 'data_len', 'Data cable of {L} m is longer than 90 m.', { L: d.length }, [d.point], SRC.data);
  msg('info', 'legal', 'Planning basis only: fixed installation work must be done by a registered electrical installation company.', {}, [], 'Elsäkerhetslagen (2016:732)');
  return out;
}

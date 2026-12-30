// Checks on a plan. Each message: { level: error | warn | info, code, text, params, ids, source }.
// Texts are English keys with {placeholders} (translated in the UI). Checks warn; they never change the plan.
import { LIVING_ROOMS, isSwitch, canSwitch, POINT_TYPES, APPLIANCES } from '../core/types.js';
import { pointInPoly, area, outlineDistance, adjacent } from '../core/geom.js';
import { zoneFn, isWetFixture, footprintDistance, panelIn } from '../core/zones.js';
import { voltageDrop, mainFeedCable } from './runs.js';
import { ceilingOf } from '../core/model.js';
import { crossSection, isGenerator } from './circuits.js';
import { protection } from './protection.js';
import { safety } from './safety.js';

const SRC = {
  zones: 'SS 436 40 00 § 701',
  rcd: 'SS 436 40 00 § 411.3.3 (ed. 4)',
  ev: 'SS 436 40 00 § 722.531.2.3.4',
  own: 'SS 436 40 00 § 722.311 and § 712 (verify)',
  hob: 'Manuals of hobs (IKEA: 7400 W, 2 × 16 A or 1 × 32 A; Gorenje: 2 phases and neutral)',
  vd: 'SS 436 40 00 § 525 (4 % per ed. 2; verify)',
  load: 'SS 437 01 02 § 8 (simplified)',
  smoke: 'Boverket BFS 2024:7, ch. 2 § 34–35',
  count: 'SS 437 01 02 § 7 / Swedish practice',
  data: 'SS-EN 50173-1 (90 m permanent link)',
  worktop: 'Voltimum kök (≤ 1 m between worktop outlets)',
  feed: 'SS 436 40 00 § 411 / § 536 (selectivity); Hager: 300 mA type S only as installation protection',
  isolator: 'SS 436 40 00 § 537 (switching off for maintenance); manufacturer instructions',
  bonding: 'SS 436 40 00 § 411.3.1.2 and § 544.1',
  tt: 'SS 436 40 00 § 411.5 (TT system: fault protection by RCD)',
  pv: 'SS 436 40 00 § 712; notification forms of the grid operators',
  sauna: 'SS 436 40 00 § 703 (verify)',
  battery: 'Boverket BFS 2024:7; Storstockholms brandförsvar 2026',
  outlet: 'Socket outlets are rated 16 A',
};

/** Said in the checks and in the report: what a registered electrician still has to judge. */
export const NOT_CHECKED = 'Not checked by this app: the standard load calculation, the heating need per room (only an estimate per m²), selectivity for other makes of breakers than the table used, heating of cables during a short circuit, cables that run together while their outlet groups are heavily loaded at the same time, insulation around cables and high ambient temperature, the risk assessment for lightning and the lightning protection itself, the strings and cables of solar panels beyond their voltage, and the state of the existing installation. A registered electrician checks these before work starts.';

const NEXT_SIZE = [6, 10, 16, 25];
/** Main protective bonding conductor (mm² Cu): half the protective conductor of the supply, 6 to 25 mm². */
export const bondingSize = (mainFuse) => NEXT_SIZE.find((a) => a >= crossSection(mainFeedCable(mainFuse)) / 2);

/** Smoke alarms on one floor: at least one, the area, every bedroom, the distance to the walls. */
function smokeChecks(b, f, rules, msg) {
  const rooms = f.rooms.filter((r) => r.type !== 'outdoor');
  if (!rooms.length) return;
  const alarms = f.points.filter((p) => p.type === 'smoke');
  const floor = f.name;
  if (!alarms.length) { msg('warn', 'smoke', 'No smoke alarm on floor "{floor}".', { floor }, [], SRC.smoke); return; }
  const total = rooms.reduce((t, r) => t + area(r.poly), 0), each = rules.placement.counts.smoke_m2;
  if (alarms.length < Math.ceil(total / each - 1e-9)) msg('warn', 'smoke_area', 'Floor "{floor}": {n} smoke alarms for {m2} m²; one covers at most {each} m².', { floor, n: alarms.length, m2: Math.round(total), each }, alarms.map((p) => p.id), SRC.smoke);
  const roomOf = (p) => rooms.find((r) => pointInPoly(p, r.poly));
  // "outside the bedroom": in the bedroom, or in a room on the other side of one of its walls
  const beside = (r, q) => q && (q === r || adjacent(q.poly, r.poly));
  for (const r of rooms.filter((x) => x.type === 'bedroom')) {
    if (!alarms.some((p) => beside(r, roomOf(p)))) msg('warn', 'smoke_bedroom', 'No smoke alarm in or just outside the bedroom "{name}".', { name: r.name ?? r.type }, [r.id], SRC.smoke);
  }
  const min = rules.placement.clearances.smoke_from_wall;
  for (const p of alarms) {
    const r = roomOf(p);
    const d = r ? outlineDistance(p, r.poly) : min;
    if (d < min - 0.005) msg('info', 'smoke_wall', 'Smoke alarm in "{name}": {d} m from the wall; place it at least {min} m from walls.', { name: r.name ?? r.type, d: Math.round(d * 100) / 100, min }, [p.id], SRC.smoke);
  }
  // directly above a stair to another floor
  if (b.floors.length > 1) for (const x of f.fixtures.filter((q) => q.type === 'stairs')) {
    if (!alarms.some((p) => footprintDistance(x, p) < 1.5)) msg('info', 'smoke_stairs', 'Floor "{floor}": place a smoke alarm above the stairs to the other floor.', { floor }, [], SRC.smoke);
  }
}

/** Sensors, smart relays, thermostats and blinds: what they need, and what works them. */
function controlChecks(f, msg) {
  const by = (id) => f.points.filter((p) => isSwitch(p.type) && (p.controls ?? []).includes(id));
  const room = (p) => { const r = f.rooms.find((q) => q.id === p.roomId); return r?.name ?? r?.type ?? f.name; };
  const five = f.points.filter((p) => p.type === 'motion' || (p.smart && ['switch', 'switch2'].includes(p.type)));
  if (five.length) msg('info', 'neutral', '{n} sensors or smart relays on floor "{floor}" need neutral in their box: the plan has a conduit with five wires there. An existing switch box often has none.', { n: five.length, floor: f.name }, five.map((p) => p.id), 'Manuals of motion sensors and smart relays (Malmbergs, Plejd)');
  for (const p of f.points) {
    if (p.type === 'motion' && !(p.controls ?? []).some((id) => f.points.some((x) => x.id === id && canSwitch('motion', x.type)))) msg('warn', 'motion_idle', 'The motion sensor in "{name}" switches no light. Link it to one.', { name: room(p) }, [p.id]);
    if (p.type === 'blind' && !by(p.id).length) msg('info', 'blind_switch', 'The blind in "{name}" has no up/down switch on the plan: is it worked by a remote control?', { name: room(p) }, [p.id]);
    if (p.type === 'blind_switch' && (p.controls ?? []).length > 1) msg('info', 'blind_parallel', 'One up/down switch works {n} motors in "{name}": many motors may not be connected in parallel. Check the manual, or use a relay per motor.', { name: room(p), n: p.controls.length }, [p.id, ...p.controls], 'Manuals of blind motors (verify)');
  }
  for (const r of f.rooms) {
    const heat = f.points.filter((p) => p.roomId === r.id && p.appliance === 'floor_heating');
    if (heat.length && !f.points.some((p) => p.type === 'thermostat' && p.roomId === r.id)) msg('info', 'floor_thermostat', 'Floor heating in "{name}": place its thermostat, with a conduit for the sensor in the floor.', { name: r.name ?? r.type }, heat.map((p) => p.id), 'Manuals of floor heating');
  }
}

export function runChecks(project, plan, runs, load, rules) {
  const out = [];
  const msg = (level, code, text, params = {}, ids = [], source = '') => out.push({ level, code, text, params, ids, source });
  const s = project.settings;

  const typeOf = new Map(project.buildings.flatMap((b) => b.floors.flatMap((f) => f.points.map((p) => [p.id, p.type]))));
  for (const b of project.buildings) {
    for (const f of b.floors) {
      for (const room of f.rooms) {
        const pts = f.points.filter((p) => p.roomId === room.id);
        const name = room.name ?? room.type ?? '?';
        if (!room.type) msg('warn', 'room_type', 'Room "{name}" ({m2} m²) has no type, so nothing is suggested there. Choose its type.', { name, m2: Math.round(area(room.poly) * 10) / 10 }, [room.id]);
        // zones around every shower and bath, whatever the room is called; they end at the walls of the room
        const wet = f.fixtures.filter((x) => isWetFixture(x) && (x.roomId === room.id || pointInPoly(x, room.poly)));
        const zone = zoneFn(wet, rules);
        for (const p of pts) {
          if (p.outdoor) continue;
          const z = zone(p, p.h ?? ceilingOf(project, f));
          if (!z) continue;
          const ownType = POINT_TYPES[p.type]?.label ?? p.type;
          if (['outlet', 'worktop_outlet', 'appliance', 'window_outlet', 'cee', 'hob', 'data', 'tv', 'thermostat'].includes(p.type) || isSwitch(p.type))
            msg('error', 'zone', '{type} in bathroom zone {zone} in "{name}": not allowed.', { type: ownType, zone: z, name }, [p.id], SRC.zones);
          else if (['fixed', 'wall_light', 'ceiling', 'under_cabinet', 'blind'].includes(p.type)) msg('info', 'zone_ip', '{type} in zone {zone} in "{name}": needs IPX4 (IPX5 with water jets).', { type: ownType, zone: z, name }, [p.id], SRC.zones);
        }
        const panels = f.panels.filter((p) => panelIn(p, room, f.rooms));
        for (const p of panels) if (zone(p, p.h ?? 1.5)) msg('error', 'zone_panel', 'A panel stands in a bathroom zone in "{name}": not allowed. Move it to a dry room.', { name }, [p.id], SRC.zones);
        if (['bathroom', 'bathroom_laundry'].includes(room.type) && !wet.length)
          msg('warn', 'zone_unknown', 'No shower or bath is drawn in "{name}", so the bathroom zones are not checked. Draw it on the plan.', { name }, [room.id], SRC.zones);
        if (room.type === 'sauna') {
          const bad = [...pts.filter((p) => !p.outdoor && (isSwitch(p.type) || ['outlet', 'worktop_outlet', 'appliance', 'window_outlet', 'cee', 'data', 'tv'].includes(p.type))), ...panels];
          if (bad.length) msg('error', 'sauna', 'Outlets, switches or a panel in the sauna "{name}": place them outside. Inside only the heater, its control and heat-resistant lighting.', { name }, bad.map((p) => p.id), SRC.sauna);
        }
        if (room.type && !['outdoor', 'stairs'].includes(room.type) && area(room.poly) > 1.2) {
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
      controlChecks(f, msg);
      // points outside every room
      for (const p of f.points) {
        if (p.outdoor || p.island) continue;
        const inside = f.rooms.some((r) => pointInPoly({ x: p.x + Math.cos((p.angle ?? 0) * Math.PI / 180) * 0.05, y: p.y + Math.sin((p.angle ?? 0) * Math.PI / 180) * 0.05 }, r.poly));
        if (!inside && p.h != null) msg('warn', 'outside', '{type} is not inside a room.', { type: POINT_TYPES[p.type]?.label ?? p.type }, [p.id]);
      }
      smokeChecks(b, f, rules, msg);
    }
  }
  // circuits; the voltage drop of a sub-panel's feed counts for every group behind it
  const rho = rules.placement.protection.rho_hot;
  const runOf = (c) => runs.circuits.get(c.key) ?? runs.feeds.find((x) => x.key === c.key);
  for (const board of plan.boards) {
    const feedRun = board.fedBy && runOf(board.fedBy);
    const feedDrop = feedRun ? voltageDrop(board.fedBy, feedRun, rho) : 0;
    for (const c of board.circuits) {
      const A = crossSection(c.cable);
      if ((A <= 1.5 && c.prot > 16) || (A <= 2.5 && c.prot > 20)) msg('error', 'cable', 'Group {n}: {prot} A on {cable} is too much.', { n: c.numberLabel, prot: c.prot, cable: c.cable }, c.points);
      else if (A <= 1.5 && c.prot > 10) msg('warn', 'cable16', 'Group {n}: {prot} A on 1.5 mm² only for some installation methods; check with the electrician.', { n: c.numberLabel, prot: c.prot }, c.points);
      if (c.prot > 16) {
        const small = c.points.filter((id) => ['outlet', 'worktop_outlet', 'window_outlet', 'outdoor_outlet', 'appliance', 'cee'].includes(typeOf.get(id)));
        if (small.length) msg('error', 'outlet16', 'Group {n}: 16 A outlets behind a {prot} A breaker: they can overheat. Use at most 16 A.', { n: c.numberLabel, prot: c.prot }, small, SRC.outlet);
      }
      const maxLoad = c.prot * 230 * (c.poles === 3 ? 3 : 1);
      if (c.kind !== 'feed' && c.loadW * c.diversity > maxLoad) msg('warn', 'overload', 'Group {n} ({label}): estimated load {w} W is above {max} W.', { n: c.numberLabel, label: c.label, w: Math.round(c.loadW * c.diversity), max: maxLoad }, c.points);
      if (c.kind === 'general' && c.points.length > rules.placement.circuits.general.max_boxes) msg('warn', 'boxes', 'Group {n}: {k} boxes on one group.', { n: c.numberLabel, k: c.points.length }, c.points);
      const r = runOf(c);
      if (r) {
        const vd = voltageDrop(c, r, rho) + feedDrop;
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
        if (s.earthing === 'TT' && fd.rcd === 'none') msg('error', 'tt_feed', 'Group {n} (feed to {name}): no RCD in the main panel. In a TT system the breaker does not trip on an earth fault in this cable; choose the 300 mA type S RCD.', { n, name }, [c.subBoard.panel.id], SRC.tt);
        else if (fd.rcd === 'rcd30') msg('warn', 'feed_rcd30', 'Group {n} (feed to {name}): a 30 mA RCD before the 30 mA RCDs in the sub-panel is not selective: one fault switches off the whole building. Use 300 mA type S or none.', { n, name }, [c.subBoard.panel.id], SRC.feed);
        else if (fd.rcd === 'rcd300s') msg('info', 'feed_rcd300', 'Group {n} (feed to {name}): 300 mA type S RCD as installation protection; the 30 mA RCDs for people stay in the sub-panel.', { n, name }, [c.subBoard.panel.id], SRC.feed);
        else msg('info', 'feed_none', 'Group {n} (feed to {name}): no RCD in the main panel; the breaker gives fault protection (the electrician measures the loop impedance). 30 mA RCDs in the sub-panel.', { n, name }, [c.subBoard.panel.id], SRC.feed);
      }
      if (APPLIANCES[c.appliance]?.isolator) msg('info', 'isolator', 'Group {n} ({label}): a lockable safety switch beside the outdoor unit.', { n: c.numberLabel, label: c.label }, c.points, SRC.isolator);
      if (!c.appliance && c.rcdType?.startsWith('B')) msg('warn', 'own_group', 'Group {n} ({label}): an EV charger or inverter shares this group with other points. Give it a group of its own.', { n: c.numberLabel, label: c.label }, c.points, SRC.own);
      if (c.on) msg('info', 'two_phases', 'Group {n} ({label}): most hobs use two phases and neutral. The load estimate has it on {a} and {b}; connect it there, or as its manual says.', { n: c.numberLabel, label: c.label, a: c.on[0], b: c.on[1] }, c.points, SRC.hob);
      if (c.kind === 'ev') msg('info', 'ev', 'EV charger: type B RCD, or type A with 6 mA DC detection (often built into the charger).', {}, c.points, SRC.ev);
    }
    if (board.panel.kind === 'sub' && !board.fedBy) msg('warn', 'sub_feed', 'Sub-panel without a feed from the main panel.', {}, [board.panel.id]);
  }
  // earthing and bonding
  const main = plan.boards.find((b) => b.panel.kind === 'main');
  if (main && main.panel.status !== 'existing') msg('info', 'bonding', 'Main protective bonding (skyddsutjämning): connect incoming metal water, district-heating and gas pipes to the main earthing terminal with at least {A} mm² Cu (half the protective conductor of the supply).', { A: bondingSize(s.mainFuse) }, [main.panel.id], SRC.bonding);
  if (s.earthing === 'TT') {
    msg('info', 'tt_electrode', 'TT system: an earth electrode (jordtag) per building; the electrician measures its resistance (RA × IΔn ≤ 50 V). Everything before the first RCD in the panel needs double insulation or its own RCD.', {}, [], SRC.tt);
    for (const board of plan.boards) for (const c of board.circuits) if ((!c.rcd || c.rcd === 'none') && c.kind !== 'feed') msg('error', 'tt_rcd', 'Group {n} ({label}): without an RCD in a TT system; fault protection needs one.', { n: c.numberLabel, label: c.label }, c.points, SRC.tt);
  }
  // solar PV and battery
  if ((s.pvKw ?? 0) > 0) {
    const has = project.buildings.some((b) => b.floors.some((f) => f.points.some((p) => p.appliance === 'pv_inverter')));
    if (!has) msg('warn', 'pv_point', 'Solar PV of {kw} kW in the settings, but no inverter connection is placed.', { kw: s.pvKw }, [], SRC.pv);
    if (s.phases === 1 && s.pvKw > rules.placement.limits.pv_single_phase_kw) msg('warn', 'pv_phase', 'Solar PV of {kw} kW on a single-phase supply: grid operators usually advise at most {max} kW on one phase.', { kw: s.pvKw, max: rules.placement.limits.pv_single_phase_kw }, [], SRC.pv);
    msg('info', 'pv', 'Solar PV: notify the grid operator before installation (föranmälan, installationsmedgivande); DC isolator and labels by the installer.', {}, [], SRC.pv);
  }
  const generators = plan.boards.flatMap((b) => b.circuits).filter(isGenerator);
  if (generators.length) {
    const amps = Math.round(generators.reduce((t, c) => t + c.loadW / (c.poles === 3 ? 400 * Math.sqrt(3) : 230), 0) * 10) / 10;
    if (amps > s.mainFuse) msg('warn', 'pv_main_fuse', 'Inverters together give up to {a} A per phase, more than the main fuse {f} A: ask the grid operator, or limit the output.', { a: amps, f: s.mainFuse }, generators.flatMap((c) => c.points), SRC.pv);
    msg('info', 'generator_rcd', 'Inverter: an RCD in its circuit must be type B, unless the manufacturer states that the inverter cannot feed DC fault current.', {}, generators.flatMap((c) => c.points), SRC.pv);
  }
  if ((s.batteryKwh ?? 0) > rules.placement.limits.battery_fire_cell_kwh) msg('warn', 'battery_large', 'Home battery of {kwh} kWh: above {max} kWh it needs a fire compartment of its own with smoke ventilation.', { kwh: s.batteryKwh, max: rules.placement.limits.battery_fire_cell_kwh }, [], SRC.battery);
  for (const b of project.buildings) for (const f of b.floors) for (const p of f.points.filter((x) => x.appliance === 'battery')) {
    const room = f.rooms.find((r) => r.id === p.roomId);
    if (room && !['technical', 'garage', 'outbuilding', 'storage', 'laundry', 'outdoor'].includes(room.type)) msg('warn', 'battery_place', 'Home battery in "{name}": not in a living space or an escape route. The fire service prefers outdoors or a separate building; otherwise a technical room.', { name: room.name ?? room.type }, [p.id], SRC.battery);
  }
  // an outbuilding without its own panel: its cable in the ground is not planned
  for (const b of project.buildings) {
    if (plan.boards.some((x) => x.building === b)) continue;
    const ids = b.floors.flatMap((f) => f.points.filter((p) => plan.byPoint.has(p.id)).map((p) => p.id));
    if (ids.length) msg('warn', 'outbuilding_direct', '"{name}" has no sub-panel: its groups run from the main panel. The cables in the ground are not in this plan or the shopping list; place a sub-panel.', { name: b.name }, ids, SRC.feed);
  }
  for (const w of plan.warnings) if (w.code === 'no_panel') msg('error', 'no_panel', 'No consumer unit placed: place one, or run the suggestions; they need a hall, storage or technical room to put it in.', {}, []);
  // kitchen worktop spacing
  // load and main fuse
  if (load) {
    if (load.worst > load.mainFuse) msg('error', 'main_fuse', 'Estimated load {a} A on the busiest phase is above the main fuse {f} A.', { a: load.worst, f: load.mainFuse }, [], SRC.load);
    else if (load.worst > 0.8 * load.mainFuse) msg('warn', 'main_fuse_near', 'Estimated load {a} A is close to the main fuse {f} A.', { a: load.worst, f: load.mainFuse }, [], SRC.load);
    if (project.settings.ev && project.buildings.some((b) => b.floors.some((f) => f.points.length)) && !project.buildings.some((b) => b.floors.some((f) => f.points.some((p) => p.type === 'ev_charger')))) msg('warn', 'ev_missing', 'An EV charger is asked for in the settings, but there is none on the plan: no free wall of 0.6 m outside was found, or it was removed. Place it yourself.');
    if (load.evA > 0 && project.settings.evLoadBalancing && load.evWithBalancingA < load.evA) msg('info', 'ev_balancing', 'EV charger: with load balancing about {a} A per phase is left for charging.', { a: load.evWithBalancingA }, [], SRC.load);
    if (load.evA > 0 && !project.settings.evLoadBalancing && load.totalA > load.mainFuse) msg('error', 'ev_fuse', 'EV charger without load balancing exceeds the main fuse.', {}, [], SRC.load);
    if (project.settings.phases !== 1 && load.imbalancePct > rules.placement.limits.phase_imbalance_pct) msg('info', 'imbalance', 'Phase loads differ by {p} %.', { p: load.imbalancePct }, []);
  }
  // dimensioning: capacity, loop impedance, short-circuit current, boxes
  out.push(...protection(project, plan, runs, rules));
  // selectivity, surge, arc faults, heating, the DC side of solar panels, the existing installation
  out.push(...safety(project, plan, runs, load, rules));
  // data link length
  for (const d of runs.data) if (d.length > rules.placement.limits.data_link_m) msg('error', 'data_len', 'Data cable of {L} m is longer than 90 m.', { L: d.length }, [d.point], SRC.data);
  msg('info', 'not_checked', NOT_CHECKED, {}, [], '');
  msg('info', 'legal', 'Planning basis only: fixed installation work must be done by a registered electrical installation company.', {}, [], 'Elsäkerhetslagen (2016:732)');
  return out;
}

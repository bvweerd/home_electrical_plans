// Circuits (grupper): which points go together, protection, cable, RCD, phase, numbering, and the panel
// layout (modules). Deterministic: the same project gives the same circuits.
import { POINT_TYPES, APPLIANCES, WET_ROOMS, isLowVoltage, applianceFor } from '../core/types.js';
import { centroid, manhattan } from '../core/geom.js';

const NOT_POWERED = new Set(['data', 'ap', 'tv', 'meter']);

/** Points of a building with their floor; points on wall/ceiling with electrical supply only. */
function powered(building, settings) {
  const out = [];
  for (const floor of building.floors) {
    for (const p of floor.points) {
      if (NOT_POWERED.has(p.type) || isLowVoltage(p.type)) continue;
      if (p.type === 'smoke' && !(p.wired ?? settings.smokeWired)) continue;
      out.push({ p, floor });
    }
  }
  return out;
}

/** The appliance a point stands for; null for an outlet, a lamp and the like. */
const applianceKey = (p) => {
  const key = p.appliance ?? { hob: 'hob', ev_charger: 'ev', cee: 'cee' }[p.type];
  return key && APPLIANCES[key] ? key : null;
};

const loadOf = (p, phases = 3) => {
  if (Number.isFinite(p.load) && p.load > 0) return p.load;   // the watts given with the point (from a house design)
  const key = applianceKey(p);
  if (key) return (applianceFor(key, phases) ?? APPLIANCES[key]).W;
  return POINT_TYPES[p.type]?.load ?? 0;
};

/** Standard ratings (A) for breakers and fuses. */
export const RATINGS = [6, 10, 13, 16, 20, 25, 32];

/** Next standard RCD rating (A) that carries the fuse or breaker in front of it. */
export const rcdRating = (rules, upstream) => rules.placement.rcd.ratings_a.find((a) => a >= upstream) ?? rules.placement.rcd.ratings_a.at(-1);

/** Solar inverter or battery: the circuit carries generated power, not load. */
export const isGenerator = (c) => c.appliance === 'pv_inverter' || c.appliance === 'battery';

/** Demand (W) of a sub-panel: its groups with their diversity, an EV charger in full. */
const feedDemand = (sub) => (sub?.circuits ?? []).reduce((t, c) => t + c.loadW * c.diversity, 0);

/** Breaker and cable of an inverter from its output (W), for a cable in an insulated wall (the worst method). */
function generatorCircuit(rules, W, phases) {
  const I = phases === 3 ? W / (400 * Math.sqrt(3)) : W / 230;
  const prot = RATINGS.find((a) => a >= 16 && a >= I) ?? RATINGS.at(-1);
  const tab = rules.placement.protection.capacity[phases === 3 ? '3' : '2'].A1;
  const A = Object.keys(tab).map(Number).sort((a, b) => a - b).find((k) => k >= 2.5 && k !== 4 && tab[k] >= prot);
  return { prot, cable: `${phases === 3 ? 5 : 3}G${A}` };
}

/**
 * A group chosen by the user, dimensioned for what is on it: the poles, breaker and cable of its heaviest appliance
 * and the RCD type of an EV charger or inverter. Alone in its group, an appliance is planned as in an automatic one.
 */
function fitCustom(c, items, phases, settings, rules) {
  const keys = items.map((x) => applianceKey(x.p));
  let A = crossSection(c.cable);
  for (const key of keys.filter(Boolean)) {
    const fits = applianceFor(key, phases), ap = fits ?? APPLIANCES[key];
    const kW = key === 'pv_inverter' ? settings.pvKw : key === 'battery' ? settings.batteryKw : 0;
    const { prot, cable } = kW > 0 ? generatorCircuit(rules, kW * 1000, ap.phases) : ap;
    if (!fits) c.needsThreePhase = true;
    if (ap.phases === 3) c.poles = 3;
    c.prot = Math.max(c.prot, prot);
    A = Math.max(A, crossSection(cable));
    if (isGenerator({ appliance: key })) { c.rcd = 'RCBO'; c.rcdType = 'B'; }
    else if (key === 'ev' && c.rcdType !== 'B') { c.rcd = 'RCBO'; c.rcdType = 'B or A + 6 mA DC'; }
    if (kW > 0 && items.length === 1) c.loadW = c.peakW = kW * 1000;
  }
  c.cable = `${c.poles === 3 ? 5 : 3}G${A}`;
  if (keys[0] && keys.every((k) => k === keys[0])) { c.appliance = keys[0]; if (keys[0] === 'ev') c.kind = 'ev'; }
}

/**
 * The feed to a sub-panel as set on its building (building.feed), with defaults:
 *   phases  'auto' (3-phase when the sub-panel has 3-phase groups or more than 3 kW demand) | 1 | 3
 *   prot    breaker in the main panel: the largest rating below the main fuse (selectivity), at most 20 A
 *           (3-phase) or 16 A (1-phase)
 *   rcd     'none' (fault protection by the breaker; 30 mA RCDs in the sub-panel; default in a TN system) |
 *           'rcd300s' (300 mA type S, selective; default in a TT system, where a breaker does not trip on an
 *           earth fault) | 'rcd30' (30 mA: not selective)
 */
export function feedSettings(building, settings, sub = null) {
  const f = building.feed ?? {};
  let phases = settings.phases === 1 ? 1 : f.phases === 1 || f.phases === 3 ? f.phases : null;
  if (phases == null) {
    const three = sub?.circuits.some((c) => c.poles === 3);
    const demand = feedDemand(sub);
    phases = three || demand > 3000 ? 3 : 1;
  }
  const cap = phases === 3 ? 20 : 16;
  const below = RATINGS.filter((a) => a < settings.mainFuse && a <= cap);
  const prot = f.prot ?? below[below.length - 1] ?? 10;
  const cable = f.cable ?? (phases === 3 ? '5G10' : '3G6');
  return { phases, auto: f.phases == null || f.phases === 'auto', prot, cable, rcd: f.rcd ?? (settings.earthing === 'TT' ? 'rcd300s' : 'none'), ground: phases === 3 ? `N1XE-U ${cable}` : `N1XV-U ${cable}` };
}

/** @returns {any} */
function newCircuit(kind, label, cfg, extra = {}) {
  const diversity = cfg.diversity ?? 0.3;
  return {
    key: '', kind, label, points: [], rooms: [], prot: cfg.prot ?? 10, curve: cfg.curve ?? 'C', poles: cfg.poles ?? 1,
    cable: cfg.cable ?? '3G1.5', rcd: null, rcdType: 'A', phase: null, loadW: 0, demandW: 0, diversity, base: diversity, wantW: 0, firmW: 0, ...extra,
  };
}

/**
 * Plan the circuits of the whole project. Returns { boards: [...], byPoint: Map(pointId → circuit), warnings }.
 * A board = { panel, building, floor, circuits, rcds, modules, size, feeds }.
 */
export function planCircuits(project, rules) {
  const s = project.settings;
  const R = rules.placement.circuits;
  const boards = [];
  const byPoint = new Map();
  const warnings = [];
  const mainBuilding = project.buildings.find((b) => b.kind === 'main') ?? project.buildings[0];
  const findPanel = (b, kind) => {
    for (const f of b.floors) { const p = f.panels.find((x) => x.kind === kind); if (p) return { panel: p, floor: f }; }
    return null;
  };
  const main = findPanel(mainBuilding, 'main');

  for (const b of project.buildings) {
    const own = findPanel(b, b === mainBuilding ? 'main' : 'sub');
    const target = own ?? (b === mainBuilding ? null : main);
    if (!target) { warnings.push({ code: 'no_panel', building: b.id }); continue; }
    let board = boards.find((x) => x.panel === target.panel);
    if (!board) {
      // a sub-panel runs on the phases of its feed (a 1-phase feed: single-phase appliances only)
      const feedPh = own && b !== mainBuilding && b.feed?.phases === 1 ? 1 : s.phases === 1 ? 1 : 3;
      board = { panel: target.panel, building: own ? b : mainBuilding, floor: target.floor, circuits: [], rcds: [], feeds: [], phases: feedPh };
      boards.push(board);
    }
    const PH = board.phases;
    const pts = powered(b, s);
    const roomOf = (p, floor) => floor.rooms.find((r) => r.id === (p.forRoomId ?? p.roomId));
    const used = new Set();
    const push = (c) => { board.circuits.push(c); for (const id of c.points) byPoint.set(id, c); return c; };
    const take = (c, { p, floor }) => {
      c.points.push(p.id); used.add(p.id);
      const W = loadOf(p, PH);
      // heating, and every appliance in a group chosen by the user, keeps its own diversity
      const ap = APPLIANCES[applianceKey(p)], own = ap && (ap.heating || c.kind === 'custom') ? ap.diversity : c.base;
      c.loadW += W;
      c.wantW += W * own;
      if (own !== c.base || c.diversity !== c.base) c.diversity = c.loadW > 0 ? c.wantW / c.loadW : c.base;
      // on at the same time as the rest of the house: not reduced by the simultaneity factor (load.js)
      if (ap?.heating || (p.type === 'ev_charger' && c.kind === 'custom')) c.firmW += W * own;
      c.peakW = Math.max(c.peakW ?? 0, W);
      const r = roomOf(p, floor);
      if (r?.type === 'bedroom') c.bedroom = true;
      const name = r?.name ?? r?.type ?? (p.outdoor ? 'Outdoor' : '');
      if (name && !c.rooms.includes(name)) c.rooms.push(name);
    };

    // user-chosen groups first (point.circuit = a name)
    const custom = new Map();
    for (const x of pts) if (x.p.circuit) {
      if (!custom.has(x.p.circuit)) custom.set(x.p.circuit, push(newCircuit('custom', x.p.circuit, R.general, { userKey: x.p.circuit })));
      take(custom.get(x.p.circuit), x);
    }
    for (const [name, c] of custom) fitCustom(c, pts.filter((x) => x.p.circuit === name), PH, s, rules);
    const free = () => pts.filter((x) => !used.has(x.p.id));

    // dedicated appliances
    for (const x of free()) {
      const a = x.p.appliance && APPLIANCES[x.p.appliance];
      if (!a?.dedicated && !['hob', 'cee', 'ev_charger'].includes(x.p.type)) continue;
      const akey = x.p.appliance ?? (x.p.type === 'ev_charger' ? 'ev' : x.p.type);
      // on a single-phase supply 3-phase appliances get their single-phase variant; none → stays 3-phase (error)
      const single = applianceFor(akey, PH);
      const ap = single ?? APPLIANCES[akey];
      const c = newCircuit('dedicated', ap.label, { prot: ap.prot, poles: ap.phases === 3 ? 3 : 1, cable: ap.cable, diversity: ap.diversity }, { appliance: akey, needsThreePhase: !single });
      // an inverter from the settings: its own power; DC fault current needs a type B RCD, never a shared type A
      const kW = akey === 'pv_inverter' ? s.pvKw : akey === 'battery' ? s.batteryKw : 0;
      if (akey === 'pv_inverter' || akey === 'battery') {
        if (kW > 0) Object.assign(c, generatorCircuit(rules, kW * 1000, c.poles));
        c.rcd = 'RCBO'; c.rcdType = 'B';
      }
      if (x.p.type === 'ev_charger') { c.rcd = 'RCBO'; c.rcdType = 'B or A + 6 mA DC'; c.kind = 'ev'; }
      take(c, x); push(c);
      if (kW > 0) c.loadW = c.peakW = kW * 1000;
    }
    // window outlets
    const win = free().filter((x) => x.p.type === 'window_outlet');
    if (win.length) { const c = newCircuit('window', 'Window outlets', { ...R.window, diversity: 1 }); win.forEach((x) => take(c, x)); push(c); }
    // outdoor
    const outd = free().filter((x) => x.p.outdoor);
    if (outd.length) { const c = newCircuit('outdoor', 'Outdoor', { ...R.outdoor, diversity: 0.5 }); c.rcd = 'RCBO'; outd.forEach((x) => take(c, x)); push(c); }
    // worktop: two circuits, alternating
    const wt = free().filter((x) => x.p.type === 'worktop_outlet');
    if (wt.length) {
      const n = Math.min(R.worktop.count, wt.length);
      const cs = Array.from({ length: n }, (_, i) => push(newCircuit('worktop', `Worktop ${i + 1}`, { ...R.worktop, diversity: 0.4 })));
      wt.forEach((x, i) => take(cs[i % n], x));
      for (const c of cs) for (const id of c.points) byPoint.set(id, c);
    }
    // wet rooms, then the rest per room, nearest rooms first
    const general = (list, kind, label) => {
      const byRoom = new Map();
      for (const x of list) {
        const r = roomOf(x.p, x.floor);
        const k = `${x.floor.id}:${r?.id ?? 'none'}`;
        if (!byRoom.has(k)) byRoom.set(k, { r, floor: x.floor, items: [] });
        byRoom.get(k).items.push(x);
      }
      const pos = target.panel;
      const order = [...byRoom.values()].sort((a, b2) => (a.floor.level - b2.floor.level) ||
        (a.r ? manhattan(centroid(a.r.poly), pos) : 99) - (b2.r ? manhattan(centroid(b2.r.poly), pos) : 99));
      let cur = null;
      for (const g of order) {
        const load = g.items.reduce((t, x) => t + loadOf(x.p, PH), 0);
        if (!cur || cur.points.length + g.items.length > R.general.max_boxes || cur.loadW + load > R.general.max_load_w) {
          cur = push(newCircuit(kind, label, R.general));
        }
        for (const x of g.items) {
          if (cur.points.length >= R.general.max_boxes) cur = push(newCircuit(kind, label, R.general));
          take(cur, x);
        }
      }
    };
    general(free().filter((x) => WET_ROOMS.has(roomOf(x.p, x.floor)?.type)), 'wet', 'Wet rooms');
    general(free(), 'general', 'Lighting and outlets');
    for (const c of board.circuits) for (const id of c.points) byPoint.set(id, c);

    // media cabinet
    if (b === board.building && b.floors.some((f) => f.panels.some((p) => p.kind === 'media'))) {
      // the cabinet itself is the end point of the group (runs.js locates panels as well as points)
      const media = b.floors.flatMap((f) => f.panels).find((p) => p.kind === 'media');
      push(newCircuit('dedicated', 'Media cabinet', { prot: 10, cable: '3G1.5', diversity: 1 }, { appliance: 'media', loadW: APPLIANCES.media.W, points: [media.id] }));
    }
  }

  // feeds from the main board to sub-panels
  const mainBoard = boards.find((x) => x.panel.kind === 'main');
  for (const sub of boards.filter((x) => x.panel.kind === 'sub')) {
    if (!mainBoard) break;
    const fs = feedSettings(sub.building, s, sub);
    sub.phases = fs.phases;
    const c = newCircuit('feed', 'Feed to sub-panel', { prot: fs.prot, poles: fs.phases === 3 ? 3 : 1, cable: fs.cable });
    c.feed = fs;
    c.rcd = fs.rcd === 'rcd300s' ? '300 mA S' : fs.rcd === 'rcd30' ? '30 mA' : 'none (RCDs in the sub-panel)';
    c.rcdType = fs.rcd === 'rcd300s' ? 'A S' : 'A';
    c.loadW = sub.circuits.reduce((t, x) => t + x.loadW, 0);
    c.diversity = c.loadW > 0 ? feedDemand(sub) / c.loadW : 0;
    c.rooms = [sub.building.name];
    c.subBoard = sub;
    mainBoard.circuits.push(c);
    sub.fedBy = c;
  }

  // sub-panels first: the design current of a feed is that of the busiest phase behind it
  for (const board of [...boards].sort((a, b) => Number(a.panel.kind === 'main') - Number(b.panel.kind === 'main'))) finishBoard(board, project, rules);
  return { boards, byPoint, warnings };
}

// Stable keys for overrides: by purpose and rooms, numbered only when the same purpose repeats.
const baseKey = (c) => (c.userKey ? `custom:${c.userKey}` : `${c.kind}:${c.appliance ?? ''}:${c.rooms.join('+')}`);

/** Overrides, RCDs, phases, numbering, modules. */
function finishBoard(board, project, rules) {
  const s = project.settings;
  const ov = project.overrides ?? {};
  const seen = new Map();
  board.circuits.forEach((c, i) => {
    const base = baseKey(c);
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    c.key = n === 1 ? base : `${base}#${n}`;
    // overrides of older projects were keyed with the position: "<base>:<index>"
    const o = ov[c.key] ?? ov[`${base}:${i}`];
    c.override = o ?? null;
    if (o) for (const k of ['prot', 'curve', 'cable', 'label']) if (o[k] != null) c[k] = o[k];
    c.demandW = Math.round(c.loadW * c.diversity);
  });
  const P = board.panel;
  // RCDs: an RCBO per group where the rules or the user say so; the rest spread over grouped RCDs
  const rcboFor = new Set(rules.placement.rcd.rcbo_for);
  const rest = [];
  // arc-fault detection for bedrooms, where asked for: an RCBO with AFDD, unless the user chose another RCD for the group
  const arc = (c, o) => s.afdd && c.bedroom && c.poles !== 3 && c.rcdType === 'A' && c.curve === 'C' && (o.rcd == null || o.rcd === 'RCBO') && rules.placement.safety.afdd.ratings.includes(c.prot);
  for (const c of board.circuits) {
    const o = c.override ?? {};
    c.afdd = false;
    if (c.kind === 'feed') continue;
    if (arc(c, o)) { c.afdd = true; c.rcd = 'RCBO'; continue; }
    if (o.rcd === 'none') { c.rcd = 'none'; continue; }
    if (o.rcd === 'RCBO' || (o.rcd == null && (c.rcd === 'RCBO' || rcboFor.has(c.kind) || rcboFor.has(c.appliance) || s.rcdStrategy === 'rcbo'))) { c.rcd = 'RCBO'; continue; }
    c.rcd = null;
    rest.push(c);
  }
  const fixedMax = Math.max(0, ...rest.map((c) => Number((/^JFB(\d{1,2})$/.exec(c.override?.rcd ?? '') ?? [])[1] ?? 0)));
  const auto = rest.length ? Math.max(rest.length >= 2 ? 2 : 1, Math.ceil(rest.length / 9)) : 0;
  const nR = Math.max(P.rcdCount ?? auto, fixedMax, rest.length ? 1 : 0);
  board.rcdsAuto = auto;
  board.rcds = Array.from({ length: nR }, (_, i) => ({ id: `JFB${i + 1}`, rating: rcdRating(rules, board.fedBy ? board.fedBy.prot : s.mainFuse), ma: rules.placement.rcd.max_ma, type: 'A', poles: 4, circuits: [], demandW: 0 }));
  const put = (r, c) => { r.circuits.push(c); r.demandW += c.demandW; c.rcd = r.id; };
  for (const c of rest) { const m = /^JFB(\d{1,2})$/.exec(c.override?.rcd ?? ''); if (m) put(board.rcds[Number(m[1]) - 1], c); }
  // spread: big loads first to the least loaded RCD; wet rooms and kitchen split over RCDs
  for (const c of rest.filter((x) => !x.rcd).sort((a, b) => b.demandW - a.demandW || a.key.localeCompare(b.key))) {
    put(board.rcds.slice().sort((a, b) => a.demandW - b.demandW || a.circuits.length - b.circuits.length)[0], c);
  }
  // phases: user-chosen first, then the biggest loads to the least loaded phase
  // (weighed as in the load estimate: heating in full, the rest with the simultaneity factor)
  const ph = { L1: 0, L2: 0, L3: 0 }, weight = { L1: 0, L2: 0, L3: 0 };
  const together = rules.placement.limits.simultaneity ?? 1;
  const weigh = (c) => { const firm = Math.min(c.firmW, c.demandW); return firm + (c.demandW - firm) * together; };
  const load = (c, k, share = 1) => { ph[k] += c.demandW * share; weight[k] += weigh(c) * share; };
  const single = board.phases === 1;
  for (const c of board.circuits) {
    c.phaseFixed = true;
    c.on = null;
    if (c.poles === 3 && !single && APPLIANCES[c.appliance]?.uses === 2) { c.phase = 'L1-L3'; continue; }
    if (c.poles === 3 && !single) { c.phase = 'L1-L3'; for (const k in ph) load(c, k, 1 / 3); }
    else if (single) { c.phase = 'L1'; load(c, 'L1'); }
    else if (['L1', 'L2', 'L3'].includes(c.override?.phase)) { c.phase = c.override.phase; load(c, c.phase); }
    else c.phaseFixed = false;
  }
  // a hob takes two of its three phases: the least loaded ones
  for (const c of board.circuits.filter((x) => x.phase === 'L1-L3' && !single && APPLIANCES[x.appliance]?.uses === 2)) {
    c.on = Object.keys(weight).sort((a, b) => weight[a] - weight[b]).slice(0, 2).sort();
    for (const k of c.on) load(c, k, 1 / 2);
  }
  for (const c of board.circuits.filter((x) => !x.phaseFixed).sort((a, b) => weigh(b) - weigh(a) || a.key.localeCompare(b.key))) {
    c.phase = Object.keys(weight).sort((a, b) => weight[a] - weight[b])[0];
    load(c, c.phase);
  }
  board.phaseW = ph;
  // order: per RCD, then RCBOs, then the rest and the feeds; within a block the user's order, else poles/kind
  const block = (list) => list.map((c, i) => ({ c, i })).sort((a, b) => (a.c.override?.order ?? a.i) - (b.c.override?.order ?? b.i) || a.i - b.i).map((x) => x.c);
  const blocks = [
    ...board.rcds.map((r) => block(r.circuits.sort((a, b) => a.poles - b.poles || a.kind.localeCompare(b.kind)))),
    block(board.circuits.filter((c) => c.rcd === 'RCBO')),
    block(board.circuits.filter((c) => c.rcd !== 'RCBO' && !board.rcds.some((r) => r.id === c.rcd))),
  ];
  board.blocks = blocks;
  const order = blocks.flat();
  let n = 1;
  for (const c of order) {
    c.number = n;
    c.numberLabel = c.poles === 3 ? `${n}–${n + 2}` : `${n}`;
    n += c.poles === 3 ? 3 : 1;
  }
  board.circuits = order;
  // modules: main switch, SPD, RCDs, MCBs, RCBOs (1P+N = 2; 3-phase RCBO = 4-pole RCD + 3-pole MCB), timer,
  // and an RCD for a sub-panel feed
  let mod = 4; // main switch 3P+N
  const items = [{ what: 'main_switch', modules: 4 }];
  // surge protection: type 1+2 where lightning can come in directly; also in a sub-panel in another building
  board.spd = P.kind === 'main' ? (rules.placement.panel.spd ? (s.lightningRod || s.overheadSupply ? 'type12' : 'type2') : null) : rules.placement.panel.spd_sub ? 'type2' : null;
  if (board.spd) { const m = board.phases === 1 ? 2 : 4; mod += m; items.push({ what: 'spd', modules: m }); }
  for (const r of board.rcds) { mod += 4; items.push({ what: 'rcd', modules: 4, ref: r.id }); }
  for (const c of board.circuits) {
    if (c.kind === 'feed' && c.feed?.rcd !== 'none') { mod += 4; items.push({ what: 'rcd_feed', modules: 4, ref: c.key }); }
    // no combined device: a 4-pole RCD beside the breaker (3-phase groups and type B)
    const m = c.afdd ? rules.placement.safety.afdd.modules : c.rcd === 'RCBO' ? (c.poles === 3 ? 7 : c.rcdType === 'B' ? 5 : 2) : c.poles === 3 ? 3 : 1;
    mod += m; items.push({ what: c.rcd === 'RCBO' ? 'rcbo' : 'mcb', modules: m, ref: c.key });
  }
  if (P.kind === 'main' && s.windowControl === 'timer' && board.circuits.some((c) => c.kind === 'window')) {
    mod += 3; items.push({ what: 'timer', modules: 3 });
  }
  const spare = Math.ceil(mod * rules.placement.panel.spare_share) + rules.placement.panel.spare_circuits;
  const need = mod + spare;
  const sizes = [12, 18, 24, 36, 48, 54, 72, 96];
  board.modulesUsed = mod;
  board.modulesSpare = spare;
  board.sizeAuto = sizes.find((x) => x >= need) ?? need;
  board.size = P.modules && P.modules >= mod ? P.modules : board.sizeAuto;
  board.layout = items;
}

/** Cross-section in mm² of a cable designation like "3G1.5". */
export const crossSection = (cable) => parseFloat(String(cable).split('G')[1] ?? '1.5');

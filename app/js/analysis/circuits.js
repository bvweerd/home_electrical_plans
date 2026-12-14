// Circuits (grupper): which points go together, protection, cable, RCD, phase, numbering, and the panel
// layout (modules). Deterministic: the same project gives the same circuits.
import { POINT_TYPES, APPLIANCES, WET_ROOMS, isLowVoltage } from '../core/types.js';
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

const loadOf = (p) => {
  if (p.appliance && APPLIANCES[p.appliance]) return APPLIANCES[p.appliance].W;
  return POINT_TYPES[p.type]?.load ?? 0;
};

function newCircuit(kind, label, cfg, extra = {}) {
  return {
    key: '', kind, label, points: [], rooms: [], prot: cfg.prot ?? 10, curve: cfg.curve ?? 'C', poles: cfg.poles ?? 1,
    cable: cfg.cable ?? '3G1.5', rcd: null, rcdType: 'A', phase: null, loadW: 0, demandW: 0, diversity: cfg.diversity ?? 0.3, ...extra,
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
      board = { panel: target.panel, building: own ? b : mainBuilding, floor: target.floor, circuits: [], rcds: [], feeds: [] };
      boards.push(board);
    }
    const pts = powered(b, s);
    const roomOf = (p, floor) => floor.rooms.find((r) => r.id === (p.forRoomId ?? p.roomId));
    const used = new Set();
    const push = (c) => { board.circuits.push(c); for (const id of c.points) byPoint.set(id, c); return c; };
    const take = (c, { p, floor }) => {
      c.points.push(p.id); used.add(p.id);
      c.loadW += loadOf(p);
      const r = roomOf(p, floor);
      const name = r?.name ?? r?.type ?? (p.outdoor ? 'Outdoor' : '');
      if (name && !c.rooms.includes(name)) c.rooms.push(name);
    };

    // user-chosen groups first (point.circuit = a name)
    const custom = new Map();
    for (const x of pts) if (x.p.circuit) {
      if (!custom.has(x.p.circuit)) custom.set(x.p.circuit, push(newCircuit('custom', x.p.circuit, R.general, { userKey: x.p.circuit })));
      take(custom.get(x.p.circuit), x);
    }
    const free = () => pts.filter((x) => !used.has(x.p.id));

    // dedicated appliances
    for (const x of free()) {
      const a = x.p.appliance && APPLIANCES[x.p.appliance];
      if (!a?.dedicated && !['hob', 'cee', 'ev_charger'].includes(x.p.type)) continue;
      const ap = a ?? APPLIANCES[x.p.type === 'ev_charger' ? 'ev' : x.p.type];
      const c = newCircuit('dedicated', ap.label, { prot: ap.prot, poles: ap.phases === 3 ? 3 : 1, cable: ap.cable, diversity: ap.diversity }, { appliance: x.p.appliance ?? x.p.type });
      if (x.p.type === 'ev_charger') { c.rcd = 'RCBO'; c.rcdType = 'B or A + 6 mA DC'; c.kind = 'ev'; }
      take(c, x); push(c);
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
        const load = g.items.reduce((t, x) => t + loadOf(x.p), 0);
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
    const c = newCircuit('feed', 'Feed to sub-panel', { prot: R.sub_panel.prot, poles: 3, cable: R.sub_panel.cable, diversity: 0.5 });
    c.rcd = 'none (RCDs in the sub-panel)';
    c.loadW = sub.circuits.reduce((t, x) => t + x.loadW, 0);
    c.rooms = [sub.building.name];
    c.subBoard = sub;
    mainBoard.circuits.push(c);
    sub.fedBy = c;
  }

  for (const board of boards) finishBoard(board, project, rules);
  return { boards, byPoint, warnings };
}

const keyOf = (c, i) => c.userKey ? `custom:${c.userKey}` : `${c.kind}:${c.appliance ?? ''}:${c.rooms.join('+')}:${i}`;

/** Overrides, RCDs, phases, numbering, modules. */
function finishBoard(board, project, rules) {
  const s = project.settings;
  const ov = project.overrides ?? {};
  board.circuits.forEach((c, i) => {
    c.key = keyOf(c, i);
    const o = ov[c.key];
    if (o) for (const k of ['prot', 'curve', 'cable', 'rcd', 'poles', 'label']) if (o[k] != null) c[k] = o[k];
    c.demandW = Math.round(c.loadW * c.diversity);
  });
  // RCDs: grouped (≥ 2 RCDs for the rest) or an RCBO per circuit
  const rcboKinds = new Set(rules.placement.rcd.rcbo_for.map((k) => (k === 'sub_panel' ? 'feed' : k)));
  const rest = [];
  for (const c of board.circuits) {
    if (c.kind === 'feed') { c.rcd = c.rcd ?? 'none (RCDs in the sub-panel)'; continue; }
    if (c.rcd === 'RCBO' || rcboKinds.has(c.kind) || s.rcdStrategy === 'rcbo') { c.rcd = 'RCBO'; continue; }
    if (c.rcd && c.rcd.startsWith('none')) continue;
    rest.push(c);
  }
  const nR = rest.length ? Math.max(rest.length >= 2 ? 2 : 1, Math.ceil(rest.length / 9)) : 0;
  board.rcds = Array.from({ length: nR }, (_, i) => ({ id: `JFB${i + 1}`, rating: rules.placement.rcd.rcd_rating_a, ma: rules.placement.rcd.max_ma, type: 'A', poles: 4, circuits: [], demandW: 0 }));
  // spread: big loads first to the least loaded RCD; wet rooms and kitchen split over RCDs
  for (const c of rest.slice().sort((a, b) => b.demandW - a.demandW || a.key.localeCompare(b.key))) {
    const r = board.rcds.slice().sort((a, b) => a.demandW - b.demandW || a.circuits.length - b.circuits.length)[0];
    r.circuits.push(c); r.demandW += c.demandW; c.rcd = r.id;
  }
  // phases
  const ph = { L1: 0, L2: 0, L3: 0 };
  for (const c of board.circuits.slice().sort((a, b) => b.demandW - a.demandW || a.key.localeCompare(b.key))) {
    if (c.poles === 3) { c.phase = 'L1-L3'; for (const k in ph) ph[k] += c.demandW / 3; continue; }
    if (s.phases === 1) { c.phase = 'L1'; ph.L1 += c.demandW; continue; }
    const k = Object.keys(ph).sort((a, b) => ph[a] - ph[b])[0];
    c.phase = k; ph[k] += c.demandW;
  }
  board.phaseW = ph;
  // order: per RCD, then RCBOs, then feeds; number by group, 3-pole groups take three numbers ("7–9")
  const order = [...board.rcds.flatMap((r) => r.circuits.sort((a, b) => a.poles - b.poles || a.kind.localeCompare(b.kind))),
    ...board.circuits.filter((c) => c.rcd === 'RCBO'), ...board.circuits.filter((c) => c.kind === 'feed')];
  for (const c of board.circuits) if (!order.includes(c)) order.push(c);
  let n = 1;
  for (const c of order) {
    c.number = n;
    c.numberLabel = c.poles === 3 ? `${n}–${n + 2}` : `${n}`;
    n += c.poles === 3 ? 3 : 1;
  }
  board.circuits = order;
  // modules: main switch, SPD, RCDs, MCBs, RCBOs (1P+N = 2; 3-phase RCBO = 4-pole RCD + 3-pole MCB), timer
  let mod = 4; // main switch 3P+N
  const items = [{ what: 'main_switch', modules: 4 }];
  if (board.panel.kind === 'main' && rules.placement.panel.spd) { mod += 4; items.push({ what: 'spd', modules: 4 }); }
  for (const r of board.rcds) { mod += 4; items.push({ what: 'rcd', modules: 4, ref: r.id }); }
  for (const c of board.circuits) {
    const m = c.rcd === 'RCBO' ? (c.poles === 3 ? 7 : 2) : c.poles === 3 ? 3 : 1;
    mod += m; items.push({ what: c.rcd === 'RCBO' ? 'rcbo' : 'mcb', modules: m, ref: c.key });
  }
  if (board.panel.kind === 'main' && s.windowControl === 'timer' && board.circuits.some((c) => c.kind === 'window')) {
    mod += 3; items.push({ what: 'timer', modules: 3 });
  }
  const spare = Math.ceil(mod * rules.placement.panel.spare_share) + rules.placement.panel.spare_circuits;
  const need = mod + spare;
  const sizes = [12, 18, 24, 36, 48, 54, 72, 96];
  board.modulesUsed = mod;
  board.modulesSpare = spare;
  board.size = sizes.find((x) => x >= need) ?? need;
  board.layout = items;
}

/** Cross-section in mm² of a cable designation like "3G1.5". */
export const crossSection = (cable) => parseFloat(String(cable).split('G')[1] ?? '1.5');
export const cores = (cable) => parseInt(String(cable).split('G')[0], 10) || 3;

// Cable runs and lengths. Swedish timber-frame practice: from the panel up into the ceiling/attic, along the
// ceiling, down in the wall to the box. Two wiring methods:
//   loop      box to box (genomgående): the circuit is a chain, nearest box first
//   junction  a junction box (kopplingsdosa) in the ceiling of each room, star to the boxes in the room
// Data: star from the media cabinet, one conduit per data box.
import { manhattan, centroid, pointInPoly } from '../core/geom.js';
import { ceilingOf } from '../core/model.js';
import { isLowVoltage, isSwitch, POINT_TYPES } from '../core/types.js';
import { crossSection } from './circuits.js';

/** From floor to floor (m): the ceiling height and the structure between. */
export const FLOOR_HEIGHT = 2.7;

/** 3D-ish position of a point/panel: site coordinates (building offset) + floor elevation + height. */
function pos(project, building, floor, o) {
  const H = ceilingOf(project, floor);
  const h = o.h == null ? H : o.h;
  return { x: o.x + (building.offset?.x ?? 0), y: o.y + (building.offset?.y ?? 0), z: floor.level * FLOOR_HEIGHT + h, zc: floor.level * FLOOR_HEIGHT + H, room: o.roomId ?? null, level: floor.level, h, id: o.id ?? null, wallId: o.wallId ?? null, ceiling: o.h == null, ox: building.offset?.x ?? 0, oy: building.offset?.y ?? 0, fid: floor.id, bid: building.id };
}

/** How a run between two boxes goes: 'wall' (in the wall at box height), 'ceiling' (up, across, down) or 'floor' (to another storey). */
export function routeKind(a, b) {
  if (a.level !== b.level) return 'floor';
  if (a.room && a.room === b.room && a.h < 1.4 && b.h < 1.4) return 'wall';
  return 'ceiling';
}

/** Route cost between two boxes: in the wall when both are low in the same room, otherwise via the ceiling. */
export function routeLength(a, b) {
  const m = manhattan(a, b);
  if (a.level === b.level && a.room && a.room === b.room && a.h < 1.4 && b.h < 1.4) return m + Math.abs(a.z - b.z);
  if (a.level === b.level) return (a.zc - a.z) + m + (b.zc - b.z);
  return (a.zc - a.z) + m + Math.abs(a.zc - b.zc) + (b.zc - b.z);
}

/** Key of a run between two boxes in floor.routes (the user's drawn routes). */
export const segKey = (from, to) => `${from}>${to}`;

/**
 * A route the user drew between boxes A and B (edit.via in floor coordinates): its plan path in site
 * coordinates and its length — the drawn line, plus the drops into the ceiling unless it runs in the wall.
 */
export function drawnRoute(edit, A, B, kind) {
  if (!edit?.via?.length || kind === 'floor') return null;
  const path = [{ x: A.x, y: A.y }, ...edit.via.map((q) => ({ x: q.x + A.ox, y: q.y + A.oy })), { x: B.x, y: B.y }];
  const plan = path.slice(1).reduce((t, q, i) => t + Math.hypot(q.x - path[i].x, q.y - path[i].y), 0);
  return { path, length: kind === 'wall' ? plan + Math.abs(A.z - B.z) : (A.zc - A.z) + plan + (B.zc - B.z) };
}

/**
 * A route the user drew between two floors of one building: from A across its floor to the riser (where it goes
 * through the floor), up or down, and across the other floor to B. edit = { riser, via (floor of A), via2
 * (floor of B) } in floor coordinates. parts: the plan path on each floor, in site coordinates.
 */
export function drawnCross(edit, A, B) {
  if (!edit?.riser || A.bid !== B.bid) return null;
  const at = (q) => ({ x: q.x + A.ox, y: q.y + A.oy });
  const R = at(edit.riser);
  const pa = [{ x: A.x, y: A.y }, ...(edit.via ?? []).map(at), R], pb = [R, ...(edit.via2 ?? []).map(at), { x: B.x, y: B.y }];
  const len = (p) => p.slice(1).reduce((t, q, i) => t + Math.hypot(q.x - p[i].x, q.y - p[i].y), 0);
  return { parts: [{ floorId: A.fid, path: pa }, { floorId: B.fid, path: pb }], riser: R, length: (A.zc - A.z) + len(pa) + Math.abs(A.zc - B.zc) + len(pb) + (B.zc - B.z) };
}

/** The plan path of a run on each floor it crosses. */
export const runParts = (sg) => sg.parts ?? [{ floorId: sg.floorId, path: sg.path }];

/** L-shaped polyline for the drawing (plan only). */
const lpath = (a, b) => [{ x: a.x, y: a.y }, { x: b.x, y: a.y }, { x: b.x, y: b.y }];

/**
 * Path in plan for a run inside the walls of one room: straight along a wall, or around the corner when the
 * boxes are on two walls (the corner of the L that lies on the room's edge).
 */
function wallPath(a, b, room) {
  if (Math.abs(a.x - b.x) < 0.05 || Math.abs(a.y - b.y) < 0.05 || (a.wallId && a.wallId === b.wallId)) return [{ x: a.x, y: a.y }, { x: b.x, y: b.y }];
  const cands = [{ x: b.x, y: a.y }, { x: a.x, y: b.y }];
  if (room) {
    const P = room.poly.map((q) => ({ x: q.x + a.ox, y: q.y + a.oy }));
    const edgeDist = (c) => Math.min(...P.map((q, i) => { const r = P[(i + 1) % P.length]; return segDist(c, q, r); }));
    cands.sort((u, v) => edgeDist(u) - edgeDist(v));
    // a corner outside the room means the walls do not meet there: go via the inside corner
    if (!pointInPoly(cands[0], P) && edgeDist(cands[0]) > 0.3) return [{ x: a.x, y: a.y }, cands[1], { x: b.x, y: b.y }];
  }
  return [{ x: a.x, y: a.y }, cands[0], { x: b.x, y: b.y }];
}

/** Does a run at box height cross a doorway (or a window down to the floor)? Then it goes via the ceiling. */
function crossesOpening(path, floor, a) {
  for (const o of floor.openings) {
    if (!(o.kind === 'door' || (o.sill ?? 1) < 0.4)) continue;
    const w = floor.walls.find((x) => x.id === o.wallId);
    if (!w) continue;
    const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1;
    const c = { x: w.a.x + ((w.b.x - w.a.x) * o.t) / L + a.ox, y: w.a.y + ((w.b.y - w.a.y) * o.t) / L + a.oy };
    for (let i = 0; i + 1 < path.length; i++) if (segDist(c, path[i], path[i + 1]) < o.width / 2 + w.thickness / 2 + 0.05) return true;
  }
  return false;
}

function segDist(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/** Renovation: what is there already (and stays or goes) is not bought. */
export const isKept = (o) => o.status === 'existing' || o.status === 'remove';

function locate(project) {
  const map = new Map();
  for (const b of project.buildings) for (const f of b.floors) {
    for (const p of f.points) map.set(p.id, { b, f, o: p });
    for (const p of f.panels) map.set(p.id, { b, f, o: p });
  }
  return map;
}

/**
 * Compute runs for all boards. Returns { circuits: Map(key → run), data: [...], feeds: [...], totals }.
 * run = { key, cable, length, boxes, junctionBoxes, segments: [{ path, floorId, buildingId }] }
 */
export function computeRuns(project, plan, rules) {
  const s = project.settings;
  const R = rules.placement.runs;
  const where = locate(project);
  const circuits = new Map();
  const extraCables = []; // two-way switch conductors, main feed
  for (const board of plan.boards) {
    const pl = where.get(board.panel.id);
    if (!pl) continue;
    const P = pos(project, pl.b, pl.f, board.panel);
    for (const c of board.circuits) {
      if (c.kind === 'feed') continue;
      const items = c.points.map((id) => where.get(id)).filter(Boolean).map((x) => ({ ...x, P: pos(project, x.b, x.f, x.o) }));
      const segs = [];
      let length = 0;
      let jb = 0, farthest = 0;
      const seg = (a, b, x, from = 0, junction = false) => {
        let kind = routeKind(a, b);
        const room = kind === 'wall' ? x?.f.rooms.find((r) => r.id === a.room) : null;
        const wp = kind === 'wall' ? wallPath(a, b, room) : null;
        if (wp && x && crossesOpening(wp, x.f, a)) kind = 'ceiling';
        let d = kind === 'ceiling' && a.level === b.level ? (a.zc - a.z) + manhattan(a, b) + (b.zc - b.z) : routeLength(a, b);
        // drawn by the user: the route goes through their corner points (floor.routes, keyed "from>to", floor
        // coordinates); the length follows the drawn line
        const edit = x?.f.routes?.[segKey(a.id, b.id)];
        const drawn = kind === 'floor' ? drawnCross(edit, a, b) : drawnRoute(edit, a, b, kind);
        const path = drawn?.path ?? (kind === 'wall' ? wp : lpath(a, b));
        if (drawn) d = drawn.length;
        length += d; farthest = Math.max(farthest, from + d);
        segs.push({
          kind, length: Math.round(d * 100) / 100, from: a.id, to: b.id, fromJunction: junction,
          fromUp: kind !== 'wall' && !a.ceiling, toUp: kind !== 'wall' && !b.ceiling,
          a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y },
          path, edited: !!drawn, parts: drawn?.parts, riser: drawn?.riser, floorA: a.fid, floorB: b.fid, floorId: x?.f.id ?? pl.f.id, buildingId: x?.b.id ?? pl.b.id,
        });
      };
      if (s.wiring === 'junction') {
        // one junction box per room (ceiling, room centre); trunk panel → boxes, star from each box
        const rooms = new Map();
        for (const it of items) {
          const k = `${it.f.id}:${it.o.roomId ?? it.o.id}`;
          if (!rooms.has(k)) {
            const room = it.f.rooms.find((r) => r.id === it.o.roomId);
            const c0 = room ? centroid(room.poly) : it.o;
            rooms.set(k, { it, J: { ...pos(project, it.b, it.f, { x: c0.x, y: c0.y, h: null, roomId: it.o.roomId }), id: `J:${k}` }, list: [] });
          }
          rooms.get(k).list.push(it);
        }
        let cur = P, at = 0;
        const left = [...rooms.values()];
        while (left.length) {
          left.sort((a, b) => routeLength(cur, a.J) - routeLength(cur, b.J));
          const g = left.shift();
          const d = routeLength(cur, g.J);
          seg(cur, g.J, g.it, at); jb++;
          at += d;
          for (const it of g.list) seg(g.J, it.P, it, at, true);
          cur = g.J;
        }
      } else {
        // loop: nearest neighbour chain from the panel
        let cur = P;
        const left = items.slice();
        while (left.length) {
          left.sort((a, b) => routeLength(cur, a.P) - routeLength(cur, b.P));
          const it = left.shift();
          seg(cur, it.P, it, length);
          cur = it.P;
        }
      }
      const boxes = items.length;
      const total = (length + boxes * R.box_reserve_m) * (1 + R.waste);
      // renovation: cable to existing boxes is already there
      const existing = new Set(items.filter((x) => isKept(x.o)).map((x) => x.o.id));
      const newLen = segs.filter((x) => !existing.has(x.to)).reduce((t, x) => t + x.length, 0);
      const newTotal = (newLen + (boxes - existing.size) * R.box_reserve_m) * (1 + R.waste);
      const junctions = s.wiring === 'junction' ? segs.filter((x) => x.fromJunction).map((x) => ({ id: x.from, x: x.a.x, y: x.a.y, floorId: x.floorId })).filter((j, i, all) => all.findIndex((k) => k.id === j.id) === i) : [];
      circuits.set(c.key, { key: c.key, cable: c.cable, length: Math.ceil(total * 10) / 10, boxes, junctionBoxes: jb, segments: segs, junctions, rawLength: length, farthest, newLength: Math.ceil(newTotal * 10) / 10 });
      c.length = circuits.get(c.key).length;
    }
  }
  switchWiring(project, plan, rules, where, circuits, extraCables);
  // feeds to sub-panels: ground cable + trench
  const feeds = [];
  for (const board of plan.boards.filter((b) => b.fedBy)) {
    const main = plan.boards.find((b) => b.panel.kind === 'main');
    const a = where.get(main.panel.id), b = where.get(board.panel.id);
    if (!a || !b) continue;
    const A = pos(project, a.b, a.f, main.panel), B = pos(project, b.b, b.f, board.panel);
    const flat = manhattan(A, B);
    const trench = Math.max(1, flat - 2);
    const length = Math.ceil(((A.zc - A.z) + flat + 2 * R.outbuilding_entry_m) * (1 + R.waste) * 10) / 10;
    feeds.push({ kept: isKept(main.panel) && isKept(board.panel), key: board.fedBy.key, cable: board.fedBy.cable, ground: board.fedBy.feed?.ground ?? rules.placement.circuits.sub_panel.ground_cable, length, trench: Math.ceil(trench * 10) / 10, depth: R.ground_depth_m, from: A, to: B, building: b.b.id });
    board.fedBy.length = length;
  }
  // main feed meter → main panel
  const mainBoard = plan.boards.find((b) => b.panel.kind === 'main');
  let meter = null;
  for (const b of project.buildings) for (const f of b.floors) for (const p of f.points) if (p.type === 'meter') meter = { b, f, o: p };
  if (mainBoard && meter) {
    const a = where.get(mainBoard.panel.id);
    const L = routeLength(pos(project, meter.b, meter.f, meter.o), pos(project, a.b, a.f, mainBoard.panel)) * (1 + R.waste) + 1;
    extraCables.push({ kind: 'main_feed', cable: mainFeedCable(s.mainFuse), length: Math.ceil(L * 10) / 10, kept: isKept(meter.o) && isKept(mainBoard.panel) });
  }
  // data: star from the media cabinet (or the main panel)
  const data = [];
  let media = null;
  for (const b of project.buildings) for (const f of b.floors) for (const p of f.panels) if (p.kind === 'media') media = { b, f, o: p };
  const hub = media ?? (mainBoard ? where.get(mainBoard.panel.id) : null);
  if (hub && s.data) {
    const H = pos(project, hub.b, hub.f, hub.o);
    for (const b of project.buildings) for (const f of b.floors) for (const p of f.points) {
      if (!isLowVoltage(p.type)) continue;
      const P = pos(project, b, f, p);
      const otherBuilding = b !== hub.b;
      // drawn by the user ("d:point", on the point's floor), when the hub is on the same floor
      const drawn = hub.f === f ? drawnRoute(f.routes?.[`d:${p.id}`], H, P, 'ceiling') : drawnCross(f.routes?.[`d:${p.id}`], H, P);
      const L = ((drawn?.length ?? routeLength(H, P)) + (otherBuilding ? 2 * R.outbuilding_entry_m : 0) + 2 * R.box_reserve_m) * (1 + R.waste);
      data.push({ kept: isKept(p), point: p.id, type: p.type, ports: p.type === 'tv' ? 1 : (p.ports ?? POINT_TYPES[p.type]?.ports ?? 2), length: Math.ceil(L * 10) / 10, path: drawn?.path ?? lpath(H, P), edited: !!drawn, parts: drawn?.parts, riser: drawn?.riser, floorA: hub.f.id, floorB: f.id, editable: hub.b === b, floorId: f.id, buildingId: b.id, outbuilding: otherBuilding });
    }
  }
  // totals per cable type
  const totals = {};
  const addT = (k, L) => { totals[k] = Math.round(((totals[k] || 0) + L) * 10) / 10; };
  for (const r of circuits.values()) addT(r.cable, r.length);
  for (const x of extraCables) addT(x.cable, x.length);
  return { circuits, extraCables, feeds, data, totals };
}

/**
 * Switch wiring (switch legs). Swedish practice with pre-wired conduit: the circuit reaches the light's ceiling
 * box; from there a conduit goes down to the switch (switch_leg_cable: phase, switched phase, PE). Other lights
 * on the same switch get the switched phase from the first light ('switched'). A two-way pair (trappkoppling):
 * the leg goes to the nearer switch, the travellers run between the two switches (lighting_two_way_cable).
 * Two-way switches are a pair when one names the other as partner, or when both control the same light.
 * Adds r.switchSegs to the run of the light's circuit, and the lengths to extraCables.
 */
function switchWiring(project, plan, rules, where, circuits, extraCables) {
  const R = rules.placement.runs, C = rules.placement.circuits;
  const legCable = C.switch_leg_cable ?? '3G1.5', twoWayCable = C.lighting_two_way_cable ?? '5G1.5';
  // a sensor, a smart relay and an up/down switch need neutral or a second switched phase: five wires
  const legOf = (sw) => (sw.o.smart || sw.o.type === 'motion' || sw.o.type === 'blind_switch' ? twoWayCable : legCable);
  const P = (x) => pos(project, x.b, x.f, x.o);
  const switches = [...where.values()].filter((x) => isSwitch(x.o.type) && x.o.controls?.length);
  const done = new Set();
  const add = (key, kind, a, b, x, cable) => {
    const run = circuits.get(key);
    if (!run) return;
    const A = P(a), B = P(b);
    // drawn by the user on this floor ("s:from>to"); not between floors
    const edit = x.f.routes?.[`s:${segKey(a.o.id, b.o.id)}`];
    const drawn = a.f === b.f ? drawnRoute(edit, A, B, routeKind(A, B)) : drawnCross(edit, A, B);
    const d = drawn?.length ?? routeLength(A, B);
    const sg = {
      kind, cable, length: Math.round(d * 100) / 100, from: a.o.id, to: b.o.id,
      fromUp: !A.ceiling, toUp: !B.ceiling, a: { x: A.x, y: A.y }, b: { x: B.x, y: B.y },
      path: drawn?.path ?? lpath(A, B), edited: !!drawn, parts: drawn?.parts, riser: drawn?.riser, floorA: A.fid, floorB: B.fid, route: routeKind(A, B), floorId: x.f.id, buildingId: x.b.id,
    };
    // between floors (a switch at the foot of the stairs): drawn on both
    const y = x === a ? b : a;
    if (y.f.id !== x.f.id) sg.floorId2 = y.f.id;
    (run.switchSegs ??= []).push(sg);
    extraCables.push({ kind: kind === 'two_way' ? 'two_way' : 'switch_leg', cable, length: Math.ceil((d + 2 * R.box_reserve_m) * (1 + R.waste) * 10) / 10, circuit: key, kept: isKept(a.o) && isKept(b.o) });
  };
  for (const sw of switches) {
    if (done.has(sw.o.id)) continue;
    done.add(sw.o.id);
    // the partner of a two-way switch
    let mate = null;
    if (sw.o.type === 'switch2') {
      mate = where.get(sw.o.partner) ?? switches.find((y) => y !== sw && y.o.type === 'switch2' && !done.has(y.o.id) && y.o.controls.some((id) => sw.o.controls.includes(id))) ?? null;
      if (mate) done.add(mate.o.id);
    }
    // a two-way pair switches what either of the two is linked to
    const ids = new Set([...sw.o.controls, ...(mate?.o.controls ?? [])]);
    const targets = [...ids].map((id) => where.get(id)).filter((x) => x && plan.byPoint.get(x.o.id));
    if (!targets.length) continue;
    // the light nearest to the (nearer) switch takes the leg
    const S = P(sw);
    targets.sort((u, v) => routeLength(S, P(u)) - routeLength(S, P(v)));
    let first = targets[0];
    let near = sw, far = mate;
    if (mate && routeLength(P(mate), P(first)) < routeLength(S, P(first))) [near, far] = [mate, sw];
    const key = plan.byPoint.get(first.o.id).key;
    add(key, 'switch', first, near, first, legOf(near));
    if (far) add(key, 'two_way', near, far, near, twoWayCable);
    // the other lights: switched phase from light to light, nearest first. A group that is switched as a
    // whole (window outlets) carries the switched phase in its own conduit: no extra line between its boxes.
    const whole = (c) => c.points.every((id) => ids.has(id));
    let cur = first;
    const left = targets.slice(1).filter((x) => !(whole(plan.byPoint.get(x.o.id)) && plan.byPoint.get(x.o.id) === plan.byPoint.get(first.o.id)));
    while (left.length) {
      const C0 = P(cur);
      left.sort((u, v) => routeLength(C0, P(u)) - routeLength(C0, P(v)));
      const nx = left.shift();
      add(plan.byPoint.get(nx.o.id).key, 'switched', cur, nx, cur, sw.o.type === 'blind_switch' ? twoWayCable : legCable);
      cur = nx;
    }
  }
}

/**
 * Cable from the meter to the main panel. A gG fuse needs a margin: In ≤ 1.45 / 1.6 × Iz (0.9 × Iz), here for
 * three loaded conductors in an insulated wall: 10 mm² to 35 A, 16 mm² to 50 A, 25 mm² to 63 A. 35 A keeps the
 * usual 16 mm². The grid operator and the electrician decide.
 */
export const mainFeedCable = (mainFuse) => (mainFuse > 50 ? '5G25' : mainFuse > 25 ? '5G16' : '5G10');

/**
 * Voltage drop in % at the farthest point, at the protection current, cos φ = 1, copper. A group with one
 * point has the whole current at its end; on a group with several points the load is spread along the
 * run, which halves the drop (uniform load). rho: resistivity of the warm conductor (Ω mm²/m).
 */
export function voltageDrop(c, run, rho) {
  const A = crossSection(c.cable);
  const I = c.prot;
  const far = run.farthest ?? run.rawLength ?? run.length / 1.1;
  const L = (c.points?.length ?? 1) > 1 ? far / 2 : far;
  // two phases and neutral: the neutral carries as much as a phase, 60° behind it
  if (c.on) return (1.5 * L * I * rho / A) / 230 * 100;
  return c.poles === 3 ? (Math.sqrt(3) * L * I * rho / A) / 400 * 100 : (2 * L * I * rho / A) / 230 * 100;
}

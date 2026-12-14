// Cable runs and lengths. Swedish timber-frame practice: from the panel up into the ceiling/attic, along the
// ceiling, down in the wall to the box. Two wiring methods:
//   loop      box to box (genomgående): the circuit is a chain, nearest box first
//   junction  a junction box (kopplingsdosa) in the ceiling of each room, star to the boxes in the room
// Data: star from the media cabinet, one conduit per data box.
import { manhattan, centroid, pointInPoly } from '../core/geom.js';
import { ceilingOf } from '../core/model.js';
import { crossSection } from './circuits.js';

const FLOOR_HEIGHT = 2.7;

/** 3D-ish position of a point/panel: site coordinates (building offset) + floor elevation + height. */
function pos(project, building, floor, o) {
  const H = ceilingOf(project, floor);
  const h = o.h == null ? H : o.h;
  return { x: o.x + (building.offset?.x ?? 0), y: o.y + (building.offset?.y ?? 0), z: floor.level * FLOOR_HEIGHT + h, zc: floor.level * FLOOR_HEIGHT + H, room: o.roomId ?? null, level: floor.level, h, id: o.id ?? null, wallId: o.wallId ?? null, ceiling: o.h == null, ox: building.offset?.x ?? 0, oy: building.offset?.y ?? 0 };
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
        const d = kind === 'ceiling' && a.level === b.level ? (a.zc - a.z) + manhattan(a, b) + (b.zc - b.z) : routeLength(a, b);
        length += d; farthest = Math.max(farthest, from + d);
        segs.push({
          kind, length: Math.round(d * 100) / 100, from: a.id, to: b.id, fromJunction: junction,
          fromUp: kind !== 'wall' && !a.ceiling, toUp: kind !== 'wall' && !b.ceiling,
          a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y },
          path: kind === 'wall' ? wp : lpath(a, b), floorId: x?.f.id ?? pl.f.id, buildingId: x?.b.id ?? pl.b.id,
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
      const junctions = s.wiring === 'junction' ? segs.filter((x) => x.fromJunction).map((x) => ({ id: x.from, x: x.a.x, y: x.a.y, floorId: x.floorId })).filter((j, i, all) => all.findIndex((k) => k.id === j.id) === i) : [];
      circuits.set(c.key, { key: c.key, cable: c.cable, length: Math.ceil(total * 10) / 10, boxes, junctionBoxes: jb, segments: segs, junctions, rawLength: length, farthest });
      c.length = circuits.get(c.key).length;
      // two-way switches: extra switched conductors between the pair
      for (const it of items.filter((x) => x.o.type === 'switch2' && x.o.partner && x.o.id < x.o.partner)) {
        const q = where.get(it.o.partner);
        if (!q) continue;
        const L = routeLength(it.P, pos(project, q.b, q.f, q.o)) * (1 + R.waste);
        extraCables.push({ kind: 'two_way', cable: rules.placement.circuits.lighting_two_way_cable, length: Math.ceil(L * 10) / 10, circuit: c.key });
      }
    }
  }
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
    feeds.push({ key: board.fedBy.key, cable: board.fedBy.cable, ground: board.fedBy.feed?.ground ?? rules.placement.circuits.sub_panel.ground_cable, length, trench: Math.ceil(trench * 10) / 10, depth: R.ground_depth_m, from: A, to: B, building: b.b.id });
    board.fedBy.length = length;
  }
  // main feed meter → main panel
  const mainBoard = plan.boards.find((b) => b.panel.kind === 'main');
  let meter = null;
  for (const b of project.buildings) for (const f of b.floors) for (const p of f.points) if (p.type === 'meter') meter = { b, f, o: p };
  if (mainBoard && meter) {
    const a = where.get(mainBoard.panel.id);
    const L = routeLength(pos(project, meter.b, meter.f, meter.o), pos(project, a.b, a.f, mainBoard.panel)) * (1 + R.waste) + 1;
    extraCables.push({ kind: 'main_feed', cable: s.mainFuse > 25 ? '5G16' : '5G10', length: Math.ceil(L * 10) / 10 });
  }
  // data: star from the media cabinet (or the main panel)
  const data = [];
  let media = null;
  for (const b of project.buildings) for (const f of b.floors) for (const p of f.panels) if (p.kind === 'media') media = { b, f, o: p };
  const hub = media ?? (mainBoard ? where.get(mainBoard.panel.id) : null);
  if (hub && s.data) {
    const H = pos(project, hub.b, hub.f, hub.o);
    for (const b of project.buildings) for (const f of b.floors) for (const p of f.points) {
      if (!['data', 'ap', 'tv'].includes(p.type)) continue;
      const P = pos(project, b, f, p);
      const otherBuilding = b !== hub.b;
      const L = (routeLength(H, P) + (otherBuilding ? 2 * R.outbuilding_entry_m : 0) + 2 * R.box_reserve_m) * (1 + R.waste);
      data.push({ point: p.id, type: p.type, ports: p.type === 'tv' ? 1 : (p.ports ?? (p.type === 'ap' ? 1 : 2)), length: Math.ceil(L * 10) / 10, path: lpath(H, P), floorId: f.id, buildingId: b.id, outbuilding: otherBuilding });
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
 * Voltage drop in % at the farthest point, at the protection current, cos φ = 1, copper. A group with one
 * point has the whole current at its end; on a group with several points the load is spread along the
 * run, which halves the drop (uniform load).
 */
export function voltageDrop(c, run) {
  const rho = 0.0175;
  const A = crossSection(c.cable);
  const I = c.prot;
  const far = run.farthest ?? run.rawLength ?? run.length / 1.1;
  const L = (c.points?.length ?? 1) > 1 ? far / 2 : far;
  return c.poles === 3 ? (Math.sqrt(3) * L * I * rho / A) / 400 * 100 : (2 * L * I * rho / A) / 230 * 100;
}

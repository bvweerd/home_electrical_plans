// Suggestion engine: furnish rooms, place points, consumer unit, media cabinet, meter, smoke alarms, access
// points and outdoor points. Pinned and user-made objects are kept; a new run replaces only unpinned
// suggestions ("origin: rule:…").
import { area, centroid, dist, manhattan, pointInPoly, add, mul, adjacent, outlineDistance } from '../core/geom.js';
import { uid, floorsOf } from '../core/model.js';
import { withoutRemoved, dropRemoved, isSingle } from '../core/removed.js';
import { WET_ROOMS, APPLIANCES, isLowVoltage } from '../core/types.js';
import { furnishRoom } from './furnish.js';
import { roomEdges, posOn, facing, freeSpans, hingeSide } from './roomgeo.js';
import { RoomPlanner, lights, switches, exteriorDoors, windowOutlets, fixturePoints, kitchen, wetRoom, fillOutlets, dataPoints, wallPoint, ceilingPoint } from './points.js';

const isSuggestion = (o) => !o.pinned && typeof o.origin === 'string' && o.origin.startsWith('rule:');

/** Remove the unpinned suggestions of a floor (or all floors). */
export function clearSuggestions(project, floorFilter = null) {
  for (const { floor } of floorsOf(project)) {
    if (floorFilter && floor !== floorFilter) continue;
    for (const k of ['fixtures', 'points', 'panels']) floor[k] = floor[k].filter((o) => !isSuggestion(o));
    const ids = new Set(floor.points.map((p) => p.id));
    for (const p of floor.points) if (p.controls) p.controls = p.controls.filter((c) => ids.has(c));
  }
}

function mainEntranceRoom(floor) {
  const withExt = floor.rooms.filter((r) => roomEdges(floor, r).some((e) => e.exterior && e.openings.some((o) => o.o.kind === 'door')));
  return withExt.find((r) => r.type === 'entrance') ?? withExt.find((r) => r.type === 'hall') ?? withExt[0] ?? null;
}

/** The points that belong to one room. */
function roomPoints(project, floor, room, entrance, rules) {
  if (room.type === 'outdoor') return;
  const pl = new RoomPlanner({ project, floor, room, rules, fixtures: floor.fixtures, points: floor.points });
  kitchen(pl);
  fixturePoints(pl);
  wetRoom(pl);
  windowOutlets(pl);
  const lp = lights(pl);
  const also = pl.mine(['wall_light']).filter((p) => p.origin === 'rule:light.mirror');
  switches(pl, [...lp, ...also]);
  exteriorDoors(pl, entrance?.id);
  fillOutlets(pl);
  dataPoints(pl);
}

/** Suggest everything for one floor. A room without a type stays empty: what it needs is not guessed (check room_type). */
export function suggestFloor(project, building, floor, rules) {
  const typed = floor.rooms.filter((r) => r.type);
  // 1. furniture and appliances
  for (const room of typed) {
    const added = furnishRoom(floor, room, rules, floor.fixtures);
    floor.fixtures.push(...withoutRemoved(floor, 'fixtures', added));
  }
  // 2. points per room
  const entrance = mainEntranceRoom(floor);
  for (const room of typed) roomPoints(project, floor, room, entrance, rules);
  // 3. floor-level points
  smokeAlarms(project, floor, rules);
  accessPoints(project, floor, rules);
  dropRemoved(floor, { single: false });
}

/** Window outlets: one switch (or timer/smart relay) for all of them, at the main entrance. */
function windowControl(project, building, rules) {
  if (project.settings.windowControl !== 'switch') return;
  const wo = building.floors.flatMap((f) => f.points.filter((p) => p.type === 'window_outlet'));
  if (!wo.length) return;
  const ground = building.floors.find((f) => f.level === 0) ?? building.floors[0];
  if (ground.points.some((p) => p.origin === 'rule:switch.window_outlets' || (p.pinned && p.label === 'Window outlets'))) return;
  const room = mainEntranceRoom(ground);
  if (!room) return;
  const pl = new RoomPlanner({ project, floor: ground, room, rules, fixtures: ground.fixtures, points: ground.points });
  const d = pl.doors().find((x) => x.e.exterior) ?? pl.doors()[0];
  if (!d) return;
  const { e, op } = d;
  const off = rules.placement.clearances.switch_from_door_frame + 0.04 + 0.18;
  const hinge = hingeSide(e, op);
  for (const s of hinge === 'start' ? [op.s1 + off, op.s0 - off] : [op.s0 - off, op.s1 + off]) {
    if (s < 0.1 || s > e.len - 0.1) continue;
    ground.points.push(wallPoint('switch', e, s, rules.placement.heights.switch.default, room, { controls: wo.map((p) => p.id), rule: 'switch.window_outlets', label: 'Window outlets' }));
    return;
  }
}

/**
 * Where a smoke alarm goes on the ceiling of a room: near the middle, away from the walls first and then from the lamps
 * and other ceiling points. In a small room the distance to the lamp gives way: the distance to the wall is a rule.
 */
function smokeSpot(floor, room, rules) {
  const c = centroid(room.poly), { smoke_from_wall: wall, smoke_from_lamp: lamp } = rules.placement.clearances;
  const others = floor.points.filter((p) => p.h == null && p.type !== 'smoke' && pointInPoly(p, room.poly));
  let best = null, least = Infinity;
  for (let i = -20; i <= 20; i++) for (let j = -20; j <= 20; j++) {
    const p = { x: c.x + i * 0.1, y: c.y + j * 0.1 };
    if (!pointInPoly(p, room.poly)) continue;
    const cost = Math.max(0, wall - outlineDistance(p, room.poly)) * 1000 + others.reduce((t, q) => t + Math.max(0, lamp - dist(p, q)) * 5, 0) + dist(p, c);
    if (cost < least - 1e-9) { least = cost; best = p; }
  }
  return best;
}

function smokeAlarms(project, floor, rules) {
  if (floor.points.some((p) => p.type === 'smoke' && p.pinned)) return;
  const total = floor.rooms.reduce((s, r) => s + area(r.poly), 0);
  const placed = [];
  const put = (room, why) => {
    const p = smokeSpot(floor, room, rules);
    if (!p) return;
    const c = centroid(room.poly); // which rooms get one does not depend on where the lamps are
    if (why !== 'bedroom' && placed.some((q) => dist(q, c) < 3)) return;
    placed.push(floor.points.push(ceilingPoint('smoke', p, room, { rule: `smoke.${why}`, wired: project.settings.smokeWired })) && c);
  };
  // outside the bedrooms: the circulation rooms
  for (const r of floor.rooms.filter((x) => ['hall', 'entrance', 'stairs'].includes(x.type) && area(x.poly) > 1.5)) put(r, 'circulation');
  const hasBed = floor.rooms.some((r) => r.type === 'bedroom');
  if (!placed.length && (hasBed || total > 10)) {
    const r = floor.rooms.filter((x) => x.type && !WET_ROOMS.has(x.type) && x.type !== 'kitchen').sort((a, b) => area(b.poly) - area(a.poly))[0];
    if (r) put(r, 'living');
  }
  // coverage ≈ 60 m² per alarm
  const need = Math.ceil(total / rules.placement.counts.smoke_m2);
  for (const r of floor.rooms.filter((x) => ['living', 'dining', 'kitchen', 'bedroom'].includes(x.type)).sort((a, b) => area(b.poly) - area(a.poly))) {
    if (placed.length >= need) break;
    put(r, 'coverage');
  }
  // every bedroom has an alarm inside or just outside it (a room on the other side of one of its walls)
  for (const r of floor.rooms.filter((x) => x.type === 'bedroom')) {
    if (floor.points.some((p) => p.type === 'smoke' && floor.rooms.some((q) => pointInPoly(p, q.poly) && (q === r || adjacent(q.poly, r.poly))))) continue;
    put(r, 'bedroom');
  }
}

function accessPoints(project, floor, rules) {
  const s = project.settings;
  if (!s.data || !s.accessPoints) return;
  if (floor.points.some((p) => p.type === 'ap' && p.pinned)) return;
  const total = floor.rooms.reduce((t, r) => t + area(r.poly), 0);
  if (total < 8) return;
  const n = Math.max(1, Math.ceil(total / rules.placement.counts.ap_m2));
  const pref = ['hall', 'living', 'dining', 'kitchen', 'entrance', 'garage', 'outbuilding', 'office', 'bedroom'];
  const rooms = floor.rooms.filter((r) => pref.includes(r.type)).sort((a, b) => (pref.indexOf(a.type) - pref.indexOf(b.type)) || (area(b.poly) - area(a.poly)));
  const placed = [];
  for (const r of rooms) {
    if (placed.length >= n) break;
    const c = centroid(r.poly);
    // beside the lamp and the smoke alarm
    const clear = (q) => pointInPoly(q, r.poly) && !floor.points.some((o) => o.h == null && dist(o, q) < 0.4);
    const p = [[0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6]].map(([x, y]) => ({ x: c.x + x, y: c.y + y })).find(clear) ?? c;
    if (placed.some((q) => dist(q, p) < 5)) continue;
    floor.points.push(ceilingPoint('ap', p, r, { rule: 'data.access_point', ports: 1 }));
    placed.push(p);
  }
}

/**
 * Consumer unit position: on a wall of a hall, entrance, laundry, technical room or storage (dry, reachable),
 * minimising the total distance to all points; not in bedrooms, wet zones or behind doors.
 */
export function choosePanelPosition(project, building, floor, rules, kind = 'main') {
  const pts = building.floors.flatMap((f) => f.points.filter((p) => !p.outdoor || p.type !== 'meter'));
  const okTypes = kind === 'main'
    ? ['technical', 'hall', 'entrance', 'laundry', 'storage', 'garage']
    : ['garage', 'outbuilding', 'technical', 'storage', 'hall', 'entrance', 'laundry'];
  const pref = { technical: -3, laundry: -1, hall: 0, entrance: 0, storage: 0.5, garage: 0, outbuilding: 0 };
  let best = null;
  const water = floor.fixtures.find((f) => f.type === 'water_heater');
  for (const room of floor.rooms.filter((r) => okTypes.includes(r.type))) {
    const E = roomEdges(floor, room);
    for (const e of E) {
      const busy = floor.points.filter((p) => p.roomId === room.id && p.edge === e.i).map((p) => [p.s - 0.35, p.s + 0.35]);
      for (const [a, b] of freeSpans(e, room, rules, busy)) {
        if (b - a < 0.6) continue;
        for (let s = a + 0.3; s <= b - 0.3 + 1e-9; s += 0.2) {
          const p = posOn(e, s);
          let sc = pts.reduce((t, q) => t + manhattan(p, q), 0) / Math.max(1, pts.length);
          sc += (e.exterior ? 1.5 : 0) + (pref[room.type] ?? 0);
          if (water) sc += 0.1 * dist(p, water);
          if (!best || sc < best.sc) best = { sc, e, s, room };
        }
      }
    }
  }
  if (!best) return null;
  const p = posOn(best.e, best.s);
  return { id: uid('c'), kind, name: kind === 'main' ? 'Consumer unit' : `Sub-panel ${building.name}`, x: p.x, y: p.y, angle: facing(best.e), roomId: best.room.id, edge: best.e.i, s: best.s, h: rules.placement.heights.panel.default, origin: `rule:panel.${kind}` };
}

function placePanels(project, building, rules) {
  const ground = building.floors.find((f) => f.level === 0) ?? building.floors[0];
  const all = building.floors.flatMap((f) => f.panels);
  const kind = building.kind === 'main' ? 'main' : 'sub';
  const hasPower = building.floors.some((f) => f.points.some((p) => p.type !== 'smoke' && !isLowVoltage(p.type)));
  if (!all.some((p) => p.kind === kind) && (kind === 'main' || (hasPower && building.wantSubPanel !== false))) {
    const pos = choosePanelPosition(project, building, ground, rules, kind);
    if (pos) ground.panels.push(pos);
  }
  const panel = building.floors.flatMap((f) => f.panels).find((p) => p.kind === kind);
  // media cabinet beside the consumer unit in the main building
  if (kind === 'main' && project.settings.data && panel && !all.some((p) => p.kind === 'media')) {
    const room = ground.rooms.find((r) => r.id === panel.roomId);
    const E = room ? roomEdges(ground, room) : [];
    const e = E[panel.edge];
    // same wall first, then the other walls of the room; 0.6 m beside the panel, clear of doors and points
    const tries = e ? [{ e, from: panel.s }] : [];
    for (const x of E) if (x !== e && !x.exterior) tries.push({ e: x, from: null });
    let done = false;
    for (const { e: ed, from } of tries) {
      const cands = [];
      for (let s = 0.3; s <= ed.len - 0.3; s += 0.05) cands.push(s);
      cands.sort((a, b) => (from == null ? Math.abs(a - ed.len / 2) - Math.abs(b - ed.len / 2) : Math.abs(Math.abs(a - from) - 0.6) - Math.abs(Math.abs(b - from) - 0.6)));
      for (const s of cands) {
        if (from != null && Math.abs(s - from) < 0.55) continue;
        if (ed.openings.some((o) => s > o.s0 - 0.3 && s < o.s1 + 0.3)) continue;
        const p = posOn(ed, s);
        if (ground.points.some((q) => q.roomId === room.id && q.h != null && dist(q, p) < 0.25)) continue;
        ground.panels.push({ id: uid('c'), kind: 'media', name: 'Media cabinet', x: p.x, y: p.y, angle: facing(ed), roomId: room.id, edge: ed.i, s, h: 0.4, origin: 'rule:panel.media' });
        done = true;
        break;
      }
      if (done) break;
    }
  }
  // meter cabinet on the façade near the main entrance (main building)
  if (kind === 'main' && !ground.points.some((p) => p.type === 'meter')) {
    const room = mainEntranceRoom(ground);
    if (room) {
      const E = roomEdges(ground, room);
      const e = E.find((x) => x.exterior && x.openings.some((o) => o.o.kind === 'door')) ?? E.find((x) => x.exterior);
      if (e) {
        const op = e.openings.find((o) => o.o.kind === 'door');
        const t = e.wall?.thickness ?? 0.3;
        const s = op ? (op.s0 > 1.2 ? op.s0 - 0.9 : op.s1 + 0.9) : e.len / 2;
        const p = add(posOn(e, Math.max(0.3, Math.min(e.len - 0.3, s))), mul(e.normal, -t));
        ground.points.push({ id: uid('p'), type: 'meter', x: p.x, y: p.y, angle: facing(e) + 180, h: 1.5, roomId: room.id, outdoor: true, origin: 'rule:meter' });
      }
    }
  }
}

/**
 * EV charger: on the garage/outbuilding façade if there is one, otherwise beside the main entrance; no free façade
 * there: on another one of the building. None at all: the check `ev_missing` says so.
 */
function evCharger(project, rules) {
  if (!project.settings.ev) return;
  if (project.buildings.some((b) => b.floors.some((f) => f.points.some((p) => p.type === 'ev_charger' && !isSuggestion(p))))) return;
  const host = project.buildings.find((b) => b.kind === 'garage') ?? project.buildings.find((b) => b.kind === 'main');
  const floor = host.floors[0];
  const first = host.kind === 'garage' ? null : mainEntranceRoom(floor);
  const rooms = [first, ...floor.rooms.filter((r) => r !== first && r.type !== 'outdoor')].filter(Boolean);
  for (const room of rooms) {
    const E = roomEdges(floor, room);
    for (const e of E.filter((x) => x.exterior)) {
      const busy = e.openings.map((o) => [o.s0 - 0.6, o.s1 + 1.2]);
      const sp = freeSpans(e, room, rules, busy).sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))[0];
      if (!sp || sp[1] - sp[0] < 0.6) continue;
      const t = e.wall?.thickness ?? 0.3;
      const p = add(posOn(e, (sp[0] + sp[1]) / 2), mul(e.normal, -t));
      floor.points.push({ id: uid('p'), type: 'ev_charger', x: p.x, y: p.y, angle: facing(e) + 180, h: rules.placement.heights.ev_charger.default, roomId: room.id, outdoor: true, appliance: 'ev', origin: 'rule:ev' });
      return;
    }
  }
}

/**
 * Heat pump outdoor unit on the façade (settings.heatPump: air_air | air_water | none). The point is the
 * lockable safety switch beside the unit. Air-to-air: the living room's façade (short pipes to the indoor unit,
 * which is fed from the outdoor unit); air-to-water: the technical room or laundry, where the indoor module
 * stands. Not on the wall with the front door, not in front of a window (practice; noise away from bedrooms).
 */
function heatPump(project, rules) {
  const kind = project.settings.heatPump;
  if (!kind || kind === 'none') return;
  if (project.buildings.some((b) => b.floors.some((f) => f.points.some((p) => p.type === 'heat_pump_out' && !isSuggestion(p))))) return;
  const host = project.buildings.find((b) => b.kind === 'main') ?? project.buildings[0];
  const floor = host.floors.slice().sort((a, b) => a.level - b.level)[0];
  if (!floor) return;
  const prefer = kind === 'air_water' ? ['technical', 'laundry', 'bathroom_laundry', 'garage', 'storage', 'kitchen', 'living'] : ['living', 'dining', 'kitchen', 'office', 'hall'];
  const rank = (r) => (prefer.includes(r.type) ? prefer.indexOf(r.type) : prefer.length);
  const rooms = floor.rooms.filter((r) => r.type !== 'outdoor').sort((a, b) => rank(a) - rank(b) || area(b.poly) - area(a.poly));
  // first a quiet spot (≥ 1.2 m free, clear of windows), then anything free on the façade
  for (const [minLen, clear, all] of /** @type {[number, number, boolean][]} */ ([[1.2, 0.5, false], [0.8, 0.2, false], [0.8, 0.2, true]])) {
    for (const room of rooms) {
      if (!all && !prefer.includes(room.type)) continue;
      const E = roomEdges(floor, room).filter((x) => x.exterior && !x.openings.some((o) => o.o.kind === 'door' && o.o.width < 1.6 && room.type !== 'living'));
      let best = null;
      for (const e of E) {
        /** @type {any[]} */ const busy = e.openings.map((o) => [o.s0 - clear, o.s1 + clear]);
        for (const sp of freeSpans(e, room, rules, busy)) if (sp[1] - sp[0] >= minLen && (!best || sp[1] - sp[0] > best.sp[1] - best.sp[0])) best = { e, sp };
      }
      if (!best) continue;
      const { e, sp } = best;
      const t = e.wall?.thickness ?? 0.3;
      const p = add(posOn(e, (sp[0] + sp[1]) / 2), mul(e.normal, -t));
      const appliance = kind === 'air_water' ? 'heat_pump_air_water' : 'heat_pump_air_air';
      floor.points.push({ id: uid('p'), type: 'heat_pump_out', x: p.x, y: p.y, angle: facing(e) + 180, h: rules.placement.heights.heat_pump_out?.default ?? 1.0, roomId: room.id, outdoor: true, appliance, origin: 'rule:heat_pump' });
      return;
    }
  }
}

/**
 * Solar PV inverter and home battery (settings.pvKw, settings.batteryKw): fixed connections on the wall of the
 * consumer unit or nearby (practice: short AC cable, the inverter in a dry, ventilated room). The battery goes
 * to a technical room, garage, storage or laundry when the floor has one.
 */
/** Only the inverter and battery connections again (after their settings change); other objects stay. */
export function suggestGeneration(project) {
  for (const { floor } of floorsOf(project)) floor.points = floor.points.filter((p) => !(isSuggestion(p) && (p.appliance === 'pv_inverter' || p.appliance === 'battery')));
  pvAndBattery(project);
  for (const { floor } of floorsOf(project)) dropRemoved(floor, { single: true });
}

/** Rooms for a home battery, best first: not in a living space or an escape route. */
const BATTERY_ROOMS = ['technical', 'garage', 'storage', 'laundry'];

function pvAndBattery(project) {
  const s = project.settings;
  const want = [['pv_inverter', (s.pvKw ?? 0) > 0], ['battery', (s.batteryKw ?? 0) > 0 || (s.batteryKwh ?? 0) > 0]];
  const host = project.buildings.find((b) => b.kind === 'main') ?? project.buildings[0];
  const at = host?.floors.find((f) => f.panels.some((p) => p.kind === 'main'));
  const panel = at?.panels.find((p) => p.kind === 'main');
  if (!panel) return;
  for (const [appliance, on] of want) {
    if (!on || project.buildings.some((b) => b.floors.some((f) => f.points.some((p) => p.appliance === appliance && !isSuggestion(p))))) continue;
    const rank = (r) => (BATTERY_ROOMS.includes(r.type) ? BATTERY_ROOMS.indexOf(r.type) : 99);
    const better = appliance === 'battery' ? at.rooms.filter((r) => rank(r) < 99).sort((a, b) => rank(a) - rank(b))[0] : null;
    const room = better ?? at.rooms.find((r) => r.id === panel.roomId);
    if (!room) continue;
    // nearest free wall spot: same wall as the panel first, ≥ 0.6 m from the panel and other points
    let best = null;
    for (const e of roomEdges(at, room)) {
      for (let sp = 0.3; sp <= e.len - 0.3; sp += 0.05) {
        if (e.openings.some((o) => sp > o.s0 - 0.2 && sp < o.s1 + 0.2)) continue;
        const q = posOn(e, sp);
        if (dist(q, panel) < 0.6 || at.points.some((x) => x.roomId === room.id && x.h != null && dist(x, q) < 0.5)) continue;
        const cost = room.id === panel.roomId && e.i === panel.edge ? Math.abs(sp - panel.s) : 3 + dist(q, panel);
        if (!best || cost < best.cost) best = { e, sp, q, cost };
      }
    }
    if (!best) continue;
    const { e, sp, q } = best;
    at.points.push({ id: uid('p'), type: 'fixed', x: q.x, y: q.y, angle: facing(e), h: APPLIANCES[appliance].h, roomId: room.id, wallId: e.wall?.id, edge: e.i, s: sp, appliance, origin: `rule:${appliance}` });
  }
}

/** Run all suggestions (keeps pinned/user objects). */
export function suggestProject(project, rules, { only } = /** @type {any} */ ({})) {
  clearSuggestions(project, only?.floor ?? null);
  for (const b of project.buildings) {
    for (const f of b.floors) {
      if (only?.floor && f !== only.floor) continue;
      suggestFloor(project, b, f, rules);
    }
    windowControl(project, b, rules);
  }
  evCharger(project, rules);
  heatPump(project, rules);
  for (const b of project.buildings) placePanels(project, b, rules);
  pvAndBattery(project);
  for (const { floor } of floorsOf(project)) dropRemoved(floor, { single: true });
  return project;
}

// --- one room --------------------------------------------------------------------------------------------

/** Placed once for the whole home or floor, whatever room they stand in: a run for one room leaves them alone. */
const forTheHome = (o) => isSingle(o) || /^rule:(smoke\.|data\.access_point$)/.test(o.origin);

/**
 * Put new suggestions in the place of the old ones: the nearest old one of the same kind gives its id and its place
 * in the list, so that links, routes and groups elsewhere still fit. Returns { list, ids: new id → old id }.
 */
function inPlaceOf(all, old, fresh) {
  const kind = (o) => `${o.origin}|${o.type}|${o.appliance ?? ''}`;
  const pairs = old.flatMap((a) => fresh.filter((b) => kind(a) === kind(b)).map((b) => ({ a, b, d: dist(a, b) }))).sort((p, q) => p.d - q.d);
  const next = new Map(), ids = new Map();
  for (const { a, b } of pairs) {
    if (next.has(a) || ids.has(b.id)) continue;
    next.set(a, b);
    ids.set(b.id, a.id);
  }
  const gone = new Set(old), rest = fresh.filter((b) => !ids.has(b.id));
  const list = all.flatMap((o) => (!gone.has(o) ? [o] : next.has(o) ? [next.get(o)] : [])).concat(rest);
  for (const b of fresh) b.id = ids.get(b.id) ?? b.id;
  return { list, ids };
}

/**
 * Suggest again for one room only: its furniture and the points that belong to it (also the switch of a wet room
 * outside its door). Pinned and own objects, other rooms and what is placed for the whole home (panels, meter, EV
 * charger, smoke alarms, access points …) stay as they are. Returns false when the room has no type.
 */
export function suggestRoom(project, roomId, rules) {
  const floor = [...floorsOf(project)].map((x) => x.floor).find((f) => f.rooms.some((r) => r.id === roomId));
  const room = floor?.rooms.find((r) => r.id === roomId);
  if (!room?.type) return false;
  const mine = (o) => isSuggestion(o) && !forTheHome(o) && (o.forRoomId ?? o.roomId) === roomId;

  const oldFixtures = floor.fixtures.filter(mine), keptFixtures = floor.fixtures.filter((o) => !mine(o));
  const furniture = withoutRemoved(floor, 'fixtures', furnishRoom(floor, room, rules, keptFixtures.filter((f) => !f.roomId || f.roomId === roomId)));
  floor.fixtures = inPlaceOf(floor.fixtures, oldFixtures, furniture).list;

  const before = floor.points, oldPoints = before.filter(mine), kept = new Set(before.filter((o) => !mine(o)));
  floor.points = [...kept];
  roomPoints(project, floor, room, mainEntranceRoom(floor), rules);
  const points = withoutRemoved(floor, 'points', floor.points.filter((o) => !kept.has(o)));
  const { list, ids } = inPlaceOf(before, oldPoints, points);
  floor.points = list;
  // links between the new points, then the links from elsewhere to a point that is gone
  const all = new Set([...floorsOf(project)].flatMap((x) => x.floor.points.map((o) => o.id)));
  for (const o of points) {
    if (o.controls) o.controls = o.controls.map((id) => ids.get(id) ?? id).filter((id) => all.has(id));
    if (o.partner) o.partner = ids.get(o.partner) ?? o.partner;
  }
  const lost = new Set(oldPoints.map((o) => o.id).filter((id) => !all.has(id)));
  for (const { floor: f } of floorsOf(project)) for (const o of f.points) if (o.controls?.some((id) => lost.has(id))) o.controls = o.controls.filter((id) => !lost.has(id));
  return true;
}

// Suggested furniture and appliances. Swedish house builders place outlets from the furniture drawn on the
// plan ("a double bed gets an outlet on each side"), so the engine first furnishes each room the way it is most
// likely used, then places points from the furniture. Fixtures the user drew or that came from plan labels
// (K, DM, TM, VVB …) are kept and only snapped to the nearest wall.
import { FIXTURE_TYPES, WET_ROOMS } from '../core/types.js';
import { area, centroid, dist, add, mul, pointInPoly, freeIntervals } from '../core/geom.js';
import { roomEdges, posOn, freeSpans, nearestEdge } from './roomgeo.js';
import { uid } from '../core/model.js';

/** A fixture with its back against edge e, centred at s along the edge. */
export function fixtureOnEdge(type, e, s, room, extra = {}) {
  const ft = FIXTURE_TYPES[type];
  const w = extra.w ?? ft.w, d = extra.d ?? ft.d;
  const c = add(posOn(e, s), mul(e.normal, d / 2));
  return {
    id: uid('x'), type, x: c.x, y: c.y, w, d, rot: Math.round(Math.atan2(e.normal.y, e.normal.x) * 180 / Math.PI),
    roomId: room.id, edge: e.i, s, origin: `rule:furnish.${type}`, ...extra,
  };
}

/** Snap an existing fixture (e.g. from a plan label) with its back to the nearest edge of its room. */
export function snapFixture(fx, room, E) {
  const n = nearestEdge(E, fx);
  if (!n) return fx;
  const ft = FIXTURE_TYPES[fx.type] ?? { w: 0.6, d: 0.6 };
  fx.w ??= ft.w; fx.d ??= ft.d;
  const s = Math.max(fx.w / 2, Math.min(n.e.len - fx.w / 2, n.s));
  const c = add(posOn(n.e, s), mul(n.e.normal, fx.d / 2));
  Object.assign(fx, { x: c.x, y: c.y, rot: Math.round(Math.atan2(n.e.normal.y, n.e.normal.x) * 180 / Math.PI), edge: n.e.i, s, roomId: room.id });
  return fx;
}

/** Fixtures that stand with their back against a wall (labels are snapped to the nearest wall). */
const AGAINST_WALL = new Set(['fridge', 'freezer', 'fridge_freezer', 'dishwasher', 'washing_machine', 'tumble_dryer', 'water_heater', 'hob', 'oven', 'sink', 'heat_pump', 'washbasin', 'toilet']);

const has = (list, ...types) => list.some((f) => types.includes(f.type));

/** Longest free span on an edge: [start, end] or null. */
function longestSpan(e, room, rules, extra) {
  const sp = freeSpans(e, room, rules, extra);
  return sp.sort((p, q) => (q[1] - q[0]) - (p[1] - p[0]))[0] ?? null;
}

const windowSpans = (e) => e.openings.filter((o) => o.o.kind === 'window').map((o) => [o.s0 - 0.1, o.s1 + 0.1]);
/** Depth of the room in front of an edge (distance to the opposite side, sampled at the middle). */
function depthFrom(e, room) {
  const mid = posOn(e, e.len / 2);
  let d = 0.05;
  while (d < 30 && pointInPoly(add(mid, mul(e.normal, d)), room.poly)) d += 0.05;
  return d;
}

/**
 * Add the missing furniture for one room. Returns the fixtures added. `fixtures` = all fixtures of the floor.
 */
export function furnishRoom(floor, room, rules, fixtures) {
  const E = roomEdges(floor, room);
  const mine = fixtures.filter((f) => f.roomId === room.id || pointInPoly(f, room.poly));
  for (const f of mine) if (!f.pinned && f.origin?.startsWith('label') && AGAINST_WALL.has(f.type)) snapFixture(f, room, E);
  const add_ = [];
  const A = area(room.poly);
  const pick = (score, need = 0, d = 0) => {
    let best = null;
    for (const e of E) {
      if (e.len < need || depthFrom(e, room) < d) continue;
      const sp = longestSpan(e, room, rules, []);
      if (!sp || sp[1] - sp[0] < need) continue;
      const sc = score(e, sp);
      if (!best || sc > best.sc) best = { e, sp, sc };
    }
    return best;
  };
  const windowsOn = (e) => e.openings.filter((o) => o.o.kind === 'window').length;
  const doorsOn = (e) => e.openings.filter((o) => o.o.kind !== 'window').length;

  switch (room.type) {
    case 'bedroom': {
      if (has(mine, 'bed_double', 'bed_single')) break;
      const type = A >= 8 ? 'bed_double' : 'bed_single';
      const bw = FIXTURE_TYPES[type].w;
      // headboard on a wall without windows, long enough for bedside tables, prefer inner walls
      const b = pick((e, sp) => (sp[1] - sp[0]) - 2 * windowsOn(e) - doorsOn(e) * 0.5 + (e.exterior ? 0 : 0.8), bw + 0.4, 2.4);
      if (b) add_.push(fixtureOnEdge(type, b.e, (b.sp[0] + b.sp[1]) / 2, room));
      break;
    }
    case 'living': {
      if (!has(mine, 'tv')) {
        const b = pick((e, sp) => (sp[1] - sp[0]) - 3 * windowsOn(e) + (e.exterior ? 0 : 0.5), 1.8, 2.5);
        if (b) add_.push(fixtureOnEdge('tv', b.e, (b.sp[0] + b.sp[1]) / 2, room));
        // sofa on the opposite wall
        const tv = add_[0];
        if (tv && !has(mine, 'sofa')) {
          const opp = E.find((e) => Math.abs(e.normal.x + b.e.normal.x) < 0.1 && Math.abs(e.normal.y + b.e.normal.y) < 0.1);
          const sp = opp && longestSpan(opp, room, rules, []);
          if (sp && sp[1] - sp[0] >= 2.0) add_.push(fixtureOnEdge('sofa', opp, (sp[0] + sp[1]) / 2, room));
        }
      }
      break;
    }
    case 'dining': {
      if (!has(mine, 'table')) {
        const c = centroid(room.poly);
        add_.push({ id: uid('x'), type: 'table', x: c.x, y: c.y, w: 1.8, d: 0.9, rot: 0, roomId: room.id, origin: 'rule:furnish.table' });
      }
      break;
    }
    case 'office': {
      if (!has(mine, 'desk')) {
        const b = pick((e, sp) => (sp[1] - sp[0]) + 2 * windowsOn(e), 1.4, 1.5);
        if (b) add_.push(fixtureOnEdge('desk', b.e, (b.sp[0] + b.sp[1]) / 2, room));
      }
      break;
    }
    case 'kitchen':
      add_.push(...furnishKitchen(floor, room, rules, E, mine));
      break;
    case 'bathroom':
    case 'bathroom_laundry':
    case 'wc':
    case 'laundry':
      add_.push(...furnishWet(floor, room, rules, E, mine));
      break;
    default:
  }
  return add_;
}

function furnishKitchen(floor, room, rules, E, mine) {
  const out = [];
  let worktops = mine.filter((f) => f.type === 'worktop');
  const appliances = mine.filter((f) => ['fridge', 'freezer', 'fridge_freezer', 'dishwasher', 'hob', 'oven', 'sink'].includes(f.type));
  if (!worktops.length) {
    // the wall with the appliance labels, otherwise the longest wall; windows are fine (sink under the window),
    // doors are not. The worktop runs into the corners.
    let best = null;
    for (const e of E) {
      const doors = e.openings.filter((o) => o.o.kind !== 'window').map((o) => [o.s0 - 0.1, o.s1 + 0.1]);
      const spans = freeIntervals(e.len, doors).sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]));
      const sp = spans[0];
      if (!sp) continue;
      const L = sp[1] - sp[0];
      if (L < 1.2) continue;
      const near = appliances.filter((f) => f.edge === e.i).length;
      const sc = Math.min(L, 4.5) + 2 * near + (e.openings.some((o) => o.o.kind === 'window') ? 0.3 : 0);
      if (!best || sc > best.sc) best = { e, sp, sc };
    }
    if (best) {
      const L = Math.min(best.sp[1] - best.sp[0], 4.8);
      const s0 = best.sp[0];
      /** @type {any} */ const wt = fixtureOnEdge('worktop', best.e, s0 + L / 2, room, { w: L, d: 0.6 });
      wt.s0 = s0; wt.s1 = s0 + L;
      out.push(wt);
      worktops = [wt];
    }
  }
  const wt = worktops[0];
  if (!wt) return out;
  const e = E[wt.edge] ?? nearestEdge(E, wt)?.e;
  if (!e) return out;
  const s0 = wt.s0 ?? wt.s - wt.w / 2, s1 = wt.s1 ?? wt.s + wt.w / 2;
  const L = s1 - s0;
  const taken = appliances.filter((f) => f.edge === e.i).map((f) => [f.s - (f.w ?? 0.6) / 2, f.s + (f.w ?? 0.6) / 2]);
  const free = (s, w) => s - w / 2 >= s0 - 0.01 && s + w / 2 <= s1 + 0.01 && !taken.some(([a, b]) => s + w / 2 > a + 0.01 && s - w / 2 < b - 0.01);
  const place = (type, prefer) => {
    if (has([...mine, ...out], type)) return;
    for (const s of prefer) if (free(s, 0.6)) { const f = fixtureOnEdge(type, e, s, room); out.push(f); taken.push([s - 0.3, s + 0.3]); return; }
  };
  const win = e.openings.find((o) => o.o.kind === 'window' && o.s > s0 && o.s < s1);
  const sinkAt = win ? win.s : s0 + L * 0.55;
  const steps = (from, dir) => Array.from({ length: 12 }, (_, i) => from + dir * i * 0.3);
  // fridge at the end away from the sink, sink (under the window), dishwasher beside the sink, hob ≥ 0.6 m from the sink
  if (!has([...mine, ...out], 'fridge', 'fridge_freezer')) {
    const endA = s0 + 0.3, endB = s1 - 0.3;
    const far = Math.abs(endA - sinkAt) > Math.abs(endB - sinkAt) ? [endA, endB] : [endB, endA];
    place('fridge_freezer', [...far, ...steps(far[0], far[0] < sinkAt ? 1 : -1)]);
  }
  place('sink', [sinkAt, ...steps(sinkAt, 1), ...steps(sinkAt, -1)]);
  const sink = [...mine, ...out].find((f) => f.type === 'sink');
  const ss = sink?.s ?? sinkAt;
  const fridge = [...mine, ...out].find((f) => ['fridge', 'fridge_freezer'].includes(f.type) && f.edge === e.i);
  const towardFridge = fridge ? Math.sign(fridge.s - ss) || 1 : 1;
  place('dishwasher', [ss + towardFridge * 0.6, ss - towardFridge * 0.6, ...steps(ss, towardFridge).slice(2), ...steps(ss, -towardFridge).slice(2)]);
  // hob ≥ 0.6 m from the sink if possible, otherwise any free place on the worktop (small kitchens)
  // and not under a window: a curtain or an open window over a hob (practice); under one only when nothing else is free
  const hobAt = [...steps(ss - towardFridge * 1.2, -towardFridge), ...steps(ss + towardFridge * 1.5, towardFridge),
    ...Array.from({ length: Math.floor(L / 0.05) }, (_, i) => s0 + 0.3 + i * 0.05)];
  const glass = (s) => e.openings.some((o) => o.o.kind === 'window' && s + 0.3 > o.s0 && s - 0.3 < o.s1);
  place('hob', [...hobAt.filter((s) => !glass(s)), ...hobAt]);
  // island: a separate fixture if the room is deep enough and none is drawn
  return out;
}

function furnishWet(floor, room, rules, E, mine) {
  const out = [];
  const t = room.type;
  const doors = E.flatMap((e) => e.openings.filter((o) => o.o.kind !== 'window').map((o) => posOn(e, o.s)));
  const corners = room.poly;
  const farCorner = corners.slice().sort((p, q) => Math.min(...doors.map((d) => dist(q, d)), 99) - Math.min(...doors.map((d) => dist(p, d)), 99))[0];
  if ((t === 'bathroom' || t === 'bathroom_laundry') && !has(mine, 'shower', 'bath')) {
    // shower in the corner farthest from the door
    const c = centroid(room.poly);
    const dir = { x: Math.sign(c.x - farCorner.x), y: Math.sign(c.y - farCorner.y) };
    out.push({ id: uid('x'), type: 'shower', x: farCorner.x + dir.x * 0.45, y: farCorner.y + dir.y * 0.45, w: 0.9, d: 0.9, rot: 0, roomId: room.id, origin: 'rule:furnish.shower' });
  }
  const wetSpot = [...mine, ...out].find((f) => f.type === 'shower' || f.type === 'bath');
  const awayFromShower = (e, sp) => {
    const s = (sp[0] + sp[1]) / 2;
    return wetSpot ? dist(posOn(e, s), wetSpot) : 0;
  };
  const placeAway = (type, need = 0.6) => {
    if (has([...mine, ...out], type)) return;
    let best = null;
    for (const e of E) {
      const taken = [...mine, ...out].filter((f) => f.edge === e.i && f.s != null).map((f) => [f.s - f.w / 2, f.s + f.w / 2]);
      for (const sp of freeSpans(e, room, rules, taken)) {
        if (sp[1] - sp[0] < need) continue;
        const sc = awayFromShower(e, sp);
        if (!best || sc > best.sc) best = { e, sp, sc };
      }
    }
    if (best) {
      // the end of the span farthest from the shower
      const a = best.sp[0] + need / 2, b = best.sp[1] - need / 2;
      const s = wetSpot && dist(posOn(best.e, a), wetSpot) > dist(posOn(best.e, b), wetSpot) ? a : b;
      out.push(fixtureOnEdge(type, best.e, s, room));
    }
  };
  if (t === 'wc' || t === 'bathroom') { placeAway('washbasin'); if (t === 'wc') placeAway('toilet', 0.5); }
  if (t === 'bathroom_laundry' || t === 'laundry') placeAway('washing_machine');
  if (t === 'laundry') placeAway('tumble_dryer');
  if (t === 'bathroom_laundry') placeAway('washbasin');
  return out;
}

export { WET_ROOMS };

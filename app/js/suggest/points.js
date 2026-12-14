// Points per room: lights, switches, outlets, window outlets, kitchen, wet rooms, data. Swedish practice:
// rules/placement.yaml + rules/room_types.yaml (sources in docs/suggestion-rules.md).
import { POINT_TYPES, WINDOW_OUTLET_ROOMS, WET_ROOMS, APPLIANCES } from '../core/types.js';
import { area, perimeter, centroid, dist, add, mul, sub, dot, bbox, pointInPoly } from '../core/geom.js';
import { uid } from '../core/model.js';
import { zoneFn } from '../core/zones.js';

export { zoneFn };
import { roomEdges, posOn, facing, freeSpans, hingeSide, nearestEdge } from './roomgeo.js';

const OUTLETS = new Set(['outlet', 'worktop_outlet', 'appliance']);

/** Make a wall point on edge e at s. */
export function wallPoint(type, e, s, h, room, extra = {}) {
  const p = posOn(e, s);
  return {
    id: uid('p'), type, x: p.x, y: p.y, angle: facing(e), h, roomId: room.id, wallId: e.wall?.id ?? null,
    edge: e.i, s, origin: `rule:${extra.rule ?? type}`, ...extra,
  };
}

export function ceilingPoint(type, p, room, extra = {}) {
  return { id: uid('p'), type, x: p.x, y: p.y, angle: 0, h: null, roomId: room.id, origin: `rule:${extra.rule ?? type}`, ...extra };
}

/** Context for one room: geometry, the fixtures in it, points so far, and placement helpers. */
export class RoomPlanner {
  constructor({ project, floor, room, rules, fixtures, points }) {
    Object.assign(this, { project, floor, room, rules, settings: project.settings });
    this.E = roomEdges(floor, room);
    this.fixtures = fixtures.filter((f) => f.roomId === room.id || pointInPoly(f, room.poly));
    this.points = points; // all points of the floor (existing + new)
    this.added = [];
    this.zone = zoneFn(this.fixtures, rules);
    this.cl = rules.placement.clearances;
    this.H = rules.placement.heights;
  }

  mine(types) { return this.points.filter((p) => p.roomId === this.room.id && (!types || types.includes(p.type))); }

  add(p) { this.points.push(p); this.added.push(p); return p; }

  /** Blocked spans on edge e for low wall points (furniture against the wall, stove, worktop). */
  blockedLow(e) {
    const out = [];
    for (const f of this.fixtures) {
      if (f.edge !== e.i || f.s == null) continue;
      if (['bed_double', 'bed_single', 'worktop', 'sofa', 'fridge', 'fridge_freezer', 'freezer', 'dishwasher', 'washing_machine', 'tumble_dryer', 'shower', 'bath', 'toilet', 'stairs'].includes(f.type))
        out.push([f.s - f.w / 2, f.s + f.w / 2]);
    }
    for (const f of this.fixtures.filter((x) => x.type === 'wood_stove')) {
      // keep outlets ≥ 0.5 m from the stove
      const c = nearestEdge([e], f);
      if (c && c.d < f.d + 0.6) out.push([c.s - f.w / 2 - 0.5, c.s + f.w / 2 + 0.5]);
    }
    return out;
  }

  /** Is position s on edge e free for a new wall point at height h (spacing to other points, zones)? */
  freeAt(e, s, h, minSpacing = this.cl.min_outlet_spacing, types = null) {
    const p = posOn(e, s);
    if (WET_ROOMS.has(this.room.type) && this.zone(p, h) > 0) return false;
    for (const q of this.mine()) {
      if (q.h == null || (types && !types.includes(q.type))) continue;
      if (dist(p, q) < minSpacing && Math.abs((q.h ?? 0) - h) < 0.5) return false;
    }
    return true;
  }

  spans(e, low = true, extra = []) {
    return freeSpans(e, this.room, this.rules, [...(low ? this.blockedLow(e) : []), ...extra]);
  }

  /** Best position in a span near `target`, respecting spacing. */
  nearest(e, target, h, low = true, minSpacing) {
    let best = null;
    for (const [a, b] of this.spans(e, low)) {
      for (let s = a; s <= b + 1e-9; s += 0.05) {
        if (!this.freeAt(e, s, h, minSpacing)) continue;
        const d = Math.abs(s - target);
        if (!best || d < best.d) best = { s, d };
      }
    }
    return best?.s ?? null;
  }

  doors() {
    return this.E.flatMap((e) => e.openings.filter((o) => o.o.kind !== 'window').map((op) => ({ e, op })));
  }
}

/** Main door of a room: to a hall/entrance, else exterior, else the widest. */
function mainDoor(pl) {
  const ds = pl.doors();
  if (!ds.length) return null;
  const score = ({ e, op }) => (e.neighbour && ['hall', 'entrance', 'stairs'].includes(e.neighbour.type) ? 3 : 0) + (e.exterior ? 1 : 0) + op.o.width;
  return ds.sort((p, q) => score(q) - score(p))[0];
}

/** Latch-side position next to a door, for a switch. Returns s or null. */
function latchPos(pl, e, op, extra = 0) {
  const off = pl.cl.switch_from_door_frame + 0.04 + extra;
  const hinge = hingeSide(e, op);
  const cands = hinge === 'start' ? [op.s1 + off, op.s0 - off] : [op.s0 - off, op.s1 + off];
  for (const s of cands) {
    if (s < 0.05 || s > e.len - 0.05) continue;
    if (e.openings.some((o) => o !== op && s > o.s0 - 0.05 && s < o.s1 + 0.05)) continue;
    if (WET_ROOMS.has(pl.room.type) && pl.zone(posOn(e, s), pl.H.switch.default) > 0) continue;
    return s;
  }
  return null;
}

/** Door close to a corner: a position on the adjacent wall, 0.2 m from the corner. Returns { e, s } or null. */
function cornerPos(pl, e, op) {
  const n = pl.E.length;
  const sides = [];
  if (op.s0 < 0.5) sides.push({ e: pl.E[(e.i - 1 + n) % n], at: 'end', d: op.s0 });
  if (op.s1 > e.len - 0.5) sides.push({ e: pl.E[(e.i + 1) % n], at: 'start', d: e.len - op.s1 });
  sides.sort((a, b) => a.d - b.d);
  for (const { e: side, at } of sides) {
    for (const off of [0.2, 0.35, 0.5]) {
      const s = at === 'end' ? side.len - off : off;
      if (s < 0.05 || s > side.len - 0.05) continue;
      if (side.openings.some((o) => s > o.s0 - 0.05 && s < o.s1 + 0.05)) continue;
      if (WET_ROOMS.has(pl.room.type) && pl.zone(posOn(side, s), pl.H.switch.default) > 0) continue;
      return { e: side, s };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------

export function lights(pl) {
  const { room, rules } = pl;
  const A = area(room.poly);
  const c = centroid(room.poly);
  const ceil = pl.mine(['ceiling']);
  if (ceil.length) return ceil;
  const out = [];
  const rr = rules.rooms.rooms[room.type] ?? {};
  const bb = bbox(room.poly);
  const long = Math.max(bb.w, bb.h);
  if (room.type === 'hall' || room.type === 'garage') {
    const n = Math.max(1, Math.round(long / rules.placement.counts.ceiling_per_hall_length));
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n;
      const p = bb.w >= bb.h ? { x: bb.x0 + bb.w * f, y: c.y } : { x: c.x, y: bb.y0 + bb.h * f };
      out.push(pl.add(ceilingPoint('ceiling', pointInPoly(p, room.poly) ? p : c, room, { rule: 'lights.hall' })));
    }
    return out;
  }
  const anchor = pl.fixtures.find((f) => f.type === 'island') ?? pl.fixtures.find((f) => f.type === 'table');
  if (room.type === 'living' && A > rules.placement.counts.living_second_ceiling_m2) {
    for (const f of [0.3, 0.7]) {
      const p = bb.w >= bb.h ? { x: bb.x0 + bb.w * f, y: c.y } : { x: c.x, y: bb.y0 + bb.h * f };
      out.push(pl.add(ceilingPoint('ceiling', p, room, { rule: 'lights.living' })));
    }
    return out;
  }
  if (rr.ceiling_points?.count === 0) return out;
  out.push(pl.add(ceilingPoint('ceiling', anchor ? { x: anchor.x, y: anchor.y } : c, room, { rule: anchor ? `lights.above_${anchor.type}` : 'lights.centre' })));
  return out;
}

export function switches(pl, lightPts) {
  const { room } = pl;
  if (pl.mine(['switch', 'switch2', 'dimmer']).some((p) => p.pinned)) return;
  if (!lightPts.length) return;
  const md = mainDoor(pl);
  if (!md) return;
  const ds = pl.doors();
  const passage = ['hall', 'entrance', 'stairs'].includes(room.type) ||
    (ds.length >= 2 && Math.max(...ds.map((d) => dist(posOn(d.e, d.op.s), posOn(md.e, md.op.s)))) > 3);
  const targets = lightPts.map((p) => p.id);
  let sMain = latchPos(pl, md.e, md.op);
  let swE = md.e;
  if (sMain == null) {
    // door tight in a corner: the switch goes on the side wall, just round the corner
    const c = cornerPos(pl, md.e, md.op);
    // wet room without a place outside the zones: the switch goes outside, beside the door (common practice)
    if (!c) return md.e.neighbour ? outsideSwitch(pl, md, targets) : undefined;
    swE = c.e; sMain = c.s;
  }
  if (passage && ds.length >= 2) {
    const far = ds.filter((d) => d !== md).sort((p, q) => dist(posOn(q.e, q.op.s), posOn(md.e, md.op.s)) - dist(posOn(p.e, p.op.s), posOn(md.e, md.op.s)))[0];
    const sFar = latchPos(pl, far.e, far.op);
    const a = pl.add(wallPoint('switch2', swE, sMain, pl.H.switch.default, room, { controls: targets, rule: 'switch.two_way' }));
    if (sFar != null) {
      const b = pl.add(wallPoint('switch2', far.e, sFar, pl.H.switch.default, room, { controls: targets, rule: 'switch.two_way' }));
      a.partner = b.id; b.partner = a.id;
    } else a.type = 'switch';
  } else {
    pl.add(wallPoint('switch', swE, sMain, pl.H.switch.default, room, { controls: targets, rule: 'switch.door' }));
  }
  // a single outlet immediately below the switch at the entrance door (vacuum cleaner)
  const obs = pl.settings.outletBelowSwitch;
  const roomsBelow = pl.rules.placement.outlet_below_switch.rooms;
  if ((obs === 'all' && !WET_ROOMS.has(room.type)) || (obs === 'kitchen_hall' && roomsBelow.includes(room.type)))
    pl.add(wallPoint('outlet', swE, sMain, pl.rules.placement.outlet_below_switch.height, room, { sockets: 1, rule: 'outlet.below_switch' }));
}

/** Switch on the other side of the door, in the neighbouring room. */
function outsideSwitch(pl, md, targets) {
  const { e, op } = md;
  const t = e.wall?.thickness ?? 0.1;
  const hinge = hingeSide(e, op);
  // the latch side seen from the neighbour is the same position along the wall
  for (const s of hinge === 'start' ? [op.s1 + 0.14, op.s0 - 0.14] : [op.s0 - 0.14, op.s1 + 0.14]) {
    if (s < 0.1 || s > e.len - 0.1 || e.openings.some((o) => o !== op && s > o.s0 - 0.05 && s < o.s1 + 0.05)) continue;
    const p = add(posOn(e, s), mul(e.normal, -t));
    return pl.add({ id: uid('p'), type: 'switch', x: p.x, y: p.y, angle: facing(e) + 180, h: pl.H.switch.default, roomId: e.neighbour.id, forRoomId: pl.room.id, controls: targets, origin: 'rule:switch.outside_wet_room', label: `${pl.room.name ?? 'Wet room'} light` });
  }
  return null;
}

/** Outdoor light, switch and outlet at each exterior door of the room. */
export function exteriorDoors(pl, mainEntranceRoomId) {
  const { room } = pl;
  for (const d of pl.doors().filter((x) => x.e.exterior || x.op.o.exterior)) {
    const { e, op } = d;
    const t = e.wall?.thickness ?? 0.3;
    const hinge = hingeSide(e, op);
    const sOut = hinge === 'start' ? op.s1 + 0.3 : op.s0 - 0.3;
    const out = add(posOn(e, Math.max(0.1, Math.min(e.len - 0.1, sOut))), mul(e.normal, -t));
    const light = pl.add({ id: uid('p'), type: 'outdoor_light', x: out.x, y: out.y, angle: facing(e) + 180, h: pl.H.outdoor_light.default, roomId: room.id, outdoor: true, origin: 'rule:outdoor.light' });
    const sIn = latchPos(pl, e, op, 0.09) ?? latchPos(pl, e, op);
    if (sIn != null) pl.add(wallPoint('switch', e, sIn, pl.H.switch.default, room, { controls: [light.id], rule: 'switch.outdoor', label: 'Outdoor light' }));
    const patio = ['living', 'dining', 'kitchen'].includes(room.type);
    if (room.id === mainEntranceRoomId || patio || ['entrance', 'hall', 'garage', 'outbuilding'].includes(room.type)) {
      const sO = hinge === 'start' ? op.s1 + 0.6 : op.s0 - 0.6;
      const po = add(posOn(e, Math.max(0.1, Math.min(e.len - 0.1, sO))), mul(e.normal, -t));
      pl.add({ id: uid('p'), type: 'outdoor_outlet', x: po.x, y: po.y, angle: facing(e) + 180, h: pl.H.outdoor_outlet.default, roomId: room.id, outdoor: true, origin: 'rule:outdoor.outlet' });
    }
  }
}

export function windowOutlets(pl) {
  const { room, settings } = pl;
  if (settings.windowControl === 'none' || !WINDOW_OUTLET_ROOMS.has(room.type)) return;
  const worktop = pl.fixtures.filter((f) => f.type === 'worktop');
  for (const e of pl.E) {
    for (const op of e.openings.filter((o) => o.o.kind === 'window')) {
      if (worktop.some((w) => w.edge === e.i && op.s > (w.s0 ?? w.s - w.w / 2) - 0.1 && op.s < (w.s1 ?? w.s + w.w / 2) + 0.1)) continue;
      if (pl.mine(['window_outlet']).some((p) => p.edge === e.i && Math.abs(p.s - op.s) < op.o.width)) continue;
      const h = Math.max(0.3, (op.o.sill ?? 0.9) + pl.rules.placement.heights.window_outlet.relative_to_sill);
      const off = pl.cl.window_outlet_from_frame;
      const cands = [op.s1 + off, op.s0 - off].filter((s) => s > pl.cl.from_inside_corner && s < e.len - pl.cl.from_inside_corner);
      const spans = pl.spans(e, false);
      // prefer the side away from the nearest corner (more wall to stand a lamp in front of)
      cands.sort((a, b) => Math.min(b, e.len - b) - Math.min(a, e.len - a));
      const s = cands.find((x) => spans.some(([a, b]) => x >= a && x <= b) && pl.freeAt(e, x, h, 0.3));
      if (s != null) pl.add(wallPoint('window_outlet', e, s, h, room, { rule: 'outlet.window', windowId: op.o.id }));
    }
  }
}

/** Points that follow from the furniture and appliances. */
export function fixturePoints(pl) {
  const { room, H } = pl;
  const E = pl.E;
  const onEdge = (f) => E[f.edge] ?? nearestEdge(E, f)?.e;
  for (const f of pl.fixtures) {
    const e = onEdge(f);
    if (!e) continue;
    const s = f.s ?? nearestEdge([e], f).s;
    const at = (type, ss, h, extra = {}) => {
      ss = Math.max(0.1, Math.min(e.len - 0.1, ss));
      if (pl.mine().some((p) => p.fixtureId === f.id && p.type === type && p.pinned)) return null;
      return pl.add(wallPoint(type, e, ss, h, room, { fixtureId: f.id, ...extra }));
    };
    switch (f.type) {
      case 'bed_double':
        at('outlet', s - f.w / 2 - 0.25, pl.rules.placement.heights.bedside?.default ?? 0.7, { rule: 'outlet.bedside' });
        at('outlet', s + f.w / 2 + 0.25, pl.rules.placement.heights.bedside?.default ?? 0.7, { rule: 'outlet.bedside' });
        break;
      case 'bed_single': {
        const side = s - f.w / 2 > e.len - (s + f.w / 2) ? -1 : 1;
        at('outlet', s + side * (f.w / 2 + 0.25), pl.rules.placement.heights.bedside?.default ?? 0.7, { rule: 'outlet.bedside' });
        break;
      }
      case 'tv': {
        at('outlet', s, H.outlet.default, { sockets: 6, label: 'TV', rule: 'outlet.tv_place' });
        at('outlet', s, H.tv_high.default, { sockets: 2, label: 'TV (wall)', rule: 'outlet.tv_wall' });
        if (pl.settings.data) at('data', s + 0.25, H.data.default, { ports: 2, rule: 'data.tv' });
        break;
      }
      case 'sofa': {
        const ss = pl.nearest(e, s + f.w / 2 + 0.2, H.outlet.default);
        if (ss != null) at('outlet', ss, H.outlet.default, { rule: 'outlet.sofa' });
        break;
      }
      case 'desk':
        at('outlet', s - 0.3, H.outlet.default, { rule: 'outlet.desk' });
        if (pl.settings.data) at('data', s + 0.3, H.data.default, { ports: 2, rule: 'data.desk' });
        break;
      case 'fridge': case 'freezer': case 'fridge_freezer':
        at('appliance', s, H.fridge.default, { appliance: f.type, rule: 'appliance.fridge' });
        break;
      case 'dishwasher': {
        // in the adjacent (sink) cabinet
        const sink = pl.fixtures.find((x) => x.type === 'sink' && x.edge === f.edge);
        at('appliance', sink ? sink.s + Math.sign(f.s - sink.s) * 0.15 : s + 0.45, H.dishwasher.default, { appliance: 'dishwasher', rule: 'appliance.dishwasher' });
        break;
      }
      case 'hob': {
        // beside the hob, behind the plinth/next cabinet, not directly behind it; hood above
        at('hob', s + 0.45, H.hob.default, { appliance: 'hob', rule: 'appliance.hob' });
        at('fixed', s, H.hood.default, { appliance: 'hood', rule: 'appliance.hood' });
        break;
      }
      case 'oven': at('appliance', s + 0.4, 0.75, { appliance: 'oven', rule: 'appliance.oven' }); break;
      case 'microwave': at('appliance', s, 1.6, { appliance: 'microwave', rule: 'appliance.microwave' }); break;
      case 'washing_machine': case 'tumble_dryer': {
        // outlet outside zone 2 (washing machine may stand in zone 2 with a plug if the outlet is outside it)
        const h = H.washing_machine.default;
        let ss = null;
        for (let d = 0; d <= 1.5 && ss == null; d += 0.05) {
          for (const c of [s + d, s - d]) if (c > 0.15 && c < e.len - 0.15 && pl.zone(posOn(e, c), h) === 0 && !e.openings.some((o) => c > o.s0 - 0.1 && c < o.s1 + 0.1)) { ss = c; break; }
        }
        // no place outside zone 2: fixed connection (allowed in zones 1–2 with the right IP class)
        if (ss == null) at('fixed', s, h, { appliance: f.type, rule: 'appliance.washer_fixed' });
        else at('appliance', ss, h, { appliance: f.type, rule: 'appliance.washer' });
        break;
      }
      case 'water_heater': at('fixed', s, H.water_heater.default, { appliance: 'water_heater', rule: 'appliance.water_heater' }); break;
      case 'heat_pump': at('fixed', s, 1.5, { appliance: 'heat_pump', rule: 'appliance.heat_pump' }); break;
      case 'washbasin': {
        const h = H.mirror_outlet.default;
        const ss = [s + 0.45, s - 0.45].find((x) => x > 0.15 && x < e.len - 0.15 && pl.zone(posOn(e, x), h) === 0);
        if (ss != null) at('outlet', ss, h, { rule: 'outlet.mirror', label: 'Mirror' });
        if (room.type !== 'wc' || area(room.poly) > 2) at('wall_light', s, 1.9, { rule: 'light.mirror' });
        break;
      }
      case 'parking':
        break;
      default:
    }
  }
}

export function kitchen(pl) {
  const { room, H } = pl;
  if (room.type !== 'kitchen') return;
  for (const wt of pl.fixtures.filter((f) => f.type === 'worktop')) {
    const e = pl.E[wt.edge] ?? nearestEdge(pl.E, wt)?.e;
    if (!e) continue;
    const s0 = wt.s0 ?? wt.s - wt.w / 2, s1 = wt.s1 ?? wt.s + wt.w / 2;
    const keep = pl.fixtures.filter((f) => ['hob', 'sink'].includes(f.type) && f.edge === e.i).map((f) => [f.s - pl.cl.hob_sink_keepout, f.s + pl.cl.hob_sink_keepout]);
    const win = e.openings.filter((o) => o.o.kind === 'window').map((o) => [o.s0 - 0.05, o.s1 + 0.05]);
    const tall = pl.fixtures.filter((f) => ['fridge', 'fridge_freezer', 'freezer'].includes(f.type) && f.edge === e.i).map((f) => [f.s - f.w / 2, f.s + f.w / 2]);
    const blocked = [...keep, ...win, ...tall];
    const ok = (s) => s >= s0 + 0.15 && s <= s1 - 0.15 && !blocked.some(([a, b]) => s > a && s < b);
    const maxGap = pl.rules.placement.counts.worktop_spacing_max;
    // walk along the worktop and put an outlet whenever the gap since the last one would exceed the max spacing
    let last = s0 - maxGap / 2;
    const placed = [];
    for (let s = s0 + 0.2; s <= s1 - 0.15; s += 0.05) {
      if (!ok(s)) continue;
      const nextOk = (() => { for (let t = s + 0.05; t <= Math.min(s1 - 0.15, s + 0.4); t += 0.05) if (ok(t)) return true; return false; })();
      if (s - last >= maxGap || (!nextOk && s - last >= maxGap * 0.5)) {
        placed.push(pl.add(wallPoint('worktop_outlet', e, s, H.worktop_outlet.default, room, { rule: 'outlet.worktop' })));
        last = s;
      }
    }
    if (!placed.length) {
      const s = [s0 + 0.3, s1 - 0.3, (s0 + s1) / 2].find(ok);
      if (s != null) placed.push(pl.add(wallPoint('worktop_outlet', e, s, H.worktop_outlet.default, room, { rule: 'outlet.worktop' })));
    }
    if (!placed.length) {
      // small kitchen, the worktop wall is full (window, sink, hob, fridge): on the side wall where the
      // worktop runs into the corner, 0.3 m from the corner
      const n = pl.E.length;
      const ends = [];
      if (s0 < 0.2) ends.push({ e: pl.E[(e.i - 1 + n) % n], at: 'end' });
      if (s1 > e.len - 0.2) ends.push({ e: pl.E[(e.i + 1) % n], at: 'start' });
      const nearTall = (x) => tall.some(([a, b]) => (x.at === 'end' ? a < s0 + 0.2 : b > s1 - 0.2));
      ends.sort((a, b) => nearTall(a) - nearTall(b));
      for (const { e: side, at } of ends) {
        const s = at === 'end' ? side.len - 0.3 : 0.3;
        if (side.len < 0.6 || side.openings.some((o) => s > o.s0 - 0.1 && s < o.s1 + 0.1)) continue;
        placed.push(pl.add(wallPoint('worktop_outlet', side, s, H.worktop_outlet.default, room, { rule: 'outlet.worktop_side' })));
        break;
      }
    }
    // under-cabinet lighting with its own switch at the end of the worktop
    const uc = pl.add(wallPoint('under_cabinet', e, (s0 + s1) / 2, H.under_cabinet.default, room, { rule: 'light.under_cabinet' }));
    const sw = [s0 + 0.12, s1 - 0.12].find((s) => ok(s) || !win.some(([a, b]) => s > a && s < b));
    if (sw != null) pl.add(wallPoint('switch', e, sw, H.worktop_outlet.default, room, { controls: [uc.id], rule: 'switch.under_cabinet', label: 'Worktop light' }));
  }
  for (const isl of pl.fixtures.filter((f) => f.type === 'island')) {
    pl.add({ id: uid('p'), type: 'outlet', x: isl.x, y: isl.y + (isl.d ?? 0.9) / 2 - 0.05, angle: 90, h: 0.3, roomId: room.id, island: true, origin: 'rule:outlet.island', label: 'Island' });
  }
}

export function wetRoom(pl) {
  const { room, H } = pl;
  if (!WET_ROOMS.has(room.type)) return;
  const hasWindow = pl.E.some((e) => e.openings.some((o) => o.o.kind === 'window'));
  if ((room.type !== 'wc' || !hasWindow) && room.type !== 'sauna' && !pl.mine(['fixed']).some((p) => p.appliance === 'fan')) {
    // extract fan high on the wall farthest from the door
    const d = pl.doors()[0];
    const dp = d ? posOn(d.e, d.op.s) : centroid(room.poly);
    let best = null;
    for (const e of pl.E) for (const [a, b] of pl.spans(e, false)) {
      const s = (a + b) / 2, p = posOn(e, s), dd = dist(p, dp);
      if (!best || dd > best.dd) best = { e, s, dd };
    }
    if (best) pl.add(wallPoint('fixed', best.e, best.s, H.fan.default, room, { appliance: 'fan', rule: 'appliance.fan' }));
  }
}

/** Fill outlets up to the room's count: one per furnishable wall, then spread evenly. */
export function fillOutlets(pl) {
  const { room, rules, H } = pl;
  const rr = rules.rooms.rooms[room.type] ?? {};
  const o = rr.outlets ?? {};
  const perim = perimeter(room.poly);
  let target = 0;
  const byLength = Math.ceil(perim / rules.placement.counts.wall_length_per_outlet);
  switch (room.type) {
    case 'living': case 'bedroom': case 'dining': case 'office': target = Math.max(o.min ?? 2, byLength); break;
    case 'kitchen': target = Math.max(3, byLength); break;
    case 'hall': target = Math.max(1, Math.round(perim / 5)); break;
    case 'entrance': target = o.count ?? 3; break;
    case 'storage': case 'technical': target = 1; break;
    case 'garage': case 'outbuilding': target = Math.max(o.min ?? 2, Math.ceil(perim / 4)); break;
    case 'laundry': target = 1; break;
    default: target = 0;
  }
  if (!target) return;
  const count = () => pl.mine([...OUTLETS]).filter((p) => p.type !== 'appliance').reduce((n, p) => n + ((p.sockets ?? 2) >= 4 ? 2 : 1), 0);
  const h = H.outlet.default;
  const cands = [];
  for (const e of pl.E) for (const [a, b] of pl.spans(e, true)) {
    for (let s = a; s <= b + 1e-9; s += 0.1) cands.push({ e, s, span: [a, b], inner: !e.exterior });
  }
  if (!cands.length) return;
  // entrance: the charging place, three outlets together on the longest inner span
  if (room.type === 'entrance') {
    const best = cands.filter((c) => c.span[1] - c.span[0] >= 0.8).sort((p, q) => (q.inner - p.inner) || ((q.span[1] - q.span[0]) - (p.span[1] - p.span[0])))[0];
    if (best) {
      const mid = (best.span[0] + best.span[1]) / 2;
      for (const off of [-0.35, 0, 0.35]) if (count() < target && pl.freeAt(best.e, mid + off, h, 0.3)) pl.add(wallPoint('outlet', best.e, mid + off, h, room, { rule: 'outlet.charging' }));
    }
  }
  // one outlet on each furnishable wall section without one
  const minWall = pl.cl.furnishable_wall_min;
  if (room.type !== 'entrance') {
    const spans = new Map();
    for (const c of cands) spans.set(`${c.e.i}:${c.span[0]}`, c);
    for (const c of spans.values()) {
      if (count() >= Math.max(target, 1) + 3) break;
      const [a, b] = c.span;
      if (b - a < minWall) continue;
      const has = pl.mine().some((p) => p.edge === c.e.i && p.s >= a - 0.05 && p.s <= b + 0.05 && (OUTLETS.has(p.type) || p.type === 'window_outlet'));
      if (has) continue;
      // inner walls: middle; otherwise 0.25 m from the end nearest a corner (behind furniture is less likely)
      const s = pl.nearest(c.e, (a + b) / 2, h);
      if (s != null) pl.add(wallPoint('outlet', c.e, s, h, room, { rule: 'outlet.furnishable_wall' }));
    }
  }
  // farthest-point fill
  let guard = 0;
  while (count() < target && guard++ < 50) {
    let best = null;
    const others = pl.mine().filter((p) => p.h != null && p.h < 1.3);
    for (const c of cands) {
      if (!pl.freeAt(c.e, c.s, h)) continue;
      const p = posOn(c.e, c.s);
      const d = others.length ? Math.min(...others.map((q) => dist(p, q))) : 10;
      const sc = d + (c.inner ? 0.3 : 0);
      if (!best || sc > best.sc) best = { ...c, sc };
    }
    if (!best) break;
    pl.add(wallPoint('outlet', best.e, best.s, h, room, { rule: 'outlet.spread' }));
  }
}

export function dataPoints(pl) {
  const { room, settings, H } = pl;
  if (!settings.data) return;
  const want = { living: 1, bedroom: 1, office: 1, kitchen: 1, dining: 1, garage: 1 }[room.type] ?? 0;
  if (!want || pl.mine(['data']).length >= want) return;
  // next to an outlet, preferring one that is not at a bed side
  const anchors = pl.mine(['outlet']).filter((p) => p.edge != null && !(p.rule ?? p.origin ?? '').includes('bedside') && (p.h ?? 0) < 0.5);
  for (const a of anchors) {
    const e = pl.E[a.edge];
    if (!e) continue;
    for (const off of [0.2, -0.2, 0.35, -0.35]) {
      const s = a.s + off;
      if (s > 0.15 && s < e.len - 0.15 && pl.freeAt(e, s, H.data.default, 0.12) && pl.spans(e, true).some(([x, y]) => s >= x && s <= y)) {
        pl.add(wallPoint('data', e, s, H.data.default, room, { ports: 2, rule: 'data.room' }));
        return;
      }
    }
  }
}

export { APPLIANCES, POINT_TYPES, sub, dot };

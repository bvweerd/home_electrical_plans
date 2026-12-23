// Worked examples and boundary cases of the electrical rules. The numbers are calculated by hand here, not with
// the app's own functions. Sources per rule: docs/swedish-standards.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rules, run, circuits, codes, outlet, appliance, project } from './helpers.mjs';
import { zoneFn } from '../app/js/core/zones.js';
import { suggestGeneration } from '../app/js/suggest/index.js';
import { analyse } from '../app/js/analysis/index.js';
import { normalise } from '../app/js/core/model.js';
import { encodeShare, decodeShare } from '../app/js/ui/store.js';
import { capacity } from '../app/js/analysis/protection.js';

const near = (got, want, tol, what) => assert.ok(Math.abs(got - want) <= tol, `${what}: ${got}, expected ${want} ± ${tol}`);
const find = (a, code) => a.checks.find((m) => m.code === code);

test('bathroom zones follow the rotation of the bath', () => {
  // a bath of 1.7 × 0.75 m along the y axis: its long side covers y ± 0.85, zone 2 reaches 0.6 m further
  const zone = zoneFn([{ type: 'bath', x: 0, y: 0, w: 1.7, d: 0.75, rot: 0 }], rules);
  assert.equal(zone({ x: 0, y: 1.4 }, 1), 2);
  assert.equal(zone({ x: 0, y: 1.5 }, 1), 0);
  assert.equal(zone({ x: 0.95, y: 0 }, 1), 2);
  assert.equal(zone({ x: 1.0, y: 0 }, 1), 0);
});

test('bathroom zones work for a fixture without its own size and end above 2.25 m', () => {
  const zone = zoneFn([{ type: 'bath', x: 0, y: 0, rot: 90 }], rules);
  assert.equal(zone({ x: 0, y: 0.9 }, 1), 2);
  assert.equal(zone({ x: 0, y: 0 }, 2.25), 1);
  assert.equal(zone({ x: 0, y: 0 }, 2.26), 0);
});

test('a shower without a tray has zone 1 up to 1.2 m from its centre', () => {
  const zone = zoneFn([{ type: 'shower', x: 0, y: 0, w: 0.9, d: 0.9 }], rules);
  assert.equal(zone({ x: 1.15, y: 0 }, 1), 1);
  assert.equal(zone({ x: 1.7, y: 0 }, 1), 2);
  assert.equal(zone({ x: 1.85, y: 0 }, 1), 0);
});

test('an outlet beside a shower is an error in every type of room', () => {
  const shower = { id: 's', type: 'shower', x: 2, y: 2, w: 0.9, d: 0.9, roomId: 'hall' };
  for (const type of ['bedroom', null]) {
    const a = run({ rooms: [{ id: 'r', type, rect: [4, 0, 8, 4] }], fixtures: [{ ...shower, x: 6, roomId: 'r' }], points: [outlet('o', 6.8, 2, { roomId: 'r' })] });
    assert.ok(codes(a, 'error').includes('zone'), `room type ${type}`);
  }
});

test('the consumer unit and a low ceiling light are checked against the zones', () => {
  const shower = { id: 's', type: 'shower', x: 1, y: 2, w: 0.9, d: 0.9, roomId: 'hall' };
  assert.ok(codes(run({ fixtures: [shower] }), 'error').includes('zone_panel'));
  const light = { id: 'l', type: 'ceiling', x: 1, y: 2, h: null, roomId: 'hall' };
  assert.ok(codes(run({ fixtures: [shower], points: [light], settings: { ceilingHeight: 2.2 } })).includes('zone_ip'));
  assert.ok(!codes(run({ fixtures: [shower], points: [light], settings: { ceilingHeight: 2.4 } })).includes('zone_ip'));
});

test('a panel on the dry side of a bathroom wall is no error, one on the wet side is', () => {
  // the rooms meet on the centre line of the wall, x = 4; the shower stands against it
  const rooms = [{ id: 'bath', type: 'bathroom', rect: [4, 0, 7, 3] }], fixtures = [{ id: 's', type: 'shower', x: 4.45, y: 2, w: 0.9, d: 0.9, roomId: 'bath' }];
  const at = (panel) => codes(run({ rooms, fixtures, panel: { x: 4, y: 2, ...panel } }), 'error').includes('zone_panel');
  assert.ok(!at({ angle: 180 }));
  assert.ok(at({ angle: 0 }));
  assert.ok(at({ angle: 180, roomId: 'bath' }));
  assert.ok(at({ angle: 180, x: 4.2 }));       // in the bathroom, whatever room it names
  assert.ok(at({ angle: null }));
  assert.ok(at({ angle: 180, roomId: null }));
});

test('a bathroom without a drawn shower or bath says that the zones are not checked', () => {
  const a = run({ rooms: [{ id: 'bath', type: 'bathroom', rect: [4, 0, 7, 3] }], points: [outlet('o', 5, 0, { roomId: 'bath' })] });
  assert.ok(codes(a, 'warn').includes('zone_unknown'));
});

test('outlets, switches and panels in a sauna are reported', () => {
  const a = run({ rooms: [{ id: 'sauna', type: 'sauna', rect: [4, 0, 6, 2] }], points: [outlet('o', 5, 0, { roomId: 'sauna' })] });
  assert.ok(codes(a, 'error').includes('sauna'));
});

test('TT: a sub-panel feed gets a 300 mA type S RCD, and none is an error', () => {
  const garage = { points: [outlet('g', 1, 0, { roomId: 'garage' })] };
  const auto = run({ settings: { earthing: 'TT' }, garage });
  assert.equal(circuits(auto).find((c) => c.kind === 'feed').feed.rcd, 'rcd300s');
  const none = run({ settings: { earthing: 'TT' }, garage: { ...garage, feed: { rcd: 'none' } } });
  assert.ok(codes(none, 'error').includes('tt_feed'));
  assert.ok(!codes(none).includes('feed_none'));
  assert.equal(circuits(run({ garage })).find((c) => c.kind === 'feed').feed.rcd, 'none');
});

test('TT: a group with the RCD switched off by the user is an error', () => {
  const a = run({ settings: { earthing: 'TT' }, points: [outlet('o', 1, 0)] });
  const key = circuits(a)[0].key;
  const b = run({ settings: { earthing: 'TT' }, points: [outlet('o', 1, 0)], overrides: { [key]: { rcd: 'none' } } });
  assert.ok(codes(b, 'error').includes('tt_rcd'));
});

test('design current of a dedicated appliance is its rated current', () => {
  // tumble dryer 2500 W / 230 V = 10.87 A: more than a 10 A breaker, so 16 A on 2.5 mm²
  const c = circuits(run({ points: [appliance('d', 'tumble_dryer')] })).find((x) => x.appliance === 'tumble_dryer');
  near(c.protection.ib, 10.9, 0.05, 'Ib');
  assert.equal(c.prot, 16);
  assert.equal(c.cable, '3G2.5');
  const key = c.key;
  assert.ok(codes(run({ points: [appliance('d', 'tumble_dryer')], overrides: { [key]: { prot: 10 } } }), 'warn').includes('ib'));
});

test('design current of a feed is the demand of the sub-panel, with the EV charger in full', () => {
  // 11 kW three-phase: 11000 / (√3 × 400) = 15.88 A per phase
  const a = run({ garage: { points: [{ id: 'ev', type: 'ev_charger', appliance: 'ev', x: 0, y: 3, h: 1.2, angle: 180, outdoor: true, roomId: 'garage' }] } });
  near(circuits(a).find((c) => c.kind === 'feed').protection.ib, 15.9, 0.1, 'Ib of the feed');
});

test('a cable that cannot carry its breaker is an error', () => {
  // 3G1.5 in an insulated wall (method A1) carries 14.5 A
  const key = circuits(run({ points: [outlet('o', 1, 0)] }))[0].key;
  const over = (o, settings) => run({ settings, points: [outlet('o', 1, 0)], overrides: { [key]: o } });
  assert.ok(codes(over({ prot: 16 }), 'error').includes('iz'));
  assert.ok(!codes(over({ prot: 16 }, { installMethod: 'C' }), 'error').includes('iz'));
  assert.ok(!codes(over({ prot: 16, cable: '3G2.5' }), 'error').includes('iz'));
  assert.ok(codes(over({ cable: '3G50' }), 'warn').includes('iz_unknown'));
});

test('a 16 A socket outlet behind a larger breaker is an error', () => {
  const key = circuits(run({ points: [outlet('o', 1, 0)] }))[0].key;
  assert.ok(codes(run({ points: [outlet('o', 1, 0)], overrides: { [key]: { prot: 20, cable: '3G6' } } }), 'error').includes('outlet16'));
});

test('capacity: published values, and no value beyond the table', () => {
  assert.equal(capacity(rules, '3G1.5', 'A1', 2), 14.5);
  assert.equal(capacity(rules, '3G2.5', 'B1', 2), 24);
  assert.equal(capacity(rules, '5G10', 'A1', 3), 42);
  assert.equal(capacity(rules, '3G35', 'C', 2), null);
});

test('voltage drop: worked example with a hot conductor', () => {
  // 3G2.5, 16 A, one point; 2 × L × 16 × 0.0225 / 2.5 / 230 × 100
  const a = run({ points: [appliance('o', 'oven', { type: 'appliance', x: 4, y: 4 })] });
  const c = circuits(a).find((x) => x.appliance === 'oven');
  const L = a.runs.circuits.get(c.key).farthest;
  near(c.voltageDrop, (2 * L * 16 * 0.0225 / 2.5 / 230) * 100, 0.06, 'drop');
});

test('voltage drop of a group in a sub-panel includes the feeder', () => {
  const g = { distance: 60, points: [outlet('g', 1, 0, { roomId: 'garage' })] };
  const a = run({ garage: g });
  const feed = circuits(a).find((c) => c.kind === 'feed'), c = circuits(a).find((x) => x.points.includes('g'));
  const own = (2 * a.runs.circuits.get(c.key).farthest * 10 * 0.0225 / 1.5 / 230) * 100;
  assert.ok(feed.voltageDrop > 0.3);
  near(c.voltageDrop, own + feed.voltageDrop, 0.11, 'total drop');
});

test('voltage drop boundary: a long 1.5 mm² single load passes at 25 m and warns at 40 m', () => {
  // 4 % of 230 V = 9.2 V; 9.2 × 1.5 / (2 × 10 × 0.0225) = 30.7 m
  const at = (x) => run({ rooms: [{ id: 'far', type: 'storage', rect: [4, 0, 60, 4] }], points: [appliance('w', 'dishwasher', { x, y: 2, h: null, roomId: 'far' })] });
  assert.ok(!codes(at(23), 'warn').includes('vd'));
  assert.ok(codes(at(40), 'warn').includes('vd'));
});

test('highest short-circuit current counts a three-phase fault', () => {
  // loop 0.08 Ω: single phase 2.9 kA, three-phase up to twice that, with 10 % overvoltage 6.3 kA > 6 kA
  assert.ok(codes(run({ settings: { zsSupply: 0.08 } }), 'warn').includes('ik_max'));
  assert.ok(!codes(run({ settings: { zsSupply: 0.08, phases: 1 } }), 'warn').includes('ik_max'));
  assert.ok(!codes(run({ settings: { zsSupply: 0.35 } }), 'warn').includes('ik_max'));
});

test('earth fault loop: worked example on the longest cable', () => {
  // C10 needs 100 A: 0.95 × 230 / 100 = 2.185 Ω. 3G1.5, 70 m from the panel: 0.35 + 2 × 70 × 0.0225 / 1.5 = 2.45 Ω
  const a = run({ rooms: [{ id: 'far', type: 'storage', rect: [4, 0, 90, 4] }], points: [appliance('w', 'dishwasher', { x: 69.1, y: 2, h: null, roomId: 'far' })] });
  const c = circuits(a).find((x) => x.appliance === 'dishwasher');
  near(c.protection.zs, 2.45, 0.02, 'Zs');
  near(c.protection.zsMax, 2.18, 0.011, 'Zs max');
  assert.ok(codes(a, 'warn').includes('zs_rcd'));
});

test('RCDs carry at least the main fuse in front of them', () => {
  const rating = (mainFuse) => run({ settings: { mainFuse }, points: [outlet('o', 1, 0)] }).plan.boards[0].rcds[0].rating;
  assert.equal(rating(20), 40);
  assert.equal(rating(35), 40);
  assert.equal(rating(50), 63);
  assert.equal(rating(63), 63);
  const a = run({ settings: { mainFuse: 63 }, points: [outlet('o', 1, 0)] });
  assert.ok(a.bom.lines.some((l) => l.id === 'rcd_4p_63a_30ma') && !a.bom.unknown.length);
});

test('main feed and bonding follow the main fuse', () => {
  const meter = { id: 'm', type: 'meter', x: 0, y: 0, h: 1.5, angle: 180, outdoor: true, roomId: 'hall' };
  const at = (mainFuse) => run({ settings: { mainFuse }, points: [meter] });
  const cable = (a) => a.runs.extraCables.find((x) => x.kind === 'main_feed').cable;
  assert.equal(cable(at(20)), '5G10');
  assert.equal(cable(at(50)), '5G16');
  assert.equal(cable(at(63)), '5G25');
  assert.equal(find(at(20), 'bonding').params.A, 6);
  assert.equal(find(at(35), 'bonding').params.A, 10); // half of 16 mm² is 8: the next size up
  assert.equal(find(at(63), 'bonding').params.A, 16);
});

const pv = (settings) => {
  const p = project({ settings });
  suggestGeneration(p);
  p.buildings[0].floors[0].points.push({ ...appliance('pv', 'pv_inverter'), pinned: true });
  return { settings, points: p.buildings[0].floors[0].points.filter((x) => x.id === 'pv') };
};

test('solar PV: breaker and cable follow the power, with its own type B RCD', () => {
  // 15 kW: 15000 / (√3 × 400) = 21.7 A → 25 A; 5G6 in an insulated wall carries 31 A
  const c = circuits(run(pv({ pvKw: 15, mainFuse: 35 }))).find((x) => x.appliance === 'pv_inverter');
  near(c.protection.ib, 21.7, 0.05, 'Ib');
  assert.equal(c.prot, 25);
  assert.equal(c.cable, '5G6');
  assert.equal(c.rcd, 'RCBO');
  assert.equal(c.rcdType, 'B');
  const small = circuits(run(pv({ pvKw: 6 }))).find((x) => x.appliance === 'pv_inverter');
  assert.equal(small.prot, 16);
});

test('solar PV: more than the main fuse and more than 3 kW on one phase are reported', () => {
  assert.ok(codes(run(pv({ pvKw: 15, mainFuse: 20 })), 'warn').includes('pv_main_fuse'));
  assert.ok(!codes(run(pv({ pvKw: 10, mainFuse: 20 }))).includes('pv_main_fuse'));
  assert.ok(codes(run(pv({ pvKw: 3.5, phases: 1 })), 'warn').includes('pv_phase'));
  assert.ok(!codes(run(pv({ pvKw: 3, phases: 1 }))).includes('pv_phase'));
});

test('home battery: escape route and more than 20 kWh are reported', () => {
  const bat = (batteryKwh, roomId = 'hall') => run({ settings: { batteryKwh, batteryKw: 5 }, rooms: [{ id: 'tech', type: 'technical', rect: [4, 0, 6, 2] }], points: [appliance('bat', 'battery', { roomId, x: roomId === 'hall' ? 1 : 5 })] });
  assert.ok(codes(bat(10), 'warn').includes('battery_place'));
  assert.ok(!codes(bat(10, 'tech')).includes('battery_place'));
  assert.ok(!codes(bat(20, 'tech')).includes('battery_large'));
  assert.ok(codes(bat(20.1, 'tech'), 'warn').includes('battery_large'));
});

test('an outbuilding fed from the main panel without a sub-panel is reported', () => {
  assert.ok(codes(run({ garage: { panel: false, points: [outlet('g', 1, 0, { roomId: 'garage' })] } }), 'warn').includes('outbuilding_direct'));
});

const smoke = (id, x, y, roomId) => ({ id, type: 'smoke', x, y, h: null, roomId });
test('smoke alarms: bedrooms, area, distance to the wall', () => {
  const rooms = [{ id: 'bed', type: 'bedroom', rect: [4, 0, 8, 4] }, { id: 'bed2', type: 'bedroom', rect: [20, 0, 24, 4] }];
  const a = run({ rooms, points: [smoke('s', 2, 2, 'hall')] });
  assert.deepEqual(a.checks.filter((m) => m.code === 'smoke_bedroom').map((m) => m.params.name), ['bed2']);
  assert.ok(codes(run({ points: [smoke('s', 0.3, 2, 'hall')] })).includes('smoke_wall'));
  assert.ok(!codes(run({ points: [smoke('s', 0.5, 2, 'hall')] })).includes('smoke_wall'));
  const big = [{ id: 'living', type: 'living', rect: [4, 0, 16, 4] }];
  assert.ok(codes(run({ rooms: big, points: [smoke('s', 2, 2, 'hall')] }), 'warn').includes('smoke_area')); // 64 m²
});

test('designs saved before these rules still open, also through a share link', async () => {
  // no feed settings, no newer settings, an override keyed with the old position, a fixture without a size
  const old = {
    version: 1, name: 'Old', settings: { mainFuse: 20, phases: 3, earthing: 'TT', pvKw: 6 }, overrides: { 'general::hall:0': { prot: 10 } },
    buildings: [
      { name: 'House', floors: [{ name: 'G', rooms: [{ id: 'hall', type: 'hall', poly: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }] }], fixtures: [{ type: 'bath', x: 2, y: 2, roomId: 'hall' }], points: [outlet('o', 0.2, 0), appliance('pv', 'pv_inverter')], panels: [{ kind: 'main', x: 0, y: 2, roomId: 'hall' }] }] },
      { name: 'Garage', kind: 'garage', offset: { x: 20, y: 0 }, floors: [{ name: 'G', points: [outlet('g', 1, 0)], panels: [{ kind: 'sub', x: 0, y: 1 }] }] },
    ],
  };
  const opened = await decodeShare(await encodeShare(old));
  assert.deepEqual(opened, old);
  const a = analyse(normalise(opened), rules);
  assert.equal(circuits(a).length, 4);
  assert.ok(!a.bom.unknown.length);
  assert.ok(codes(a).includes('not_checked'));
});

test('an EV charger that is asked for and is not on the plan is reported', () => {
  const points = [outlet('o', 1, 0)];
  assert.ok(codes(run({ settings: { ev: true }, points }), 'warn').includes('ev_missing'));
  assert.ok(!codes(run({ settings: { ev: true }, points: [...points, { id: 'ev', type: 'ev_charger', x: 0, y: 1, h: 1.2, angle: 0, roomId: 'hall', outdoor: true }] })).includes('ev_missing'));
  assert.ok(!codes(run({ points })).includes('ev_missing'));
});

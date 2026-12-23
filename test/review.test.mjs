// Groups of the user, feeds without an RCD, heating, surface wiring and renovation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { run, circuits, codes, outlet, appliance, project, rules } from './helpers.mjs';
import { generateHouse } from '../app/js/import/generate.js';
import { suggestProject } from '../app/js/suggest/index.js';
import { centroid, dist, outlineDistance } from '../app/js/core/geom.js';
import { countMaterials } from '../app/js/analysis/bom.js';
import { voltageDrop } from '../app/js/analysis/runs.js';
import { capacity } from '../app/js/analysis/protection.js';

const charger = (extra = {}) => ({ id: 'ev', type: 'ev_charger', appliance: 'ev', x: 0, y: 3, h: 1.2, angle: 180, outdoor: true, roomId: 'hall', ...extra });
const need = (opts) => { const p = project(opts), a = run(opts); return countMaterials(p, a.plan, a.runs); };
const qty = (n, id) => n[id]?.qty ?? 0;

test('an EV charger or inverter alone in a group of the user is planned as in an automatic group', () => {
  const same = (x) => [x.kind, x.appliance, x.prot, x.poles, x.cable, x.rcd, x.rcdType, x.loadW, x.demandW];
  for (const [point, settings] of [[charger(), {}], [charger(), { phases: 1 }], [appliance('pv', 'pv_inverter'), { pvKw: 6 }], [appliance('pv', 'pv_inverter'), { pvKw: 15 }]]) {
    const auto = run({ settings, points: [point] }), own = run({ settings, points: [{ ...point, circuit: 'Own' }] });
    const c = circuits(own)[0];
    assert.deepEqual(same(c).slice(1), same(circuits(auto)[0]).slice(1));
    assert.equal(c.key, 'custom:Own'); // edits of the user stay with the group
    assert.equal(own.load.evA, auto.load.evA);
    assert.ok(!codes(own).includes('own_group'));
  }
});

test('sharing the group of an EV charger keeps its RCD type and warns; the user has the last word', () => {
  const points = [charger({ circuit: 'Own' }), outlet('o', 1, 0, { circuit: 'Own' })];
  const a = run({ points }), c = circuits(a)[0];
  assert.deepEqual([c.prot, c.poles, c.cable, c.rcd, c.rcdType], [16, 3, '5G6', 'RCBO', 'B or A + 6 mA DC']);
  assert.ok(codes(a, 'warn').includes('own_group'));
  assert.equal(circuits(run({ points, overrides: { 'custom:Own': { prot: 10 } } }))[0].prot, 10);
  const plain = circuits(run({ points: [outlet('o', 1, 0, { circuit: 'Own' })] }))[0];
  assert.deepEqual([plain.prot, plain.poles, plain.cable, plain.diversity], [10, 1, '3G1.5', 0.3]);
});

test('a feed without an RCD and with a high loop impedance is an error, not "the RCD disconnects"', () => {
  const at = (rcd) => run({ settings: { zsSupply: 2 }, garage: { feed: { rcd }, points: [outlet('g', 1, 0, { roomId: 'garage' })] } });
  const of = (a) => a.checks.filter((m) => m.ids.includes('sub') && /^zs/.test(m.code)).map((m) => `${m.level} ${m.code}`);
  assert.deepEqual(of(at('none')), ['error zs']);
  assert.deepEqual(of(at('rcd300s')), ['warn zs_rcd']);
});

test('heating counts in full, also in a group with outlets', () => {
  const none = run({ points: [outlet('o', 1, 0)] }).load, sum = (l) => Object.values(l.phaseW).reduce((x, y) => x + y, 0);
  const points = [outlet('o', 1, 0), ...Array.from({ length: 12 }, (_, i) => appliance(`r${i}`, 'radiator', { load: 1000 }))];
  const a = run({ settings: { mainFuse: 16 }, points });
  assert.ok(Math.abs(sum(a.load) - sum(none) - 12000) < 5, `${sum(a.load) - sum(none)}`);
  assert.ok(codes(a, 'error').includes('main_fuse'));
  const f = run({ points: [appliance('f', 'floor_heating', { load: 1000 })] }).load;
  assert.equal(Math.round(sum(f)), 700);
});

test('surface wiring: cable in a channel (B2), or clipped cable (C) without one', () => {
  assert.equal(capacity(rules, '3G2.5', 'B2', 2), 23);
  assert.equal(capacity(rules, '5G2.5', 'B2', 3), 20);
  const opts = (installMethod) => ({ settings: { construction: 'surface', installMethod }, points: [outlet('o', 1, 0)] });
  assert.equal(circuits(run(opts('auto')))[0].protection.method, 'B2');
  assert.ok(qty(need(opts('auto')), 'cable_channel') > 0);
  assert.equal(circuits(run(opts('C')))[0].protection.method, 'C');
  assert.equal(qty(need(opts('C')), 'cable_channel'), 0);
});

test('the shopping list has every socket', () => {
  for (const [sockets, double, single] of [[1, 0, 1], [2, 1, 0], [3, 1, 1], [4, 2, 0], [6, 3, 0]]) {
    const n = need({ points: [outlet('o', 1, 0, { sockets })] });
    assert.deepEqual([qty(n, 'outlet_double_earthed'), qty(n, 'outlet_single_earthed')], [double, single], `${sockets}`);
  }
});

test('renovation: an existing consumer unit needs only the devices of groups with something new', () => {
  const devices = (n) => Object.keys(n).filter((k) => /^(mcb|rcd|rcbo|spd|consumer)/.test(k));
  const old = { status: 'existing' };
  assert.deepEqual(devices(need({ panel: old, points: [outlet('o', 1, 0, old)] })), []);
  assert.deepEqual(devices(need({ panel: old, points: [outlet('o', 1, 0, old), appliance('w', 'dishwasher')] })).sort(), ['mcb_1p_c10', 'rcd_4p_40a_30ma']);
  assert.ok(devices(need({ points: [outlet('o', 1, 0, old)] })).includes('spd_type2')); // a new unit is bought complete
  assert.equal(qty(need({ points: [outlet('o', 1, 0, { status: 'remove' })] }), 'outlet_double_earthed'), 0);
});

test('a hob takes two of its three phases, the least loaded ones', () => {
  const hob = { id: 'h', type: 'hob', x: 1, y: 0, h: 0.3, angle: 90, roomId: 'hall' };
  const a = run({ points: [hob] }), c = circuits(a)[0];
  assert.deepEqual([c.prot, c.poles, c.cable, c.phase, c.protection.ib], [16, 3, '5G2.5', 'L1-L3', 16]); // 2 × 16 A × 230 V
  assert.deepEqual(Object.values(a.load.phaseW).map(Math.round).sort((x, y) => x - y), [0, 1288, 1288]); // 7360 W × 0.5 × 0.7 over two
  assert.ok(codes(a, 'info').includes('two_phases') && !codes(a).includes('ib'));
  const busy = run({ points: [hob, appliance('w', 'dishwasher')], overrides: { 'dedicated:dishwasher:hall': { phase: 'L1' } } });
  assert.deepEqual(circuits(busy).find((x) => x.appliance === 'hob').on, ['L2', 'L3']);
  assert.equal(circuits(run({ settings: { phases: 1 }, points: [hob] }))[0].on, null);
  // 10 m of 2.5 mm² at 16 A: 1.5 × 10 × 16 × 0.0225 / 2.5 = 2.16 V of 230 V
  assert.ok(Math.abs(voltageDrop({ ...c, points: ['h'] }, { farthest: 10 }, 0.0225) - 0.939) < 0.001);
});

test('a suggested smoke alarm stands beside the lamp, and keeps its distance to the wall', () => {
  let alarms = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const p = generateHouse({ seed, floors: 1 + (seed % 2), bedrooms: 2 + (seed % 3) });
    suggestProject(p, rules);
    for (const f of p.buildings.flatMap((b) => b.floors)) for (const s of f.points.filter((q) => q.type === 'smoke')) {
      alarms++;
      const room = f.rooms.find((r) => r.id === s.roomId);
      for (const q of f.points.filter((o) => o !== s && o.h == null)) assert.ok(dist(s, q) >= 0.4, `house ${seed}, ${room.name}: ${dist(s, q)} m from ${q.type}`);
      const widest = Math.min(0.5, outlineDistance(centroid(room.poly), room.poly));
      assert.ok(outlineDistance(s, room.poly) >= widest - 1e-6, `house ${seed}, ${room.name}`);
    }
  }
  assert.ok(alarms > 60);
});

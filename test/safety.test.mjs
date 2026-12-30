// Selectivity, surge protection, arc-fault detection, electric heating, solar DC side and existing installations.
import test from 'node:test';
import assert from 'node:assert/strict';
import { run, circuits, codes, outlet, appliance, rules } from './helpers.mjs';
import { behindFuse } from '../app/js/analysis/safety.js';

const bed = { rooms: [{ id: 'bed', type: 'bedroom', rect: [4, 0, 8, 4] }], points: [outlet('o', 5, 0, { roomId: 'bed' }), outlet('p', 1, 0)] };
const find = (a, code) => a.checks.find((m) => m.code === code);

test('a breaker is selective behind the main fuse up to the current in the table', () => {
  assert.deepEqual(behindFuse(rules, 35, 'C', 10, 1300), { limit: 1400, full: true });
  assert.equal(behindFuse(rules, 35, 'C', 10, 1500).full, false);
  assert.deepEqual(behindFuse(rules, 20, 'C', 10, 100), { limit: null, full: false });   // 20 A: not in the table
  assert.ok(codes(run({ points: [outlet('o', 1, 0)] })).includes('selective_none'));
  assert.ok(codes(run({ settings: { mainFuse: 63, zsSupply: 0.4 }, points: [outlet('o', 1, 0)] })).includes('selective'));
  const c = circuits(run({ settings: { mainFuse: 35, zsSupply: 0.1 }, points: [outlet('o', 1, 0)] }))[0];
  assert.equal(c.selective.full, false);
});

test('a sub-panel breaker above its feed is a warning', () => {
  const garage = { points: [appliance('d', 'tumble_dryer', { roomId: 'garage' })], feed: { prot: 10, phases: 1 } };
  assert.ok(codes(run({ garage }), 'warn').includes('sub_selective'));
});

test('surge protection: type 2, type 1+2 with a lightning rod or an overhead line, and one in the sub-panel', () => {
  const need = (a) => Object.fromEntries(a.bom.lines.filter((l) => l.id.startsWith('spd')).map((l) => [l.id, l.qty]));
  assert.deepEqual(need(run({ points: [outlet('o', 1, 0)] })), { spd_type2: 1 });
  for (const k of ['lightningRod', 'overheadSupply']) {
    const a = run({ settings: { [k]: true }, points: [outlet('o', 1, 0)], garage: { points: [outlet('g', 1, 0, { roomId: 'garage' })] } });
    assert.equal(need(a).spd_type12, 1);
    assert.ok(need(a).spd_type2 ?? need(a).spd_type2_1p);
    assert.ok(codes(a, 'warn').includes('surge_type1'));
    assert.deepEqual(a.bom.unknown, []);
  }
  const one = run({ settings: { phases: 1, lightningRod: true }, points: [outlet('o', 1, 0)] });
  assert.deepEqual(need(one), { spd_type12_1p: 1 });
  assert.ok(codes(one).includes('lightning'));
});

test('arc-fault detection is advice, and a device per bedroom group when asked for', () => {
  assert.ok(codes(run(bed), 'info').includes('afdd'));
  const a = run({ ...bed, settings: { afdd: true } });
  const c = circuits(a).find((x) => x.points.includes('o'));
  assert.ok(c.afdd && c.rcd === 'RCBO');
  assert.ok(a.bom.lines.some((l) => l.id === `rcbo_afdd_1pn_c${c.prot}`));
  assert.deepEqual(a.bom.unknown, []);
  assert.ok(!codes(a).includes('afdd_none'));
  // the user's own choice of RCD wins, and the check says so
  const b = run({ ...bed, settings: { afdd: true }, overrides: { [c.key]: { rcd: 'JFB1' } } });
  assert.equal(circuits(b).find((x) => x.points.includes('o')).rcd, 'JFB1');
  assert.ok(codes(b, 'warn').includes('afdd_none'));
});

test('electric heating counts in the load what the drawn heaters do not cover', () => {
  const opts = { points: [appliance('r', 'radiator', { load: 500 })] };
  const plain = run(opts), a = run({ ...opts, settings: { heating: 'electric', insulation: 'older' } });
  assert.equal(plain.load.heat, null);
  assert.equal(a.load.heat.needW, 16 * 72);
  assert.equal(a.load.heat.extraW, 16 * 72 - 500);
  assert.ok(Math.abs(a.load.phaseW.L1 + a.load.phaseW.L2 + a.load.phaseW.L3 - plain.load.phaseW.L1 - plain.load.phaseW.L2 - plain.load.phaseW.L3 - 652) < 1);
  assert.ok(codes(a, 'warn').includes('heating_room'));
});

test('the DC voltage of a solar string on a cold day is held against the inverter', () => {
  const pv = (s) => run({ settings: { pvKw: 6, ...s }, points: [appliance('i', 'pv_inverter')] });
  assert.ok(codes(pv({})).includes('pv_dc_data'));
  // 12 × 40 V × (1 + 0.0035 × 60) = 581 V
  assert.equal(find(pv({ pvSeries: 12, pvVoc: 40, pvMaxV: 600 }), 'pv_dc').params.v, 581);
  assert.ok(codes(pv({ pvSeries: 12, pvVoc: 40, pvMaxV: 550 }), 'error').includes('pv_dc_inverter'));
  assert.ok(codes(pv({ pvSeries: 12, pvVoc: 40 }), 'warn').includes('pv_dc_max'));
  assert.ok(codes(pv({ pvSeries: 24, pvVoc: 40, pvMaxV: 1200 }), 'error').includes('pv_dc_high'));
  assert.ok(codes(pv({ pvDcM: 14 }), 'warn').includes('pv_dc_spd'));
  assert.ok(!codes(run({ points: [outlet('o', 1, 0)] })).some((c) => c.startsWith('pv')));
});

test('existing installation: new points on an old group, and unearthed outlets in the same room', () => {
  const points = [outlet('old', 1, 0, { status: 'existing' }), outlet('new', 2, 0)];
  assert.ok(codes(run({ points }), 'warn').includes('existing_rcd'));
  assert.ok(codes(run({ points }), 'info').includes('existing_earth'));
  assert.ok(codes(run({ points, settings: { existingEarth: 'no' } }), 'warn').includes('existing_earth'));
  const ok = codes(run({ points, settings: { existingEarth: 'yes', existingRcd: 'yes' } }));
  assert.ok(ok.includes('existing') && !ok.includes('existing_rcd') && !ok.includes('existing_earth'));
  assert.ok(!codes(run({ points: [outlet('o', 1, 0)] })).includes('existing'));
});

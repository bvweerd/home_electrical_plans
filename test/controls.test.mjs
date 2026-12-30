// Motion sensors, smart relays, thermostats and blinds: wiring, shopping list, symbols and checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { run, circuits, codes, appliance } from './helpers.mjs';
import { SYMBOLS, LEGEND } from '../app/js/output/symbols.js';
import { POINT_TYPES, canSwitch } from '../app/js/core/types.js';

const at = (id, type, x, y, extra = {}) => ({ id, type, x, y, h: type === 'ceiling' ? null : 1, angle: 0, roomId: 'hall', ...extra });
const qty = (a, id) => a.bom.lines.find((l) => l.id === id)?.qty ?? 0;
const legs = (a) => [...a.runs.circuits.values()].flatMap((r) => r.switchSegs ?? []);

test('every point type has a symbol that stands in the legend', () => {
  const known = new Set(LEGEND.map(([k]) => k));
  for (const [type, p] of Object.entries(POINT_TYPES)) { assert.ok(SYMBOLS[p.sym], type); if (p.sym !== 'cee') assert.ok(known.has(p.sym), type); }
});

test('a motion sensor and a smart switch get a leg with neutral, a plain switch does not', () => {
  const light = at('l', 'ceiling', 2, 2);
  const cable = (sw) => legs(run({ points: [light, sw] }))[0].cable;
  assert.equal(cable(at('s', 'switch', 0, 3, { controls: ['l'] })), '3G1.5');
  assert.equal(cable(at('s', 'switch', 0, 3, { controls: ['l'], smart: true })), '5G1.5');
  const a = run({ points: [light, at('m', 'motion', 0, 3, { controls: ['l'] })] });
  assert.equal(legs(a)[0].cable, '5G1.5');
  assert.equal(qty(a, 'motion_sensor'), 1);
  assert.ok(codes(a).includes('neutral') && !codes(a).includes('no_switch') && !codes(a).includes('motion_idle'));
  assert.ok(codes(run({ points: [light, at('m', 'motion', 0, 3)] }), 'warn').includes('motion_idle'));
  assert.equal(qty(run({ points: [light, at('s', 'switch', 0, 3, { controls: ['l'], smart: true })] }), 'smart_relay'), 1);
});

test('a blind hangs on a group and on its up/down switch', () => {
  assert.ok(canSwitch('blind_switch', 'blind') && !canSwitch('switch', 'blind') && !canSwitch('blind_switch', 'ceiling'));
  const a = run({ points: [at('b', 'blind', 2, 0), at('j', 'blind_switch', 1, 0, { controls: ['b'] })] });
  assert.ok(circuits(a).some((c) => c.points.includes('b')));
  assert.equal(legs(a)[0].cable, '5G1.5');
  assert.equal(qty(a, 'blind_switch'), 1);
  assert.deepEqual(a.bom.unknown, []);
  assert.ok(!codes(a).includes('blind_switch'));
  assert.ok(codes(run({ points: [at('b', 'blind', 2, 0)] })).includes('blind_switch'));
  assert.ok(codes(run({ points: [at('b', 'blind', 2, 0), at('c', 'blind', 3, 0), at('j', 'blind_switch', 1, 0, { controls: ['b', 'c'] })] })).includes('blind_parallel'));
  const out = run({ points: [at('b', 'blind', 2, 0, { outdoor: true })] });
  assert.equal(circuits(out)[0].rcd, 'RCBO');
});

test('floor heating asks for its thermostat', () => {
  const heat = appliance('f', 'floor_heating');
  assert.ok(codes(run({ points: [heat] })).includes('floor_thermostat'));
  const a = run({ points: [heat, at('t', 'thermostat', 1, 0)] });
  assert.ok(!codes(a).includes('floor_thermostat'));
  assert.equal(qty(a, 'thermostat_floor'), 1);
});

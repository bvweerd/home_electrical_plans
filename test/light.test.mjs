// Light per room: the lumen method, and advice only where all lamps are known.
import test from 'node:test';
import assert from 'node:assert/strict';
import { run, project, rules, codes, outlet } from './helpers.mjs';
import { lightRooms } from '../app/js/analysis/light.js';
import { lightHTML } from '../app/js/output/notes.js';

const lamp = (id, lumens, more = {}) => ({ id, type: 'ceiling', x: 6, y: 2, h: null, angle: 0, roomId: 'liv', ...(lumens ? { lumens } : {}), ...more });
const opts = (...lamps) => ({ rooms: [{ id: 'liv', type: 'living', rect: [4, 0, 8, 5] }], points: [outlet('o', 5, 0, { roomId: 'liv' }), ...lamps] });
const room = (o) => lightRooms(project(o), rules).find((r) => r.room.id === 'liv');

test('20 m² with 5500 lm: 5500 × 0.5 × 0.8 / 20 = 110 lux', () => {
  const r = room(opts(lamp('a', 3000), lamp('b', 2500)));
  assert.equal(r.gives, 110);
  assert.deepEqual(r.lumens, [5500, 10750]);
  assert.ok(!codes(run(opts(lamp('a', 3000), lamp('b', 2500)))).some((c) => c.startsWith('light_')));
});

test('too little or a lot of light is information; a lamp without lumens gives no verdict', () => {
  assert.ok(codes(run(opts(lamp('a', 800))), 'info').includes('light_low'));
  assert.ok(codes(run(opts(lamp('a', 20000))), 'info').includes('light_high'));
  for (const o of [opts(lamp('a', 800), lamp('b')), opts()]) assert.ok(!codes(run(o)).some((c) => c.startsWith('light_')));
});

test('light under a cabinet does not count for the room; the report lists rooms with lumens', () => {
  assert.equal(room(opts(lamp('a', 1000), lamp('b', 900, { type: 'under_cabinet' }))).planned, 1000);
  assert.equal(lightHTML(project(opts(lamp('a'))), rules, (s) => s), '');
  assert.match(lightHTML(project(opts(lamp('a', 5500))), rules, (s) => s), /liv.*110/s);
});

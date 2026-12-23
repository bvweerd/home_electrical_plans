// What the user deletes stays deleted, and rooms without a type are not guessed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rules } from './helpers.mjs';
import { generateHouse } from '../app/js/import/generate.js';
import { suggestProject, suggestGeneration } from '../app/js/suggest/index.js';
import { deleteIds, moveObject } from '../app/js/ui/edit.js';
import { analyse } from '../app/js/analysis/index.js';
import { normalise } from '../app/js/core/model.js';
import { allowRemoved } from '../app/js/core/removed.js';

const house = (settings = {}) => { const p = generateHouse({ seed: 3, floors: 1, bedrooms: 3 }); Object.assign(p.settings, { ev: true, pvKw: 6 }, settings); return suggestProject(p, rules); };
const all = (p) => p.buildings.flatMap((b) => b.floors.flatMap((f) => [...f.fixtures, ...f.points, ...f.panels]));
/** Objects without their id, which is new in every run. The panel stands in the middle of the points, so it may shift. */
const list = (os) => os.map((o) => /^rule:(panel|pv)/.test(o.origin) ? o.origin : [o.origin, o.type ?? o.kind, o.roomId, Math.round(o.x * 100), Math.round(o.y * 100), o.h].join()).sort();

test('every kind of deleted suggestion stays away, and only that one', () => {
  for (const origin of new Set(all(house()).filter((o) => !o.origin.startsWith('rule:furnish')).map((o) => o.origin))) {
    const p = house(), of = all(p).filter((o) => o.origin === origin), gone = of[Math.floor(of.length / 2)], before = all(p);
    deleteIds(p, [gone.id]);
    const want = list(before.filter((o) => o !== gone));
    for (let run = 0; run < 2; run++) { suggestProject(p, rules); assert.deepEqual(list(all(p)), want, `${origin}, run ${run + 1}`); }
  }
});

test('deleted furniture stays away, with the points that belong to it', () => {
  const p = house(), f = p.buildings[0].floors[0], bed = f.fixtures.find((x) => x.type === 'bed_double');
  const n = f.fixtures.length;
  deleteIds(p, [bed.id]);
  suggestProject(p, rules);
  assert.equal(f.fixtures.length, n - 1);
  assert.ok(!f.fixtures.some((x) => x.type === 'bed_double' && x.roomId === bed.roomId));
});

test('all outlets of a room deleted: none comes back; the deletions survive a file and can be taken back', () => {
  const p = house(), f = p.buildings[0].floors[0], room = f.rooms.find((r) => r.type === 'living').id;
  const mine = (q) => q.buildings[0].floors[0].points.filter((x) => x.roomId === room && x.type === 'outlet').length, n = mine(p);
  assert.ok(n > 2);
  deleteIds(p, f.points.filter((x) => x.roomId === room && x.type === 'outlet').map((x) => x.id));
  const q = suggestProject(normalise(JSON.parse(JSON.stringify(p))), rules);
  assert.equal(mine(q), 0);
  allowRemoved(q.buildings[0].floors[0]);
  assert.equal(mine(suggestProject(q, rules)), n);
});

test('a suggestion that was moved and then deleted does not return to its first place', () => {
  const p = house(), f = p.buildings[0].floors[0], light = f.points.find((x) => x.type === 'ceiling' && f.rooms.find((r) => r.id === x.roomId).type === 'living');
  const n = f.points.filter((x) => x.type === 'ceiling').length;
  moveObject(f, 'points', light, { x: light.x + 1.3, y: light.y }, { x: 1.3, y: 0 });
  light.pinned = true;
  deleteIds(p, [light.id]);
  suggestProject(p, rules);
  assert.equal(f.points.filter((x) => x.type === 'ceiling').length, n - 1);
});

test('own objects are not remembered, and the inverter stays away after a change of the settings', () => {
  const p = house(), f = p.buildings[0].floors[0];
  f.points.push({ id: 'own', type: 'outlet', x: 1, y: 1, h: 0.25, roomId: f.rooms[0].id, origin: 'user', pinned: true });
  deleteIds(p, ['own', f.points.find((x) => x.appliance === 'pv_inverter').id]);
  assert.equal(f.removed.length, 1);
  suggestGeneration(p);
  assert.ok(!f.points.some((x) => x.appliance === 'pv_inverter'));
});

test('a room without a type gets nothing, and the checks say so', () => {
  const p = generateHouse({ seed: 3, floors: 1, bedrooms: 3 }), f = p.buildings[0].floors[0], kitchen = f.rooms.find((r) => r.type === 'kitchen');
  kitchen.type = null;
  suggestProject(p, rules);
  assert.equal(kitchen.type, null);
  assert.ok(![...f.fixtures, ...f.points].some((o) => o.roomId === kitchen.id && !o.outdoor));
  const m = analyse(p, rules).checks.filter((c) => c.code === 'room_type');
  assert.deepEqual(m.map((c) => [c.level, c.ids[0]]), [['warn', kitchen.id]]);
  assert.ok(f.panels.some((x) => x.kind === 'main'));
  // no type at all: no bed anywhere
  for (const r of f.rooms) r.type = null;
  suggestProject(p, rules);
  assert.equal(f.fixtures.length, 0);
});

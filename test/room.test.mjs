// Suggesting for one room changes that room and nothing else.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rules } from './helpers.mjs';
import { generateHouse } from '../app/js/import/generate.js';
import { suggestProject, suggestRoom } from '../app/js/suggest/index.js';
import { deleteIds } from '../app/js/ui/edit.js';
import { normalise } from '../app/js/core/model.js';

const house = (seed = 3, floors = 1) => normalise(suggestProject(generateHouse({ seed, floors, bedrooms: 3, garage: true }), rules));
const floorsOf = (p) => p.buildings.flatMap((b) => b.floors);
/** Everything but what belongs to the room, as text: the order counts too. */
const others = (p, id) => JSON.stringify(floorsOf(p).map((f) => ({ ...f, fixtures: f.fixtures.filter((o) => o.roomId !== id), points: f.points.filter((o) => (o.forRoomId ?? o.roomId) !== id) })));
const mine = (p, id) => floorsOf(p).flatMap((f) => [...f.fixtures, ...f.points]).filter((o) => (o.forRoomId ?? o.roomId) === id);

test('the other rooms stay byte for byte the same, for every room of twelve houses', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const p = house(seed, 1 + (seed % 2));
    for (const r of floorsOf(p).flatMap((f) => f.rooms)) {
      const before = others(p, r.id), n = mine(p, r.id).length;
      assert.equal(suggestRoom(p, r.id, rules), true);
      assert.equal(others(p, r.id), before, `seed ${seed}, ${r.type}`);
      assert.ok(Math.abs(mine(p, r.id).length - n) <= 2, `seed ${seed}, ${r.type}: ${n} → ${mine(p, r.id).length}`);
      // a second run finds everything in its place
      const once = JSON.stringify(p);
      suggestRoom(p, r.id, rules);
      assert.equal(JSON.stringify(p), once, `seed ${seed}, ${r.type}: second run`);
    }
    const ids = new Set(floorsOf(p).flatMap((f) => f.points.map((o) => o.id)));
    assert.equal(ids.size, floorsOf(p).reduce((s, f) => s + f.points.length, 0));
    for (const f of floorsOf(p)) for (const o of f.points) for (const c of o.controls ?? []) assert.ok(ids.has(c), `${o.origin} controls a point that is gone`);
  }
});

test('another type for the room: only that room gets other points, pinned ones stay', () => {
  const p = house(), f = p.buildings[0].floors[0], room = f.rooms.find((r) => r.type === 'bedroom');
  const own = f.points.find((o) => o.roomId === room.id && o.type === 'outlet');
  Object.assign(own, { pinned: true, h: 0.55 });
  const kept = JSON.stringify(own), before = others(p, room.id);
  room.type = 'office';
  const rooms = JSON.stringify(f.rooms);
  suggestRoom(p, room.id, rules);
  assert.ok(f.fixtures.some((o) => o.roomId === room.id && o.type === 'desk'));
  assert.ok(!f.fixtures.some((o) => o.roomId === room.id && o.type.startsWith('bed')));
  assert.equal(JSON.stringify(f.points.find((o) => o.id === own.id)), kept);
  room.type = 'bedroom';
  assert.equal(others(p, room.id), before);
  room.type = 'office';
  assert.equal(JSON.stringify(f.rooms), rooms);
});

test('a suggestion deleted here stays away, one deleted elsewhere takes nothing from this room', () => {
  const p = house(), f = p.buildings[0].floors[0], room = f.rooms.find((r) => r.type === 'living'), other = f.rooms.find((r) => r.type === 'bedroom');
  const outlets = (r) => f.points.filter((o) => o.roomId === r.id && o.type === 'outlet');
  const n = outlets(room).length;
  deleteIds(p, [outlets(room)[0].id, outlets(other)[0].id]);
  suggestRoom(p, room.id, rules);
  assert.equal(outlets(room).length, n - 1);
});

test('a room without a type is left alone', () => {
  const p = house(), r = p.buildings[0].floors[0].rooms[0];
  r.type = null;
  const before = JSON.stringify(p);
  assert.equal(suggestRoom(p, r.id, rules), false);
  assert.equal(JSON.stringify(p), before);
});

test('a switch elsewhere loses only its link to a point that is gone', () => {
  const p = house(), f = p.buildings[0].floors[0], room = f.rooms.find((r) => r.type === 'bedroom');
  const sw = f.points.find((o) => o.origin === 'rule:switch.window_outlets'), before = JSON.parse(JSON.stringify(sw));
  const here = f.points.filter((o) => o.roomId === room.id && o.type === 'window_outlet').map((o) => o.id);
  assert.ok(here.length && here.every((id) => sw.controls.includes(id)));
  room.type = 'storage'; // no window outlets
  suggestRoom(p, room.id, rules);
  assert.deepEqual(f.points.find((o) => o.id === sw.id), { ...before, controls: before.controls.filter((id) => !here.includes(id)) });
});

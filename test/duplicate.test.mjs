// A copy beside an object: along the wall for what hangs there, inside the room for the rest.
import test from 'node:test';
import assert from 'node:assert/strict';
import { duplicateObjects } from '../app/js/ui/edit.js';
import { project, outlet } from './helpers.mjs';

test('an outlet is copied along its wall, furniture beside itself and inside the room', () => {
  const f = project({ points: [outlet('o', 1, 0, { angle: 90 })] }).buildings[0].floors[0], room = f.rooms[0];
  f.fixtures.push({ id: 'b', type: 'bed_double', x: 3, y: 2, w: 1.8, d: 2.1, rot: 90, roomId: room.id });
  const ids = duplicateObjects(f, ['o', 'b', 'nothing']);
  assert.equal(ids.length, 2);
  const [p, x] = [f.points.find((q) => q.id === ids[0]), f.fixtures.find((q) => q.id === ids[1])], o = f.points.find((q) => q.id === 'o');
  assert.ok(Math.abs(p.y - o.y) < 1e-6 && Math.abs(Math.abs(p.x - o.x) - 0.3) < 0.01, `${p.x}, ${p.y}`);
  assert.deepEqual([x.x, x.y, x.pinned, x.origin], [1.15, 2, true, 'user']); // no room on the right
});

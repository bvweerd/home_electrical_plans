// Where objects are (distance to the corners), moving and resizing them by number, key or handle.
import test from 'node:test';
import assert from 'node:assert/strict';
import { positionOf, placeAt, nudge, resizeOpening, resizeFixture, roundPosition, nameOf } from '../app/js/ui/position.js';
import { project, outlet } from './helpers.mjs';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≠ ${b}`);
const floorWith = (extra = {}) => project({ ...extra }).buildings[0].floors[0]; // hall: 4 × 4 m from 0,0

test('a box on a wall is measured to both corners of the room, the nearest first', () => {
  const f = floorWith({ points: [outlet('o', 1, 0, { angle: 90 })] }), o = f.points[0];
  const [x, second] = positionOf(f, 'points', o);
  assert.equal(second, undefined);
  assert.deepEqual([x.a, x.b, x.near, x.ends, x.wall], [1, 3, 'a', ['left', 'right'], 'upper wall']);
  assert.deepEqual(nameOf(f, 'points', o), { what: 'Outlet', where: 'hall, upper wall' });
});

test('a distance typed in moves the object along its wall, never past a corner', () => {
  const f = floorWith({ points: [outlet('o', 1, 0, { angle: 90 })] }), o = f.points[0];
  placeAt(f, 'points', o, 0, 'b', 0.8);
  near(o.x, 3.2); near(o.y, 0);
  assert.equal(o.pinned, true);
  placeAt(f, 'points', o, 0, 'a', 99);
  near(o.x, 3.95);
  assert.equal(placeAt(f, 'points', o, 0, 'a', NaN), false);
});

test('arrow keys: a wall box only moves along its wall, a ceiling light both ways', () => {
  const f = floorWith({ points: [outlet('o', 1, 0, { angle: 90 }), { id: 'c', type: 'ceiling', x: 2, y: 1, roomId: 'hall' }] });
  const [o, c] = f.points;
  nudge(f, 'points', o, { x: 0, y: 0.1 });
  near(o.x, 1); near(o.y, 0);
  nudge(f, 'points', o, { x: 0.1, y: 0 });
  near(o.x, 1.1);
  nudge(f, 'points', c, { x: 0, y: -0.1 });
  near(c.x, 2); near(c.y, 0.9);
});

test('after a drag the nearest distance is a whole number of centimetres', () => {
  const f = floorWith({ points: [outlet('o', 1.2334, 0, { angle: 90 })] }), o = f.points[0];
  roundPosition(f, 'points', o);
  near(positionOf(f, 'points', o)[0].a, 1.23);
});

test('furniture is measured from its sides, also when it is turned', () => {
  const f = floorWith({ fixtures: [{ id: 'b', type: 'table', x: 1, y: 2, w: 1, d: 0.6, rot: 0, roomId: 'hall' }] }), b = f.fixtures[0];
  const [x, y] = positionOf(f, 'fixtures', b);
  near(x.a, 0.7); near(y.a, 1.5);
  resizeFixture(b, 'right', { x: 2.3, y: 2 }); // the left side stays; across the drawing is its depth
  near(b.d, 1.6); near(b.w, 1); near(positionOf(f, 'fixtures', b)[0].a, 0.7);
});

test('a door: distance to the corners of the room, and the other end stays when one is dragged', () => {
  const f = floorWith();
  f.walls.push({ id: 'w', a: { x: -0.1, y: -0.1 }, b: { x: 4.1, y: -0.1 }, thickness: 0.2 });
  const o = { id: 'd', wallId: 'w', kind: 'door', t: 1.6, width: 0.9 };
  f.openings.push(o);
  near(positionOf(f, 'openings', o)[0].a, 1.05);
  resizeOpening(f, o, 'b', { x: 2.35, y: 0 });
  near(o.width, 1.3); near(positionOf(f, 'openings', o)[0].a, 1.05);
  resizeOpening(f, o, 'a', { x: 9, y: 0 });
  near(o.width, 0.4); // not turned inside out
});

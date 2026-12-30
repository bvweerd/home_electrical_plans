// Several objects at once (ui/arrange.js): copy and paste, moving together, lining up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { copyObjects, pasteObjects, moveGroup, alignObjects, distributeObjects, levelObjects, objectsIn, sameType } from '../app/js/ui/arrange.js';
import { makePoint, addFixture, addOpening, addWall, addRoom, snapAt } from '../app/js/ui/edit.js';
import { newProject } from '../app/js/core/model.js';
import { sidesOf } from '../app/js/ui/position.js';

/** One room of 5 × 4 m within walls of 12 cm. */
function room() {
  const f = newProject('t').buildings[0].floors[0], c = [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 4 }, { x: 0, y: 4 }];
  c.forEach((a, i) => addWall(f, a, c[(i + 1) % 4]));
  addRoom(f, [{ x: 0.06, y: 0.06 }, { x: 4.94, y: 0.06 }, { x: 4.94, y: 3.94 }, { x: 0.06, y: 3.94 }], 'bedroom');
  return f;
}
const put = (f, type, x, y) => { const p = makePoint(f, type, { x, y }); f.points.push(p); return p; };
const boxOf = (f, kind, o) => { if (kind === 'fixtures') { const q = sidesOf(o); return { x0: q.left.x, x1: q.right.x, y0: q.top.y, y1: q.bottom.y }; } return { x0: o.x, x1: o.x, y0: o.y, y1: o.y }; };
const close = (a, b, d = 0.011) => assert.ok(Math.abs(a - b) <= d, `${a} is not ${b}`);

test('a copied switch controls the copy of its light', () => {
  const f = room(), light = put(f, 'ceiling', 2, 2), sw = put(f, 'switch', 0.3, 1);
  sw.controls = [light.id]; sw.progress = 'done';
  const clip = copyObjects(f, [sw.id, light.id]);
  clip.times = 1;
  const r = pasteObjects(f, clip);
  assert.equal(r.ids.length, 2);
  const [a, b] = r.ids.map((id) => f.points.find((p) => p.id === id)), copy = a.type === 'switch' ? a : b, lamp = copy === a ? b : a;
  assert.deepEqual(copy.controls, [lamp.id]);
  assert.equal(copy.progress, undefined);
  assert.equal(copy.origin, 'user');
  close(lamp.x, 2.3); close(copy.x, sw.x); close(copy.y, sw.y + 0.3); // along its wall
});

test('on another floor it comes at the same place; without a wall a wall point is left out', () => {
  const f = room(), g = room(), o = put(f, 'outlet', 2, 0.2), l = put(f, 'ceiling', 2, 2);
  o.id = 'pa'; l.id = 'pb'; g.id = 'other';
  const clip = copyObjects(f, ['pa', 'pb']), r = pasteObjects(g, clip);
  const [a] = g.points.filter((p) => p.type === 'outlet');
  assert.equal(r.missed, 0);
  close(a.x, o.x); close(a.y, o.y);
  assert.equal(a.roomId, g.rooms[0].id);
  const bare = newProject('t').buildings[0].floors[0];
  assert.deepEqual([pasteObjects(bare, clip).missed, bare.points.length], [1, 1]);
});

test('a wall is pasted with its window', () => {
  const f = room(), w = f.walls[0], o = addOpening(f, 'window', { x: 2, y: 0 });
  const r = pasteObjects(f, copyObjects(f, [w.id, o.id]), { x: 2.5, y: 9 });
  const wall = f.walls.at(-1), win = f.openings.at(-1);
  assert.equal(r.ids.length, 2);
  assert.equal(win.wallId, wall.id); assert.equal(win.t, o.t); close(wall.a.y, 9);
});

test('all walls moved together: the room and its points go along and nothing changes shape', () => {
  const f = room(), o = put(f, 'outlet', 2, 0.2), was = structuredClone(f);
  addOpening(f, 'door', { x: 5, y: 2 });
  const t = f.openings[0].t;
  moveGroup(f, f.walls.map((w) => w.id), { x: 1, y: 0.5 });
  f.walls.forEach((w, i) => { close(w.a.x, was.walls[i].a.x + 1); close(w.b.y, was.walls[i].b.y + 0.5); });
  f.rooms[0].poly.forEach((q, i) => { close(q.x, was.rooms[0].poly[i].x + 1); close(q.y, was.rooms[0].poly[i].y + 0.5); });
  close(f.points[0].x, was.points[0].x + 1); close(f.points[0].y, was.points[0].y + 0.5);
  assert.equal(f.points[0].id, o.id);
  assert.equal(f.openings[0].t, t);
});

test('two outlets on different walls move together, each along its own wall', () => {
  const f = room(), a = put(f, 'outlet', 2, 0.2), b = put(f, 'outlet', 0.2, 2), was = structuredClone([a, b]);
  moveGroup(f, [a.id, b.id], { x: 0.5, y: 0.2 });
  close(a.x, was[0].x + 0.5); close(a.y, was[0].y); close(b.x, was[1].x); close(b.y, was[1].y + 0.2);
});

test('line up: what hangs on a wall that runs the other way stays, and is counted', () => {
  const f = room(), a = put(f, 'ceiling', 1, 1), b = put(f, 'ceiling', 3, 2), c = put(f, 'outlet', 0.2, 3);
  assert.deepEqual(alignObjects(f, [a.id, b.id, c.id], 'top', boxOf), { moved: 2, stuck: 0 }); // the outlet goes along its wall
  close(b.y, 1); close(c.y, 1);
  assert.deepEqual(alignObjects(f, [a.id, c.id], 'right', boxOf), { moved: 0, stuck: 1 });
  close(a.x, 1);
});

test('the same space between furniture of different width; the outer two stay', () => {
  const f = room(), xs = [addFixture(f, 'sofa', { x: 1.2, y: 2 }), addFixture(f, 'desk', { x: 2.6, y: 2 }), addFixture(f, 'toilet', { x: 4.7, y: 2 })];
  assert.equal(distributeObjects(f, xs.map((x) => x.id), 'x', boxOf).moved, 1);
  const [p, q, r] = xs.map((x) => boxOf(f, 'fixtures', x));
  close(q.x0 - p.x1, r.x0 - q.x1); assert.equal(xs[0].x, 1.2); assert.equal(xs[2].x, 4.7);
});

test('the same height as the first; a ceiling point has none', () => {
  const f = room(), a = put(f, 'switch', 0.2, 1), b = put(f, 'outlet', 0.2, 2), c = put(f, 'ceiling', 2, 2);
  assert.equal(levelObjects(f, [a.id, c.id, b.id]), 1);
  assert.deepEqual([b.h, c.h], [a.h, null]);
});

test('a box on the plan takes points by their place and walls only as a whole; the same type is found', () => {
  const f = room(), a = put(f, 'ceiling', 1, 1), b = put(f, 'ceiling', 4, 3);
  const wallBox = (g, kind, o) => (kind === 'walls' ? { x0: Math.min(o.a.x, o.b.x), x1: Math.max(o.a.x, o.b.x), y0: Math.min(o.a.y, o.b.y), y1: Math.max(o.a.y, o.b.y) } : boxOf(g, kind, o));
  assert.deepEqual(objectsIn(f, { x0: -1, y0: -1, x1: 2, y1: 5 }, ['walls', 'points'], wallBox), [f.walls[3].id, a.id]);
  assert.deepEqual(sameType(f, [a.id]), [a.id, b.id]);
});

test('snapping: to a wall end, straight on, or to the centimetre when it is off', () => {
  const f = room();
  assert.deepEqual(snapAt(f, { x: 0.1, y: 0.1 }), { x: 0, y: 0, kind: 'end' });
  assert.deepEqual(snapAt(f, { x: 3.02, y: 2.11 }, { x: 1, y: 2 }), { x: 3, y: 2, kind: 'line' });
  assert.deepEqual(snapAt(f, { x: 3.023, y: 2.118 }, { x: 1, y: 2 }, { on: false }), { x: 3.02, y: 2.12, kind: null });
});

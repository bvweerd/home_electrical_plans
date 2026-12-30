// A curved wall: a chain of short walls. What hangs on it follows, and straight again gives back what there was.
import test from 'node:test';
import assert from 'node:assert/strict';
import { project, rules, outlet } from './helpers.mjs';
import { bendWall, piecesOf, bowOf } from '../app/js/ui/curve.js';
import { deleteIds } from '../app/js/ui/edit.js';
import { normalise, clone } from '../app/js/core/model.js';
import { area, dist, pointInPoly, outlineDistance } from '../app/js/core/geom.js';
import { generateHouse } from '../app/js/import/generate.js';
import { suggestProject } from '../app/js/suggest/index.js';
import { analyse } from '../app/js/analysis/index.js';
import { renderFloor } from '../app/js/output/drawing.js';
import { POINT_TYPES } from '../app/js/core/types.js';

const wall = (id, a, b) => ({ id, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness: 0.2, exterior: true });
/** Two rooms side by side below one long wall of 8 m, with a wall between them, a window and an outlet. */
function plan() {
  const p = project({ rooms: [{ id: 'r', type: 'living', rect: [4.1, 0.1, 7.9, 3.9] }], points: [outlet('o', 6, 0.1, { roomId: 'r', wallId: 'top', angle: 90 })] });
  const f = p.buildings[0].floors[0];
  f.rooms[0].poly = [[0.1, 0.1], [3.9, 0.1], [3.9, 3.9], [0.1, 3.9]].map(([x, y]) => ({ x, y }));
  f.walls = [wall('top', [0, 0], [8, 0]), wall('mid', [4, 0], [4, 4]), wall('left', [0, 0], [0, 4]), wall('right', [8, 0], [8, 4]), wall('low', [0, 4], [8, 4])];
  f.openings = [{ id: 'win', wallId: 'top', kind: 'window', t: 2, width: 1.2, sill: 0.8 }];
  return { p, f };
}
const w = (f, id) => f.walls.find((x) => x.id === id);

test('a bow of 1 m outwards: the chain is closed, on the arc, and rooms, window, outlet and the middle wall follow', () => {
  const { p, f } = plan(), ids = bendWall(f, w(f, 'top'), -1), list = piecesOf(f, w(f, 'top'));
  assert.equal(ids.length, list.length);
  assert.ok(list.length >= 4);
  assert.deepEqual([list[0].a, list.at(-1).b], [{ x: 0, y: 0 }, { x: 8, y: 0 }]);
  const R = (16 + 1) / 2;                                              // radius of an arc over 8 m with a bow of 1 m
  for (const x of list) assert.ok(Math.abs(dist(x.b, { x: 4, y: -1 + R }) - R) < 0.002);
  // the wall between the rooms reaches the curve; both rooms grew to it and keep the thickness
  assert.ok(Math.abs(w(f, 'mid').a.x - 4) < 1e-6 && w(f, 'mid').a.y < -0.9);
  const segment = (2 / 3) * 8 * 1;                                     // area under a flat arc
  assert.ok(Math.abs(f.rooms.reduce((s, r) => s + area(r.poly), 0) - (2 * 3.8 * 3.8 + segment)) < 0.5); // the pieces are straight, so a little less
  const win = f.openings[0], on = w(f, win.wallId);
  assert.ok(on.arc && win.t - win.width / 2 >= -1e-6 && win.t + win.width / 2 <= dist(on.a, on.b) + 1e-3);
  const o = f.points[0], r = f.rooms.find((x) => x.id === 'r');
  assert.ok(w(f, o.wallId).arc && outlineDistance(o, r.poly) < 0.02 && o.y < -0.5, JSON.stringify(o));
  // it survives a file, and counts as bent
  const again = normalise(JSON.parse(JSON.stringify(p))).buildings[0].floors[0];
  assert.deepEqual(again.walls, f.walls);
  assert.equal(bowOf(again, w(again, 'top')), -1);
});

test('straight again gives back the wall, the rooms and what hangs on it', () => {
  const { f } = plan(), was = clone(f);
  bendWall(f, w(f, 'top'), -1);
  bendWall(f, w(f, 'top'), 0.6);
  bendWall(f, w(f, 'top'), 0);
  assert.equal(f.walls.length, was.walls.length);
  assert.equal(w(f, 'top').arc, undefined);
  assert.ok(Math.abs(f.openings[0].t - 2) < 0.08 && f.openings[0].wallId === 'top');
  for (const [i, r] of f.rooms.entries()) assert.ok(r.poly.length === 4 && Math.abs(area(r.poly) - area(was.rooms[i].poly)) < 0.05, `${r.id} ${JSON.stringify(r.poly)}`);
  assert.ok(Math.abs(f.points[0].x - 6) < 0.05, JSON.stringify(f.points[0]));
  assert.ok(dist(f.points[0], was.points[0]) < 0.05 && f.points[0].angle === 90);
});

test('a window that does not fit changes nothing; a curved wall is deleted as a whole', () => {
  const { p, f } = plan();
  f.openings[0].width = 7;
  f.openings[0].t = 4;
  const was = clone(f);
  assert.equal(bendWall(f, w(f, 'top'), 2), null);
  assert.deepEqual(f, was);
  f.openings = [];
  const ids = bendWall(f, w(f, 'top'), 2);
  deleteIds(p, [ids[2]]);
  assert.equal(f.walls.length, 4);
});

test('a house with a curved outer wall goes through suggestions, checks and drawing', () => {
  const p = generateHouse({ seed: 4, floors: 1, bedrooms: 3 }), f = p.buildings[0].floors[0];
  const long = f.walls.filter((x) => x.exterior).sort((a, b) => dist(b.a, b.b) - dist(a.a, a.b));
  const bent = long.some((x) => [0.8, -0.8].some((s) => bendWall(f, x, s)));
  assert.ok(bent);
  suggestProject(p, rules);
  const a = analyse(p, rules), svg = renderFloor(p, p.buildings[0], f, { analysis: a });
  assert.ok(f.points.length > 20 && !/NaN|undefined/.test(svg));
  for (const q of f.points.filter((x) => x.roomId && x.h != null && !POINT_TYPES[x.type].outdoor)) { const r = f.rooms.find((x) => x.id === q.roomId); assert.ok(pointInPoly(q, r.poly) || outlineDistance(q, r.poly) < 0.1, q.type); }
});

// The house in three dimensions: the solids, the 3D scene and the IFC file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { project, rules, outlet } from './helpers.mjs';
import { analyse } from '../app/js/analysis/index.js';
import { generateHouse } from '../app/js/import/generate.js';
import { suggestProject } from '../app/js/suggest/index.js';
import { wallParts, triangles, runLines } from '../app/js/output/solid.js';
import { buildScene } from '../app/js/output/scene.js';
import { projectIfc, globalId, ifcText } from '../app/js/output/ifc.js';
import { matrix } from '../app/js/ui/view3d.js';
import { area } from '../app/js/core/geom.js';

const house = generateHouse({ seed: 13, floors: 2, bedrooms: 4, garage: true });
suggestProject(house, rules);
const analysis = analyse(house, rules);
const pts = (list) => list.map(([x, y]) => ({ x, y }));

test('a wall around a door and a window: the solid parts and the holes fill it exactly', () => {
  const w = { id: 'w', a: { x: 0, y: 0 }, b: { x: 5, y: 0 }, thickness: 0.2 };
  const { solids, openings } = wallParts({ openings: [{ id: 'd', wallId: 'w', kind: 'door', t: 1, width: 0.9 }, { id: 'v', wallId: 'w', kind: 'window', t: 3, width: 1.2, sill: 0.8 }] }, w, 2.4);
  const size = (b) => area(b.corners) * (b.z1 - b.z0), sum = (l) => l.reduce((s, b) => s + size(b), 0);
  assert.ok(Math.abs(sum(solids) + sum(openings) - 5 * 0.2 * 2.4) < 1e-9);
  assert.ok(Math.abs(sum(openings) - 0.2 * (0.9 * 2.1 + 1.2 * 1.2)) < 1e-9);
});

test('a room with an inside corner, and one with a point on a straight side, are covered by their triangles', () => {
  for (const poly of [pts([[0, 0], [4, 0], [4, 2], [2, 2], [2, 4], [0, 4]]), pts([[0, 0], [2, 0], [4, 0], [4, 3], [0, 3]]), pts([[0, 0], [0, 3], [1, 1.5], [4, 3], [4, 0]])]) {
    for (const p of [poly, [...poly].reverse()]) assert.ok(Math.abs(triangles(p).reduce((s, t) => s + area(t.map((i) => p[i])), 0) - area(p)) < 1e-9);
  }
});

test('a conduit goes from box to box: in the wall at box height, or up, across and down', () => {
  const p = project({ points: [outlet('o', 1, 0), outlet('q', 3, 0), outlet('r', 3, 4, { h: 2 })] }), lines = runLines(p, analyse(p, rules)), at = (id) => lines.find((l) => l.to === id);
  const wall = lines.find((l) => l.kind === 'wall'), up = lines.find((l) => l.kind === 'ceiling');
  assert.deepEqual(new Set(wall.path.map((x) => x.z)), new Set([0.25]));
  assert.equal(Math.max(...up.path.map((x) => x.z)), 2.4);
  for (const l of lines) { const o = { o: [1, 0, 0.25], q: [3, 0, 0.25], r: [3, 4, 2] }[l.to]; assert.deepEqual(Object.values(l.path.at(-1)), o); }
  assert.ok(at('o'));
});

test('the 3D scene of a house: whole triangles, no gaps in the numbers, one floor is less than all', () => {
  const all = buildScene(house, analysis), one = buildScene(house, analysis, { floorId: house.buildings[0].floors[1].id, runs: false });
  for (const s of [all, one]) for (const a of [s.solid, s.walls]) assert.ok(a.length > 0 && a.length % 27 === 0 && a.every(Number.isFinite));
  assert.ok(one.solid.length < all.solid.length);
  assert.ok(buildScene(project(), null).size > 0);
});

test('the camera: the place looked at is in the middle, east is on the right and north is up', () => {
  const { m } = matrix({ at: [3, 4, 0], far: 10, yaw: 0, pitch: 1.2 }, 1.5), on = (x, y, z) => { const v = [0, 1, 2, 3].map((i) => m[i] * x + m[i + 4] * y + m[i + 8] * z + m[i + 12]); return v.map((q) => q / v[3]); };
  const c = on(3, 4, 0);
  assert.ok(Math.abs(c[0]) < 1e-9 && Math.abs(c[1]) < 1e-9 && Math.abs(c[2]) < 1);
  assert.ok(on(4, 4, 0)[0] > 0.01 && on(3, 3, 0)[1] > 0.01 && on(3, 4, 1)[1] > 0.01);
});

test('IFC: every reference exists, ids are unique and stay the same, and everything of the plan is in it', () => {
  const s = projectIfc(house, analysis, { date: '2026-12-30T12:00:00' }), rows = [...s.matchAll(/^#(\d+)=(\w+)\((.*)\);$/gm)];
  assert.ok(s.startsWith('ISO-10303-21;') && s.includes("FILE_SCHEMA(('IFC4'))") && !/NaN|undefined|Infinity/.test(s));
  const ids = new Set(rows.map((r) => r[1]));
  assert.equal(ids.size, rows.length);
  for (const r of rows) for (const [, ref] of r[3].replace(/'(?:[^']|'')*'/g, '').matchAll(/#(\d+)/g)) assert.ok(ids.has(ref) && +ref < +r[1], r[0]);
  const guids = rows.map((r) => /^'([0-3][0-9A-Za-z_$]{21})',/.exec(r[3])?.[1]).filter(Boolean);
  assert.equal(new Set(guids).size, guids.length);
  const count = (k) => rows.filter((r) => r[2] === k).length, floors = house.buildings.flatMap((b) => b.floors), n = (k) => floors.reduce((t, f) => t + f[k].length, 0);
  assert.equal(count('IFCWALL'), n('walls'));
  assert.equal(count('IFCDOOR') + count('IFCWINDOW'), n('openings'));
  assert.equal(count('IFCSPACE'), n('rooms'));
  assert.equal(count('IFCELECTRICDISTRIBUTIONBOARD'), n('panels'));
  assert.equal(count('IFCCABLECARRIERSEGMENT'), runLines(house, analysis).length);
  assert.ok(floors.every((f) => f.points.every((p) => s.includes(`'${globalId(p.id)}'`))));
  assert.equal(s, projectIfc(house, analysis, { date: '2026-12-30T12:00:00' }));
});

test('IFC text: Swedish letters, quotes and backslashes are written as the format asks', () => {
  assert.equal(ifcText("Kök's \\ 1"), "'K\\X2\\00F6\\X0\\k''s \\\\ 1'");
});

test('IFC leaves out the address and the names of people', () => {
  const p = project({ points: [outlet('o', 1, 0)] });
  p.settings.details = { ...(p.settings.details ?? {}), address: 'Storgatan 1', installer: 'Kim Karlsson' };
  assert.ok(!/Storgatan|Karlsson/.test(projectIfc(p, analyse(p, rules))));
});

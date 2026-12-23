// What a house design sends along (timber_frame_construction): the watts of a point count, central ventilation leaves
// out the fan per wet room, and the hob is kept from under a window.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from '../tools/lib.mjs';
import { generateHouse } from '../app/js/import/generate.js';
import { suggestProject } from '../app/js/suggest/index.js';
import { planCircuits } from '../app/js/analysis/circuits.js';
import { roomEdges } from '../app/js/suggest/roomgeo.js';
import { sanitize } from '../app/js/core/sanitize.js';

const rules = loadData();
const all = (p) => p.buildings.flatMap((b) => b.floors.flatMap((f) => f.points));

test('the watts given with a point count in its circuit', () => {
  const p = generateHouse({ seed: 3, floors: 1, bedrooms: 2 });
  suggestProject(p, rules);
  const f = p.buildings[0].floors[0], room = f.rooms.find((r) => r.type === 'bedroom'), wall = f.walls[0];
  for (const [id, load] of [['r1', 900], ['r2', 800]]) f.points.push({ id, type: 'fixed', x: wall.a.x, y: wall.a.y, h: 0.25, roomId: room.id, appliance: 'radiator', load, circuit: 'Heating 1', pinned: true });
  const c = planCircuits(p, rules).boards[0].circuits.find((x) => x.userKey === 'Heating 1');
  assert.equal(c.loadW, 1700);
  assert.equal(c.diversity, 1);
  assert.equal(sanitize({ buildings: [{ floors: [{ points: [{ id: 'a', x: 0, y: 0, load: '300' }] }] }] }).buildings[0].floors[0].points[0].load, 300);
});

test('central ventilation: no extract fan in the wet rooms', () => {
  for (const ventilation of ['room', 'central']) {
    const p = generateHouse({ seed: 5, floors: 2, bedrooms: 3 });
    p.settings.ventilation = ventilation;
    suggestProject(p, rules);
    const fans = all(p).filter((x) => x.appliance === 'fan').length;
    assert.ok(ventilation === 'central' ? fans === 0 : fans > 0, `${ventilation}: ${fans} fans`);
  }
});

test('the hob is not under a window when the worktop has room beside it', () => {
  let n = 0, under = 0;
  for (let seed = 1; seed <= 120; seed++) {
    const p = generateHouse({ seed, floors: 1 + (seed % 2), bedrooms: 1 + (seed % 4), shape: seed % 3 ? 'rect' : 'L' });
    suggestProject(p, rules);
    for (const f of p.buildings[0].floors) for (const x of f.fixtures.filter((q) => q.type === 'hob')) {
      const e = roomEdges(f, f.rooms.find((r) => r.id === x.roomId))[x.edge], wt = f.fixtures.find((q) => q.type === 'worktop' && q.roomId === x.roomId);
      const glass = (s) => e.openings.some((o) => o.o.kind === 'window' && s + 0.3 > o.s0 && s - 0.3 < o.s1);
      n++;
      if (!glass(x.s)) continue;
      // under a window only when no place on the worktop is clear of it
      const s0 = wt.s0 ?? wt.s - wt.w / 2, s1 = wt.s1 ?? wt.s + wt.w / 2, free = [];
      for (let s = s0 + 0.3; s <= s1 - 0.3; s += 0.05) if (!glass(s) && !f.fixtures.some((q) => q !== x && q.edge === x.edge && q.roomId === x.roomId && q.type !== 'worktop' && Math.abs(q.s - s) < ((q.w ?? 0.6) + 0.6) / 2 - 0.01)) free.push(s);
      if (free.length) under++;
    }
  }
  assert.ok(n > 50);
  assert.equal(under, 0);
});

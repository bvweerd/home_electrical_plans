// The A3 drawing set: numbers, title blocks, true scale, dimensions that add up, heights, north arrow and symbols.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rules, project } from './helpers.mjs';
import { analyse } from '../app/js/analysis/index.js';
import { normalise } from '../app/js/core/model.js';
import { generateHouse } from '../app/js/import/generate.js';
import { suggestProject } from '../app/js/suggest/index.js';
import { drawingSet, printableSet } from '../app/js/output/sheets.js';
import { chainStops, dimensionsSvg, outerBox } from '../app/js/output/dimensions.js';
import { heightNote } from '../app/js/output/drawing.js';
import { singleLineSVG } from '../app/js/output/panel.js';
import { SYMBOLS } from '../app/js/output/symbols.js';
import { AREA } from '../app/js/output/sheet.js';

const house = (seed = 4) => { const p = generateHouse({ seed, floors: 2, bedrooms: 3, garage: true }); suggestProject(p, rules); return p; };
const opts = { date: '2026-01-01' };

test('every sheet has its own number, the total, a title block and a scale (or says there is none)', () => {
  const p = house(), set = drawingSet(p, analyse(p, rules), rules, opts);
  assert.deepEqual([...new Set(set.map((s) => s.kind))], ['plan', 'routes', 'elevation', 'board']);
  set.forEach((s, i) => {
    assert.equal(s.id, `E60-${String(i + 1).padStart(2, '0')}`);
    assert.ok(s.svg.includes(`>${s.id}</text>`) && s.svg.includes(`>sheet ${i + 1}/${set.length}</text>`), s.id);
    assert.match(s.svg, s.kind === 'board' ? />not to scale</ : />1:(50|100|200) \(A3\)</);
    assert.equal(s.svg.includes('class="scalebar"'), s.kind !== 'board');
    assert.ok(!/undefined|NaN/.test(s.svg), s.id);
  });
  assert.match(printableSet(set, 'x'), /@page\{size:420mm 297mm;margin:0\}/);
});

test('a plan is drawn at the scale in its title block and fits the drawing area', () => {
  for (const seed of [1, 4, 9, 13]) {
    const p = house(seed);
    for (const s of drawingSet(p, analyse(p, rules), rules, opts).filter((x) => x.kind === 'plan')) {
      const scale = Number(/>1:(\d+) \(A3\)</.exec(s.svg)[1]), [, x, y, k] = /<g transform="translate\(([\d.]+) ([\d.]+)\) scale\(([\d.]+)\)/.exec(s.svg).map(Number);
      assert.ok(Math.abs(k - 1000 / scale) < 0.01);
      assert.ok(x >= AREA.x && y >= AREA.y && x < AREA.x + AREA.w && y < AREA.y + AREA.h);
    }
  }
});

const wall = (id, ax, ay, bx, by) => ({ id, a: { x: ax, y: ay }, b: { x: bx, y: by }, thickness: 0.2, exterior: true });
const room = (id, x0, y0, x1, y1) => ({ id, type: 'hall', poly: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }] });
// an L: 8 × 6 m between wall centres, the part right of x = 5 only 4 m deep
const angle = {
  walls: [wall('n', 0, 0, 8, 0), wall('e', 8, 0, 8, 4), wall('s1', 8, 4, 5, 4), wall('step', 5, 4, 5, 6), wall('s2', 5, 6, 0, 6), wall('w', 0, 6, 0, 0)],
  rooms: [room('a', 0.1, 0.1, 4.9, 5.9), room('b', 4.9, 0.1, 7.9, 3.9)], points: [], panels: [],
  openings: [{ id: 'o', wallId: 'n', kind: 'window', t: 2, width: 1.2 }, { id: 'd', wallId: 's1', kind: 'door', t: 1, width: 0.9 }],
};

test('dimensions: outer faces, openings and corners of a stepped house, adding up to the overall size', () => {
  const r = (l) => l.map((v) => Math.round(v * 1000));
  assert.deepEqual(r(Object.values(outerBox(angle))), [-100, -100, 8100, 6100]);
  assert.deepEqual(r(chainStops(angle, 'top')), [-100, 1400, 2600, 8100]);
  assert.deepEqual(r(chainStops(angle, 'bottom')), [-100, 5100, 6550, 7450, 8100]);
  assert.deepEqual(r(chainStops(angle, 'right')), [-100, 4100, 6100]);
  const labels = [...dimensionsSvg(angle, 20, { top: 0.3, bottom: 0.3, left: 0.3, right: 0.3 }).matchAll(/>(\d+)<\/text>/g)].map((m) => Number(m[1]));
  assert.deepEqual(labels, [1500, 1200, 5500, 8200, 5200, 1450, 900, 650, 8200, 6200, 4200, 2000, 6200]);
  assert.equal(dimensionsSvg({ ...angle, walls: [] }, 20, {}), '');
});

test('a height stands at the point only where it differs from the legend', () => {
  assert.equal(heightNote({ type: 'outlet', h: 0.25 }), '');
  assert.equal(heightNote({ type: 'outlet', h: 0.7 }), 'h 700');
  assert.equal(heightNote({ type: 'worktop_outlet', h: 1.15 }), 'h 1150'); // same symbol as an outlet at 250
  assert.equal(heightNote({ type: 'fixed', h: 0.5 }), 'h 500');
  assert.equal(heightNote({ type: 'ceiling' }), '');
});

test('the north arrow is drawn only when north is known', () => {
  const p = project(), svg = (north) => { const q = normalise({ ...p, north }); return drawingSet(q, analyse(q, rules), rules, opts)[0].svg; };
  assert.match(svg(30), /class="north"[^>]*rotate\(30\)/);
  assert.match(svg(0), /class="north"/);
  for (const v of [undefined, null, 'up']) assert.ok(!svg(v).includes('class="north"'));
});

test('symbols: the earth bar touches the round side, a two-way switch has opposite arms', () => {
  assert.match(SYMBOLS.outlet({ sockets: 1 }), /<line x1="-0.16" y1="0.13" x2="0.16" y2="0.13"\/>/);
  assert.match(SYMBOLS.switch2({}), /x2="0.15" y2="0.38"[\s\S]*x2="-0.15" y2="0.02"/);
  assert.ok(!SYMBOLS.ceiling({}).includes('circle'));
});

test('the single-line diagram breaks into rows and keeps every group', () => {
  const p = house(), a = analyse(p, rules);
  for (const b of a.plan.boards) for (const perRow of [3, 18, Infinity]) {
    const svg = singleLineSVG(p, a.plan, b, undefined, { perRow });
    assert.equal(svg.match(/class="breaker"/g)?.length ?? 0, b.circuits.length);
    assert.equal((svg.match(/<g[ >]/g) ?? []).length, (svg.match(/<\/g>/g) ?? []).length);
  }
});

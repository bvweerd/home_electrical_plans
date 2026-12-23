// Projects from a share link or a file are not trusted: nothing in them may become markup in the drawing, the
// report or the lists, and a damaged file may not stop the app.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, loadData } from '../tools/lib.mjs';
import { normalise } from '../app/js/core/model.js';
import { NotAProject } from '../app/js/core/sanitize.js';
import { generateHouse } from '../app/js/import/generate.js';
import { suggestProject } from '../app/js/suggest/index.js';
import { analyse } from '../app/js/analysis/index.js';
import { setMeasured } from '../app/js/analysis/measure.js';
import { renderFloor } from '../app/js/output/drawing.js';
import { reportHTML } from '../app/js/output/report.js';
import { drawingSet, printableSet } from '../app/js/output/sheets.js';
import { elevationsSvg } from '../app/js/output/elevation.js';

const rules = loadData();
const copy = (o) => JSON.parse(JSON.stringify(o));
const house = (seed = 3) => { const p = generateHouse({ seed, floors: 2, bedrooms: 3, garage: true }); suggestProject(p, rules); return p; };

function outputs(p) {
  const a = analyse(p, rules);
  const html = [reportHTML(p, a, rules), printableSet(drawingSet(p, a, rules), p.name)];
  for (const b of p.buildings) for (const f of b.floors) {
    html.push(renderFloor(p, b, f, { analysis: a, layers: new Set(['background', 'rooms', 'fixtures', 'points', 'runs', 'data', 'links', 'labels']) }));
    for (const r of f.rooms) html.push(elevationsSvg(p, f, r, rules, {}));
  }
  return html.join('\n');
}

/** Every place in a document where a value stands: [holder, key]. */
function* places(o) {
  for (const [k, v] of Object.entries(o)) { if (v !== null && typeof v === 'object') yield* places(v); else yield [o, k]; }
}

test('a project written by the app passes unchanged', () => {
  const example = JSON.parse(fs.readFileSync(path.join(ROOT, 'app/examples/example.json'), 'utf8'));
  const p = normalise(copy(example));
  assert.deepEqual(copy(p.buildings), example.buildings);
  for (const [k, v] of Object.entries(example.settings)) assert.deepEqual(p.settings[k], v, k);
  for (let seed = 1; seed <= 20; seed++) {
    const h = house(seed);
    h.overrides['custom:Kök & "hall"'] = { prot: 16, curve: 'B', cable: '3G2.5', label: 'Kök <1>' };
    h.revisions = [{ rev: 'A', date: '2026-01-01', note: 'first' }];
    h.buildings[0].floors[0].routes = { 'a>b': { via: [{ x: 1, y: 2 }] }, 's:a>b': { riser: { x: 1, y: 2 }, via: [], via2: [] } };
    assert.deepEqual(copy(normalise(copy(h))), copy(h));
  }
});

test('markup in any value of a project never reaches the drawing or the report as markup', () => {
  const payload = '"><img src=x onerror=alert(1)>';
  const base = house();
  base.details = { address: 'Storgatan 1', property: 'Lunden 4:12', client: 'Lo', designer: 'Kim', company: 'El AB', person: 'Kim', registration: '77' };
  setMeasured(base, analyse(base, rules).tests.rows.find((r) => r.of === 'group'), 'zs', 0.8, 'C 1');
  base.measurements.list.push({ of: 'group', key: 'gone', sig: 'x', name: 'Old group', riso: 5, date: '2026-01-01' });
  Object.assign(base.measurements, { by: 'Kim', date: '2026-01-01', instrument: 'Meter' });
  Object.assign(base.measurements.list[0], { by: 'Lo', instrument: 'Other' });
  base.revisions = [{ rev: 'A', date: '2026-01-01', note: 'first' }];
  base.north = 30;
  base.buildings[0].floors[0].background = { src: 'data:image/png;base64,AAAA', x: 0, y: 0, scale: 50, w: 100, h: 100, opacity: 0.3 };
  const all = [...places(base)].length;
  assert.ok(all > 1000);
  // each value of the document in turn, a batch at a time: other values stay right, so every output is made
  for (let offset = 0; offset < 12; offset++) {
    const p = copy(base);
    [...places(p)].forEach(([o, k], i) => { if (i % 12 === offset) o[k] = payload; });
    assert.ok(!outputs(normalise(p)).includes('<img src=x'), `batch ${offset}`);
  }
  const keys = copy(base);
  keys.buildings[0].floors[0].routes = { [payload]: { via: [{ x: 1, y: 1 }] } };
  keys.overrides[payload] = { prot: 16 };
  assert.ok(!outputs(normalise(keys)).includes('<img src=x'));
});

test('a background from another site is not fetched', () => {
  const p = house();
  p.buildings[0].floors[0].background = { src: 'https://example.com/track.png', x: 0, y: 0, scale: 50, w: 100, h: 100 };
  assert.equal(normalise(p).buildings[0].floors[0].background.src, null);
});

test('damaged objects are left out and the rest still works', () => {
  const p = house();
  const f = p.buildings[0].floors[0];
  const n = f.points.length;
  f.points.push(null, 5, { id: 'q', type: 'outlet' }, { id: 'r', type: 'outlet', x: '1.5', y: 2, h: 0.3 });
  f.rooms.push({ id: 'empty', type: 'hall' });
  f.walls.push({ id: 'w', a: { x: 1 } });
  f.openings.push({ id: 'o', kind: 'door' });
  p.settings.mainFuse = 'a lot';
  const c = normalise(p);
  assert.equal(c.buildings[0].floors[0].points.length, n + 1);
  assert.equal(c.buildings[0].floors[0].points.at(-1).x, 1.5);
  assert.equal(c.settings.mainFuse, 20);
  assert.ok(outputs(c).length > 1000);
});

test('a file that is not a project is refused, an empty one opens as an empty plan', () => {
  for (const x of [null, 5, 'text', [], { buildings: 'no' }]) assert.throws(() => normalise(x), NotAProject);
  assert.equal(normalise({}).buildings[0].floors.length, 1);
  assert.equal(normalise({ buildings: [{ floors: [] }] }).buildings[0].floors.length, 1);
});

test('a number no house has does not stall the analysis', () => {
  const p = house();
  Object.assign(p.buildings[0].floors[0].panels.find((x) => x.kind === 'main'), { rcdCount: 1e9, modules: 1e9 });
  p.buildings[0].floors[0].walls[0].b.x = 1e12;
  p.overrides = { [analyse(p0(), rules).plan.boards[0].circuits[0].key]: { rcd: 'JFB99999999' } };
  const n = normalise(p), main = n.buildings[0].floors[0].panels.find((x) => x.kind === 'main');
  assert.equal(main.rcdCount, undefined);
  assert.equal(main.modules, undefined);
  assert.ok(n.buildings[0].floors[0].walls.length < p.buildings[0].floors[0].walls.length);
  assert.ok(analyse(n, rules).plan.boards[0].rcds.length < 10);
});
const p0 = () => normalise(house());

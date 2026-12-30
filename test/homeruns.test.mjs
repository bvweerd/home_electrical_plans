// The way to the consumer unit in the route drawing: an arrow with all groups together, the whole line where it matters.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rules, project, run, circuits, outlet } from './helpers.mjs';
import { analyse } from '../app/js/analysis/index.js';
import { generateHouse } from '../app/js/import/generate.js';
import { suggestProject } from '../app/js/suggest/index.js';
import { renderFloor, renderSheet } from '../app/js/output/drawing.js';
import { homeArrow, arc } from '../app/js/output/homeruns.js';

const homes = (svg) => [...svg.matchAll(/<g class="home" data-seg="([^"]+)">.*?<text[^>]*>([^<]*)<\/text>/g)].map((m) => ({ seg: m[1], label: m[2] }));
/** The part of one group: groups that share a junction box have runs with the same key. */
const groupOf = (svg, key) => svg.split('<g class="run-group').find((x) => x.includes(`data-circuit="${key}"`)) ?? '';
const unesc = (s) => s.replaceAll('&gt;', '>');
const bundles = (svg) => [...svg.matchAll(/<g class="bundle" data-keys="([^"]+)" data-segs="([^"]+)".*?<\/g>/gs)].map((m) => ({ keys: m[1].split('\n'), segs: unesc(m[2]).split(' '), n: +/>(\d+)<\/text>/.exec(m[0])[1] }));
const segs = (svg) => [...svg.matchAll(/data-seg="([^"]+)"/g)].map((m) => m[1]);
const draw = (p, a, ctx = {}, b = 0, f = 0) => renderFloor(p, p.buildings[b], p.buildings[b].floors[f], { analysis: a, print: true, ...ctx });
const far = { points: [outlet('o1', 4, 0.5), outlet('o2', 4, 3.5)] };

test('every group of a house keeps its way to the consumer unit: as an arrow with its number, or as a line when it is short', () => {
  for (const wiring of ['loop', 'junction']) {
    const p = generateHouse({ seed: 13, floors: 2, bedrooms: 4, garage: true });
    p.settings.wiring = wiring;
    suggestProject(p, rules);
    const a = analyse(p, rules);
    let arrows = 0;
    for (const [bi, b] of p.buildings.entries()) for (const [fi, f] of b.floors.entries()) {
      const svg = draw(p, a, {}, bi, fi);
      arrows += homes(svg).length;
      assert.ok(!/NaN|undefined/.test(svg));
      for (const board of a.plan.boards) for (const c of board.circuits) for (const s of a.runs.circuits.get(c.key)?.segments ?? []) {
        if (s.floorId !== f.id) continue;
        const key = `${s.from}>${s.to}`, part = groupOf(svg, c.key), all = segs(part), arrow = homes(part).find((x) => x.seg === key);
        assert.ok(all.includes(key) || bundles(svg).some((x) => x.keys.includes(c.key) && x.segs.includes(key)), `${c.key} ${key} is drawn`);
        if (arrow) {
          assert.equal(s.from, board.panel.id);
          assert.ok(arrow.label.includes(c.numberLabel));
          assert.equal(arrow.label.includes('⇅'), s.kind === 'floor');
          assert.equal(arrow.label.startsWith('U'), board.panel.kind !== 'main');
        }
      }
    }
    assert.ok(arrows > 10, `${arrows} arrows with ${wiring}`);
  }
});

test('a group on its own, and its own sheet, show the whole way; the sheet of all groups explains the arrow', () => {
  const p = project(far), a = analyse(p, rules), key = circuits(a).find((c) => c.points.includes('o1')).key, [b] = p.buildings;
  assert.equal(homes(draw(p, a)).length, 1);
  assert.equal(homes(draw(p, a, { focus: key })).length, 0);
  const all = renderSheet(p, b, b.floors[0], { analysis: a, sheet: 'trace' }), one = renderSheet(p, b, b.floors[0], { analysis: a, focus: key });
  assert.ok(all.includes('To the consumer unit, with the group number') && !one.includes('To the consumer unit'));
});

test('conduits between the same two places are one line with their number; a group on its own shows them all', () => {
  const light = { id: 'l', type: 'ceiling', x: 2, y: 2, h: null, angle: 0, roomId: 'hall' };
  const sw = { id: 's', type: 'switch', x: 0, y: 0.5, h: 1, angle: 0, roomId: 'hall', controls: ['l'] };
  const p = project({ points: [light, sw, outlet('o', 0.05, 0.6)] }), a = analyse(p, rules);
  const svg = draw(p, a), b = bundles(svg);
  assert.equal(b.length, 1);
  assert.equal(b[0].n, b[0].segs.length);
  assert.ok(b[0].n >= 2);
  assert.equal(bundles(draw(p, a, { focus: circuits(a)[0].key })).length, 0);
  // the lines in the bundle are not drawn a second time
  const rest = segs(svg.split('<g class="bundle"')[0]);
  for (const s of b[0].segs) assert.ok(!rest.includes(s) && !rest.includes(`s:${s}`));
  assert.ok(renderSheet(p, p.buildings[0], p.buildings[0].floors[0], { analysis: a, sheet: 'trace' }).includes('Several conduits on the same way'));
});

test('a way that somebody drew stays as drawn', () => {
  const a = run(far), s = circuits(a).flatMap((c) => a.runs.circuits.get(c.key).segments).find((x) => x.from === 'main');
  const p = project(far);
  p.buildings[0].floors[0].routes = { [`${s.from}>${s.to}`]: { via: [{ x: 2, y: 1 }] } };
  const svg = draw(p, analyse(p, rules));
  assert.equal(homes(svg).length, 0);
  assert.match(svg, /edited" data-seg="main>/);
});

test('the arrow points the right way and its number keeps clear of what stands there; a short way has none', () => {
  const way = arc({ x: 0, y: 0 }, { x: 5, y: 0 }, 0), free = homeArrow([way], '7', []);
  assert.ok(free.dir.x > 0.99 && free.at.x > free.tip.x);
  const hit = { x0: free.at.x - 0.1, x1: free.at.x + 0.1, y0: -0.1, y1: 0.1 }, next = homeArrow([way], '7', [hit]);
  assert.ok(next.box.x0 >= hit.x1 || next.box.x1 <= hit.x0);
  assert.equal(homeArrow([arc({ x: 0, y: 0 }, { x: 1, y: 0 }, 0)], '7', []), null);
});

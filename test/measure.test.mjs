// Measured values stay with the group they were measured on, are compared with the limits, and never pass when empty.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rules, project, outlet, appliance } from './helpers.mjs';
import { analyse } from '../app/js/analysis/index.js';
import { setMeasured, setMeta, dropMeasured, VISUAL_KEYS } from '../app/js/analysis/measure.js';
import { protocolHTML, VISUAL_ITEMS } from '../app/js/output/documents.js';
import { normalise } from '../app/js/core/model.js';
import { generateHouse } from '../app/js/import/generate.js';
import { suggestProject } from '../app/js/suggest/index.js';
import { encodeShare, decodeShare } from '../app/js/ui/store.js';

const base = (extra = {}) => project({ rooms: [{ id: 'living', type: 'living', rect: [4, 0, 9, 4] }], points: [outlet('a', 1, 0), outlet('b', 6, 0, { roomId: 'living', circuit: 'Own' })], ...extra });
const tests = (p) => analyse(p, rules).tests;
const row = (p, of, find = () => true) => tests(p).rows.find((r) => r.of === of && find(r));
const general = (p) => row(p, 'group', (r) => r.circuit.kind === 'general');
const enter = (p, r, values) => { for (const [k, v] of Object.entries(values)) setMeasured(p, r(p), k, v, 'name'); };
const codes = (p) => analyse(p, rules).checks.filter((m) => m.code.startsWith('measured')).map((m) => `${m.level} ${m.code}`);
const cleaned = (p) => normalise(JSON.parse(JSON.stringify(p)));

test('nothing measured: every value says so, no message, an empty form', () => {
  const p = base(), T = tests(p);
  assert.ok(T.rows.every((r) => Object.values(r.values).every((x) => x.state === 'none')));
  assert.deepEqual(codes(p), []);
  assert.equal(p.measurements, undefined);
  const html = protocolHTML(p, analyse(p, rules));
  assert.ok(!html.includes('not measured') && !html.includes('✓') && html.includes('class="fill"></td>'));
  assert.deepEqual(Object.keys(VISUAL_ITEMS), VISUAL_KEYS);
});

test('values against the limits; one that is still empty stays "not measured"', () => {
  const p = base(); // C10: Ia = 100 A; 0.95 × 230 / 100 = 2.18 Ω for warm wires, 2/3 × 230 / 100 = 1.53 Ω for cold ones
  enter(p, general, { riso: 1, zs: 1.53, rpe: 0.4 });
  const state = (k) => general(p).values[k].state;
  assert.deepEqual(['riso', 'zs', 'rpe', 'polarity', 'ok'].map(state), ['within', 'within', 'noted', 'none', 'none']);
  assert.deepEqual(codes(p), []);
  for (const [k, v, want, code] of [['zs', 1.54, 'warm', 'warn measured_warm'], ['zs', 2.18, 'warm', 'warn measured_warm'], ['zs', 2.19, 'out', 'warn measured_zs'], ['riso', 0.99, 'out', 'error measured_riso'], ['riso', 0, 'out', 'error measured_riso'], ['polarity', 'bad', 'out', 'error measured_bad']]) {
    const q = cleaned(p);
    enter(q, general, { [k]: v });
    assert.equal(general(q).values[k].state, want, `${k} ${v}`);
    assert.deepEqual(codes(q), [code]);
  }
  const html = protocolHTML(p, analyse(p, rules));
  assert.ok(html.includes('1.53 ✓') && html.includes('not measured') && html.includes('3 of '));
});

test('trip times: general and type S, and the RCD of a TT system', () => {
  const p = base({ garage: { feed: { rcd: 'rcd300s' }, points: [{ id: 'g', type: 'outlet', x: 1, y: 0, h: 1, angle: 0, roomId: 'garage' }] } });
  const jfb = (q) => row(q, 'rcd', (r) => r.key === 'JFB1' && r.building === 'b1'), feed = (q) => row(q, 'rcd', (r) => r.circuit?.kind === 'feed');
  enter(p, jfb, { t1: 301, t5: 40 });
  enter(p, feed, { t1: 301, t5: 151 });
  assert.deepEqual([jfb(p).values.t1.state, jfb(p).values.t5.state, feed(p).values.t1.state, feed(p).values.t5.state], ['out', 'within', 'within', 'out']);
  const tt = base({ settings: { earthing: 'TT' } });
  enter(tt, general, { zs: 1666 });
  assert.equal(general(tt).values.zs.state, 'within'); // 50 V / 30 mA
  enter(tt, general, { zs: 1667 });
  assert.deepEqual(codes(tt), ['error measured_zs_tt']);
  const none = base({ settings: { earthing: 'TT' }, overrides: { [general(base()).key]: { rcd: 'none' } } });
  assert.equal(general(none).values.zs.limit.max, 1.53); // no RCD: the breaker has to do it
});

test('a value measured at the meter above the one in the calculation gives a warning', () => {
  const p = base({ settings: { zsSupply: 0.3 } });
  enter(p, (q) => row(q, 'supply'), { zs: 0.31 });
  assert.deepEqual(codes(p), ['warn measured_supply']);
});

test('renumbered or renamed: the values go with their group', () => {
  const p = base();
  enter(p, general, { zs: 0.8 });
  const no = general(p).circuit.number;
  p.overrides[general(p).key] = { order: 9 };
  p.buildings[0].floors[0].points.unshift(appliance('w', 'washing_machine')); // another group comes in
  p.buildings[0].floors[0].rooms[0].name = 'Vestibule'; // the key of the group holds the name of the room
  const T = tests(p), has = T.rows.filter((r) => r.of === 'group' && r.values.zs.v != null);
  assert.equal(has.length, 1);
  assert.equal(has[0].circuit.kind, 'general');
  assert.notEqual(has[0].circuit.number, no);
  assert.equal(T.count.again + T.lost.length, 0);
});

test('two groups that swap their key keep their own values', () => {
  // "#2" is the second group of the same purpose and rooms: without the first one it takes over the first key
  const many = Array.from({ length: 20 }, (_, i) => outlet(`p${i}`, 0.2 * i, 0));
  const p = project({ points: many }), key = (n) => (q) => row(q, 'group', (r) => r.circuit.kind === 'general' && r.key.endsWith('#2') === (n === 2));
  enter(p, key(1), { zs: 0.5 });
  enter(p, key(2), { zs: 0.9 });
  const f = p.buildings[0].floors[0], first = new Set(key(1)(p).circuit.points);
  f.points = f.points.filter((o) => !first.has(o.id));
  const T = tests(p), left = T.rows.filter((r) => r.of === 'group' && r.circuit.kind === 'general');
  assert.equal(left.length, 1);
  assert.equal(left[0].values.zs.v, 0.9);
  assert.equal(T.lost.length + left[0].old.length, 1); // the other value is not a result any more
});

test('a changed group: measure again, also on paper, until there is a new value', () => {
  for (const change of [
    (p) => { p.overrides[general(p).key] = { cable: '3G2.5' }; },
    (p) => { p.overrides[general(p).key] = { prot: 16 }; },
    (p) => { p.buildings[0].floors[0].points.push(outlet('c', 3, 0)); },
    (p) => { p.buildings[0].floors[0].points[0].x += 1; },
    (p) => { p.buildings[0].floors[0].panels[0].y += 1; },
  ]) {
    const p = base();
    enter(p, general, { zs: 0.8, riso: 200 });
    change(p);
    const x = general(p).values.zs;
    assert.deepEqual([x.v, x.state, x.was], [null, 'again', 0.8]);
    assert.deepEqual(codes(p), ['warn measured_again']);
    assert.match(protocolHTML(p, analyse(p, rules)), /measure again<\/b> <span class="note">\(before the change: 0\.8\)/);
    enter(p, general, { zs: 0.7 });
    assert.deepEqual([general(p).values.zs.state, general(p).values.riso.state], ['within', 'again']);
    dropMeasured(p, general(p).old);
    assert.equal(general(p).values.riso.state, 'none');
  }
});

test('a visual inspection from before a change of the plan has to be done again', () => {
  const p = base(), visual = (q) => row(q, 'visual');
  enter(p, visual, { zones: 'ok' });
  assert.match(protocolHTML(p, analyse(p, rules)), /☑<\/td><td>Bathroom zones/);
  p.buildings[0].floors[0].points.push(outlet('c', 3, 0));
  assert.equal(visual(p).values.zones.state, 'again');
  assert.ok(!protocolHTML(p, analyse(p, rules)).includes('☑'));
});

test('a new suggestion run gives other ids, the values stay', () => {
  const p = normalise(suggestProject(generateHouse({ seed: 5, bedrooms: 3, garage: true }), rules));
  for (const r of tests(p).rows.filter((x) => x.of === 'group')) setMeasured(p, r, 'riso', 100);
  const before = tests(p);
  suggestProject(p, rules);
  const after = tests(p);
  assert.equal(after.count.filled, before.count.filled);
  assert.equal(after.count.again + after.lost.length, 0);
});

test('a group that is gone: its values are kept apart until they are deleted', () => {
  const p = base();
  enter(p, (q) => row(q, 'group', (r) => r.key === 'custom:Own'), { zs: 0.6 });
  p.buildings[0].floors[0].points.pop();
  const T = tests(p);
  assert.equal(T.lost.length, 1);
  assert.match(protocolHTML(p, analyse(p, rules)), /no longer in the plan<\/h3><ul><li>name: Zs 0\.6 Ω/);
  dropMeasured(p, T.lost);
  assert.equal(p.measurements, undefined);
});

test('a file keeps all of it, a share link leaves out who measured, and an emptied field leaves nothing', async () => {
  const p = base();
  setMeta(p, 'by', 'Kim Berg'); setMeta(p, 'date', '2026-12-20'); setMeta(p, 'instrument', 'Meter <1>');
  enter(p, general, { zs: 0.8, by: 'Lo Ek' });
  assert.deepEqual(cleaned(p).measurements, p.measurements);
  const html = protocolHTML(p, analyse(p, rules));
  for (const s of ['Kim Berg', '2026-12-20', 'Meter &lt;1&gt;', '(Lo Ek)']) assert.ok(html.includes(s), s);
  const shared = await decodeShare(await encodeShare(p));
  assert.ok(!/Kim Berg|Lo Ek/.test(JSON.stringify(shared)));
  assert.equal(general(normalise(shared)).values.zs.v, 0.8);
  enter(p, general, { zs: null, by: null });
  for (const k of ['by', 'date', 'instrument']) setMeta(p, k, '');
  assert.equal(p.measurements, undefined);
});

test('values from outside that cannot be a measurement are not one', () => {
  const p = base();
  enter(p, general, { zs: 0.8, riso: 5, polarity: 'ok' });
  const bad = (k, v) => { const q = JSON.parse(JSON.stringify(p)); q.measurements.list[0][k] = v; return general(normalise(q)).values[k].state; };
  for (const v of [0, -1, 'x', true, null, [], {}, 1e9]) assert.equal(bad('zs', v), 'none', JSON.stringify(v));
  assert.equal(bad('riso', -1), 'none');
  assert.equal(bad('polarity', true), 'none');
  assert.equal(bad('polarity', 'yes'), 'none');
  for (const list of [5, 'x', {}, [null, 3, {}]]) assert.equal(tests(normalise({ ...p, measurements: { list } })).count.filled, 0);
});

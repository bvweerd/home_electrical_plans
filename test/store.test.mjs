import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { Store, encodeShare, decodeShare } from '../app/js/ui/store.js';
import { Shelf } from '../app/js/ui/shelf.js';
import { newProject, normalise } from '../app/js/core/model.js';

/** The names of the plans in this browser. */
const saved = () => new Shelf().ids().map((id) => new Shelf().read(id).name).sort();
const open = () => new Store(new Shelf());
test.beforeEach(() => {
  globalThis.localStorage = Object.defineProperties({}, {
    getItem: { value(k) { return this[k] ?? null; } }, setItem: { value(k, v) { this[k] = String(v); }, configurable: true }, removeItem: { value(k) { delete this[k]; } },
  });
});

test('a plan survives the share link', async () => {
  const p = normalise(newProject('Hus <Åsa>'));
  assert.deepEqual(await decodeShare(await encodeShare(p)), JSON.parse(JSON.stringify(p)));
});

test('a link that unpacks to an enormous document is refused', async () => {
  const bomb = zlib.deflateRawSync(Buffer.alloc(30e6, 32)).toString('base64url');
  await assert.rejects(decodeShare(bomb), /too large/);
});

test('a plan from a link is not kept until it is changed, and then stands beside the others', () => {
  const st = open();
  st.load(newProject('Mine')); // its save still waits when the link is opened
  st.load(newProject('From a link'), { shared: true });
  st.flush();
  assert.deepEqual(saved(), ['Mine']);
  st.commit((p) => { p.settings.ev = true; });
  st.flush();
  assert.deepEqual(saved(), ['From a link', 'Mine']);
});

test('another plan gets a place of its own; undo does not go back to the one before', () => {
  const st = open();
  st.load(newProject('Mine'));
  st.load(newProject('Other'));
  st.undo();
  st.flush();
  assert.equal(st.project.name, 'Other');
  assert.deepEqual(saved(), ['Mine', 'Other']);
});

test('two tabs: a saved change is taken over, unless this tab has a change of its own that waits', () => {
  const a = open(); a.load(newProject('House')); a.flush();
  const b = open(); b.load(b.shelf.read(a.shelf.id), { id: a.shelf.id }); b.flush();
  const place = `hep.plan:${a.shelf.id}`;
  a.commit((p) => { p.name = 'Cabin'; }); a.flush();
  assert.equal(b.elsewhere('hep.plan:other', localStorage.getItem(place)), false);
  assert.equal(b.elsewhere(place, localStorage.getItem(place)), true);
  assert.equal(b.project.name, 'Cabin');
  assert.equal(b.elsewhere(place, localStorage.getItem(place)), false); // the same plan: nothing to say
  b.commit((p) => { p.name = 'Villa'; });
  assert.equal(b.elsewhere(place, JSON.stringify(newProject('Third'))), false);
  assert.equal(b.project.name, 'Villa');
  b.flush();
  assert.deepEqual(saved(), ['Villa']);
});

test('no room for the pictures: the plan is kept without them, and that is said', () => {
  const st = open(), said = [], keep = localStorage.setItem;
  st.onLost = (kept) => said.push(kept);
  Object.defineProperty(localStorage, 'setItem', { value(k, v) { if (v.length > 50000) throw new Error('full'); keep.call(this, k, v); } });
  const p = newProject('House');
  p.buildings[0].floors[0].background = { src: `data:image/png;base64,${'A'.repeat(60000)}`, w: 10, h: 10, x: 0, y: 0, scale: 0.01, opacity: 1 };
  st.load(p); st.flush();
  assert.deepEqual(said, ['bare']);
  assert.deepEqual(saved(), ['House']);
});

test('no room: safe() tries again, so a plan that was removed makes room; another plan is told anew', () => {
  const st = open(), said = [], keep = localStorage.setItem; let room = false;
  st.onLost = (kept) => said.push(kept);
  Object.defineProperty(localStorage, 'setItem', { configurable: true, value(k, v) { if (!room && k.startsWith('hep.plan:')) throw new Error('full'); keep.call(this, k, v); } });
  st.load(newProject('One')); assert.equal(st.safe(), false); assert.equal(st.safe(), false);
  assert.deepEqual(said, ['no'], 'said once');
  st.load(newProject('Two')); st.flush(); assert.deepEqual(said, ['no', 'no'], 'and for the next plan again');
  room = true; assert.equal(st.safe(), true); assert.deepEqual(saved(), ['Two']);
});

test('a file that is not a plan leaves the open plan alone', () => {
  const st = open();
  st.load(newProject('Mine'));
  assert.throws(() => st.load({ buildings: 3 }));
  assert.equal(st.project.name, 'Mine');
});

test('the one plan of an older version gets a place, and is open', () => {
  const st = open(); localStorage.setItem('hep.project.v1', JSON.stringify(newProject('Old')));
  st.shelf.before(); st.shelf.before();
  assert.equal(st.shelf.read(st.shelf.last()).name, 'Old'); assert.equal(localStorage.getItem('hep.project.v1'), null); assert.deepEqual(saved(), ['Old']);
});
test('a tab with the older version that writes its plan once more does not replace the one that was taken over', () => {
  const st = open(); localStorage.setItem('hep.project.v1', JSON.stringify(newProject('Old'))); st.shelf.before();
  localStorage.setItem('hep.project.v1', JSON.stringify(newProject('Older tab'))); st.shelf.before();
  assert.deepEqual(saved().sort(), ['Old', 'Older tab']); assert.equal(st.shelf.read(st.shelf.last()).name, 'Old');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { Store, encodeShare, decodeShare } from '../app/js/ui/store.js';
import { newProject, normalise } from '../app/js/core/model.js';

const KEY = 'hep.project.v1';
const saved = () => JSON.parse(localStorage.getItem(KEY) ?? 'null')?.name ?? null;
test.beforeEach(() => {
  const data = new Map();
  globalThis.localStorage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
});

test('a plan survives the share link', async () => {
  const p = normalise(newProject('Hus <Åsa>'));
  assert.deepEqual(await decodeShare(await encodeShare(p)), JSON.parse(JSON.stringify(p)));
});

test('a link that unpacks to an enormous document is refused', async () => {
  const bomb = zlib.deflateRawSync(Buffer.alloc(30e6, 32)).toString('base64url');
  await assert.rejects(decodeShare(bomb), /too large/);
});

test('a plan from a link does not replace the saved plan until it is changed', () => {
  const st = new Store();
  st.load(newProject('Mine')); // its save still waits when the link is opened
  st.load(newProject('From a link'), { shared: true });
  st.flush();
  assert.equal(saved(), 'Mine');
  st.commit((p) => { p.settings.ev = true; });
  st.flush();
  assert.equal(saved(), 'From a link');
});

test('undo brings back the plan that was open before another one was loaded', () => {
  const st = new Store();
  st.load(newProject('Mine'));
  st.load(newProject('Other'));
  st.undo();
  st.flush();
  assert.equal(st.project.name, 'Mine');
  assert.equal(saved(), 'Mine');
});

test('a file that is not a plan leaves the open plan alone', () => {
  const st = new Store();
  st.load(newProject('Mine'));
  assert.throws(() => st.load({ buildings: 3 }));
  assert.equal(st.project.name, 'Mine');
});

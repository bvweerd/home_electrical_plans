// A plan and its file in Nextcloud (ui/cloudsync.js), with a server in memory: what is written, and what never is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CloudSync } from '../app/js/ui/common/cloudsync.js';
import { fileName, nameOf } from '../app/js/ui/common/cloud.js';

/** The files of a server, with the answers of ui/cloud.js. */
class Server {
  constructor() { this.ext = '.p.json'; this.files = new Map(); this.n = 0; this.reads = 0; }
  put(id, path, project) { this.files.set(id, { id, path, rev: `r${++this.n}`, text: JSON.stringify(project), writable: true }); return this.files.get(id); }
  at(path) { return [...this.files.values()].find((f) => f.path === path); }
  async meta(path) { const f = this.at(path); return f ? { ...f } : null; }
  async create(name, project, mine) { let path = `/f/${name}`; for (let i = 2; this.at(path); i++) { if (await mine?.(path)) return this.meta(path); path = `/f/${name.replace(this.ext, ` (${i})${this.ext}`)}`; } return { ...this.put(`n${++this.n}`, path, project) }; }
  async find({ id }) { return this.files.has(id) ? { ...this.files.get(id) } : null; }
  async read(path) { this.reads++; const f = this.at(path); return { rev: f.rev, project: JSON.parse(f.text) }; }
  async write(path, project, rev) { const f = this.at(path); return f?.rev === rev ? this.put(f.id, path, project).rev : null; }
  async rename(path, name) { this.at(path).path = `/f/${name}`; return `/f/${name}`; }
  get(path) { return JSON.parse(this.at(path)?.text ?? 'null'); }
}
/** A tab of a browser; `kept` is what the tabs of one browser share. */
function open(server, kept = { plans: {}, links: {} }) {
  const tab = { id: null, project: null };
  const plans = {
    id: () => tab.id, project: () => tab.project, list: () => Object.keys(kept.plans).map((id) => ({ id })), read: (id) => structuredClone(kept.plans[id]),
    keep: () => { kept.plans[tab.id] = structuredClone(tab.project); }, clean: (p) => ({ name: p.name, v: p.v ?? 0, picture: p.picture ?? null }),
    open: (id) => { tab.id = id; tab.project = structuredClone(kept.plans[id]); }, take: (p) => { tab.project = p; }, add: (p) => { tab.id = `p${Object.keys(kept.plans).length}`; tab.project = p; plans.keep(); },
    link: (id) => kept.links[id] ?? null, setLink: (id, l) => { kept.links[id] = l; },
    bare: (p) => p.picture === 'lost', heal: (p, file) => { p.picture = file.picture; },
  };
  const sync = new CloudSync(server, plans);
  const change = (v) => { tab.project.v = v; plans.keep(); sync.remember(); };
  return { tab, plans, kept, sync, change, save: () => sync.save(tab.id) };
}
const start = async (v = 1) => { const server = new Server(), a = open(server); a.plans.add({ name: 'House', v }); assert.equal(await a.save(), 'saved'); return { server, a }; };
const opened = async (server, path = '/f/House.p.json') => { const b = open(server), f = server.at(path), x = await server.read(path); b.sync.put({ ...f }, x.project, x.rev); return b; };

test('a new plan becomes a file, a change goes into it, and nothing is written without a change', async () => {
  const { server, a } = await start(), rev = server.at('/f/House.p.json').rev;
  a.tab.project = { v: 1, name: 'House' }; // another order of the fields is no change
  assert.equal(await a.save(), 'saved'); assert.equal(server.at('/f/House.p.json').rev, rev);
  a.change(2); await a.save(); assert.equal(server.get('/f/House.p.json').v, 2);
});
test('the file follows the name of the plan, until it is renamed in Files', async () => {
  const { server, a } = await start(); a.tab.project.name = 'Cabin'; await a.save(); assert.ok(server.at('/f/Cabin.p.json')); assert.ok(!server.at('/f/House.p.json'));
  [...server.files.values()][0].path = '/f/Mine.p.json'; a.change(5); await a.save(); a.tab.project.name = 'Villa'; assert.equal(await a.save(), 'saved');
  assert.deepEqual([...server.files.values()].map((f) => f.path), ['/f/Mine.p.json']); assert.equal(server.get('/f/Mine.p.json').name, 'Villa');
});
test('two devices: the second to save gets a conflict and the file stays', async () => {
  const { server, a } = await start(), b = await opened(server);
  b.change(3); assert.equal(await b.save(), 'saved'); a.change(4); assert.equal(await a.save(), 'conflict');
  assert.equal(server.get('/f/House.p.json').v, 3); assert.equal(await a.save(), 'conflict'); assert.equal(server.get('/f/House.p.json').v, 3);
});
test('opening the file of a changed plan keeps mine beside it', async () => {
  const { server, a } = await start(), b = await opened(server); b.change(3); await b.save(); a.change(4);
  const f = server.at('/f/House.p.json'), x = await server.read(f.path); a.sync.put({ ...f }, x.project, x.rev);
  assert.equal(a.tab.project.v, 3); assert.deepEqual(Object.values(a.kept.plans).map((p) => p.v).sort(), [3, 4]);
  for (const { id } of a.plans.list()) await a.sync.save(id);
  assert.equal(server.get('/f/House.p.json').v, 3); assert.equal(server.get('/f/House (2).p.json').v, 4);
});
test('a save of which the answer got lost is not the work of somebody else', async () => {
  const { server, a } = await start(); a.change(2); const w = server.write.bind(server);
  server.write = async (...x) => { await w(...x); throw new Error('network'); }; await assert.rejects(a.save()); server.write = w;
  a.change(3); assert.equal(await a.save(), 'saved'); assert.equal(server.get('/f/House.p.json').v, 3);
});
test('two tabs of one browser: an older tab does not write over the newer version', async () => {
  const { server, a } = await start(), b = open(server, a.kept); b.plans.open(a.tab.id); b.sync.remember(); assert.equal(await b.save(), 'saved');
  a.change(2); await a.save(); b.change(9); assert.equal(await b.save(), 'conflict'); assert.equal(server.get('/f/House.p.json').v, 2);
});
test('a file that is gone is not made again by itself; one that may only be read is left alone', async () => {
  const { server, a } = await start(); server.files.clear(); a.change(2); assert.equal(await a.save(), 'gone'); a.change(3); assert.equal(await a.save(), 'gone'); assert.equal(server.files.size, 0);
  const s = await start(); s.server.at('/f/House.p.json').writable = false; const b = await opened(s.server); b.change(7); assert.equal(await b.save(), 'readonly'); assert.equal(s.server.get('/f/House.p.json').v, 1);
});
test('a picture for which the browser has no room comes back from the file, and is never lost there', async () => {
  const server = new Server(), a = open(server); a.plans.add({ name: 'House', v: 1, picture: 'large' }); await a.save();
  const b = open(server, a.kept); a.kept.plans.p0.picture = 'lost'; b.plans.open('p0'); b.change(2); assert.equal(await b.save(), 'saved');
  assert.deepEqual(server.get('/f/House.p.json'), { name: 'House', v: 2, picture: 'large' }); assert.equal(b.tab.project.picture, 'large');
  a.kept.plans.p0 = { name: 'House', v: 2, picture: 'lost' }; const c = open(server, a.kept); c.plans.add({ name: 'Other', v: 1 }); // now not the open one
  await c.sync.save('p0'); const n = server.reads; await c.sync.save('p0'); assert.equal(server.reads, n); assert.equal(server.get('/f/House.p.json').picture, 'large');
});
test('file names without characters that Nextcloud or Windows refuse', () => {
  assert.equal(fileName('  Hus: 1/2 "Å"? ', '.p.json'), 'Hus- 1-2 -Å-.p.json'); assert.equal(fileName('...', '.p.json'), 'Plan.p.json'); assert.equal(nameOf('/a/My%20plan.p.json'), 'My plan.p.json');
});
test('a browser without room: pictures of plans that have a file go first, no plan is lost', async () => {
  const data = {}, room = 7000; // characters: two plans with a picture do not fit, one with and two without do
  Object.defineProperties(data, { getItem: { value: (k) => data[k] ?? null }, removeItem: { value: (k) => { delete data[k]; } }, setItem: { value: (k, v) => { const rest = Object.entries(data).filter(([x]) => x !== k).reduce((n, [, x]) => n + x.length, 0); if (rest + v.length > room) throw new Error('quota'); data[k] = v; } } });
  globalThis.localStorage = data;
  const { Shelf, bare, heal } = await import('../app/js/ui/shelf.js'), { newProject } = await import('../app/js/core/model.js');
  const plan = (name) => { const p = newProject(name); p.buildings[0].floors[0].background = { src: `data:image/png;base64,${'A'.repeat(3000)}`, x: 0, y: 0, scale: 100, w: 10, h: 10 }; return p; };
  const shelf = new Shelf(), one = plan('One'), two = plan('Two');
  assert.ok(shelf.save(one)); const first = shelf.id; shelf.setLink(first, { id: '1' });
  shelf.use(shelf.newId()); assert.ok(shelf.save(two)); const second = shelf.id;
  assert.ok(bare(shelf.read(first))); assert.deepEqual(shelf.read(second), two);
  shelf.use(shelf.newId()); assert.ok(shelf.save(plan('Three'))); assert.ok(bare(shelf.read(shelf.id))); assert.deepEqual(shelf.read(second), two); // Two has no file yet: whole
  const back = shelf.read(first); heal(back, one); assert.deepEqual(back, one); assert.equal(shelf.ids().length, 3);
});
test('a new file of which the answer got lost is not made twice; an equal plan of this browser gets its own', async () => {
  const server = new Server(), a = open(server), make = server.create.bind(server); a.plans.add({ name: 'House', v: 1 });
  server.create = async (...x) => { await make(...x); throw new Error('network'); }; await assert.rejects(a.save()); server.create = make;
  assert.equal(await a.save(), 'saved'); assert.equal(server.files.size, 1);
  a.plans.add({ name: 'House', v: 1 }); assert.equal(await a.save(), 'saved'); assert.equal(server.files.size, 2);
});
test('a name that may not be given leaves the plan saved and writable', async () => {
  const { server, a } = await start(); server.rename = async () => { throw Object.assign(new Error('403'), { status: 403 }); };
  a.tab.project.name = 'Cabin'; assert.equal(await a.save(), 'saved'); a.change(6); assert.equal(await a.save(), 'saved'); assert.equal(server.get('/f/House.p.json').v, 6);
});
test('no room in the browser for the link: still one file', async () => {
  const server = new Server(), a = open(server); a.plans.setLink = () => { throw new Error('full'); }; a.plans.add({ name: 'House', v: 1 }); const id = a.tab.id;
  await a.save(); a.plans.add({ name: 'Other', v: 1 }); await a.sync.save(id); await a.sync.save(id); assert.equal(server.files.size, 1);
});
test('a damaged file is a conflict, never written over', async () => {
  const { server, a } = await start(); server.put([...server.files.keys()][0], '/f/House.p.json', null); a.change(2); assert.equal(await a.save(), 'conflict'); assert.equal(server.get('/f/House.p.json'), null);
});
test('in the phone app a plan that was opened before uses the key of now', async () => {
  const { withKey } = await import('../app/js/ui/common/direct.js'), asked = [];
  const C = withKey(class { async call(method, path) { asked.push(path); return { status: 200, ok: true, json: async () => ({ id: '7', name: 'A.p.json' }) }; } }, { direct: '/apps/x/direct/new' });
  await new C().meta('/apps/x/direct/old/files/7/A.p.json'); assert.deepEqual(asked, ['/apps/x/direct/new/files/7/A.p.json?about=1']);
});
test('who stays with the open plan keeps its file, and the other file stays as it is', async () => {
  const { server, a } = await start(); server.put('other', '/f/Barn.p.json', { name: 'Barn', v: 7 });
  a.change(2); a.plans.add = () => {}; // “leave and lose the changes?”: no
  const f = server.at('/f/Barn.p.json'), x = await server.read(f.path); assert.throws(() => a.sync.put({ ...f }, x.project, x.rev), (e) => e.stayed);
  assert.equal(await a.save(), 'saved'); assert.equal(server.get('/f/Barn.p.json').v, 7); assert.equal(server.get('/f/House.p.json').v, 2);
  const g = server.at('/f/House.p.json'); a.change(3); server.put(g.id, g.path, { name: 'House', v: 8 }); const h = server.at(g.path);
  assert.throws(() => a.sync.put({ ...h }, { name: 'House', v: 8 }, h.rev), (e) => e.stayed); assert.equal(await a.save(), 'conflict'); assert.equal(server.get(g.path).v, 8);
});
test('a file that the server refuses is not tried again until it changes or the user asks', async () => {
  const { server, a } = await start(), id = a.tab.id, w = server.write; a.change(2);
  server.write = async () => { throw Object.assign(new Error('403'), { status: 403 }); }; assert.equal(await a.save(), 'readonly');
  const m = { ...server.at('/f/House.p.json') }; a.sync.allowed(id, m); assert.equal(await a.save(), 'readonly'); assert.equal(a.sync.may(a.sync.link(id), m), false);
  server.write = w; a.sync.allowed(id, m, true); assert.equal(await a.save(), 'saved'); assert.equal(server.get('/f/House.p.json').v, 2);
});
test('a damaged file with a plan that lost its picture is a conflict, not an error', async () => {
  const server = new Server(), a = open(server); a.plans.add({ name: 'House', v: 1, picture: 'large' }); await a.save();
  const b = open(server, a.kept); a.kept.plans.p0.picture = 'lost'; b.plans.open('p0'); b.change(2); server.at('/f/House.p.json').text = 'null';
  assert.equal(await b.save(), 'conflict'); assert.equal(server.at('/f/House.p.json').text, 'null');
});

// npm run check: generated houses × random settings through the whole pipeline. Fails on exceptions, on
// rule errors for the default settings, on shopping-list items missing from the catalogue, and on rooms
// that end up without the basic points.
import { loadData } from './lib.mjs';
import { generateHouse } from '../app/js/import/generate.js';
import { suggestProject } from '../app/js/suggest/index.js';
import { analyse } from '../app/js/analysis/index.js';
import { CONSTRUCTION, WIRING } from '../app/js/core/model.js';
import { rng } from '../app/js/core/geom.js';
import { buildExample } from './import-example.mjs';

const N = Number(process.argv[2] ?? 300);
const data = loadData();
const pick = (r, a) => a[Math.floor(r() * a.length)];
let fails = 0;
const errorCodes = {}, warnCodes = {};
const fail = (seed, msg) => { fails++; if (fails <= 30) console.log(`✗ seed ${seed}: ${msg}`); };

function inspect(seed, project, res, isDefault) {
  for (const m of res.checks) {
    if (m.level === 'error') { errorCodes[m.code] = (errorCodes[m.code] || 0) + 1; if (isDefault) fail(seed, `error ${m.code}: ${m.text} ${JSON.stringify(m.params)}`); }
    if (m.level === 'warn') warnCodes[m.code] = (warnCodes[m.code] || 0) + 1;
  }
  if (res.bom.unknown.length) fail(seed, `items not in the catalogue: ${res.bom.unknown.join(', ')}`);
  if (!res.plan.boards.length) fail(seed, 'no consumer unit');
  for (const b of project.buildings) for (const f of b.floors) for (const r of f.rooms) {
    const pts = f.points.filter((p) => p.roomId === r.id);
    const has = (t) => pts.some((p) => t.includes(p.type));
    if (!has(['ceiling', 'wall_light', 'under_cabinet']) && r.type !== 'outdoor') fail(seed, `${b.name}/${f.name}: ${r.type} without light`);
    if (['living', 'bedroom', 'kitchen', 'office', 'dining'].includes(r.type) && !has(['outlet', 'window_outlet', 'worktop_outlet'])) fail(seed, `${r.type} without outlets`);
    if (r.type === 'kitchen' && !pts.some((p) => p.type === 'worktop_outlet')) fail(seed, `kitchen without worktop outlets`);
  }
  for (const b of res.plan.boards) for (const c of b.circuits) if (!c.points.length && c.kind !== 'feed' && c.kind !== 'dedicated') fail(seed, `empty circuit ${c.key}`);
  const placed = new Set(res.plan.boards.flatMap((b) => b.circuits.flatMap((c) => c.points)));
  for (const b of project.buildings) for (const f of b.floors) for (const p of f.points) {
    if (['switch', 'switch2', 'dimmer', 'data', 'ap', 'tv', 'meter'].includes(p.type) || (p.type === 'smoke' && !p.wired)) continue;
    if (!placed.has(p.id)) fail(seed, `point ${p.type} in ${b.name} not on a circuit`);
  }
}

const t0 = Date.now();
for (let seed = 1; seed <= N; seed++) {
  const r = rng(seed * 7919);
  const isDefault = seed % 4 === 1;
  const opts = { seed, floors: r() < 0.3 ? 2 : 1, bedrooms: 1 + Math.floor(r() * 4), shape: r() < 0.35 ? 'L' : 'rect', garage: r() < 0.3 };
  try {
    const p = generateHouse(opts);
    if (!isDefault) {
      const s = p.settings;
      s.construction = pick(r, Object.keys(CONSTRUCTION));
      s.wiring = pick(r, Object.keys(WIRING));
      s.windowControl = pick(r, ['switch', 'timer', 'smart', 'none']);
      s.rcdStrategy = pick(r, ['grouped', 'rcbo']);
      s.smokeWired = r() < 0.3; s.data = r() < 0.8; s.accessPoints = r() < 0.7; s.ev = r() < 0.4;
      s.mainFuse = pick(r, [16, 20, 25, 35]); s.phases = r() < 0.1 ? 1 : 3;
      s.outletBelowSwitch = pick(r, ['none', 'kitchen_hall', 'all']);
      s.ventilation = pick(r, ['room', 'central']);
      s.heatPump = pick(r, ['air_air', 'air_water', 'none']);
      s.earthing = pick(r, ['TN-C-S', 'TN-C-S', 'TN-S', 'TT']);
      if (r() < 0.3) { s.pvKw = pick(r, [3, 6, 10]); if (r() < 0.5) { s.batteryKwh = 10; s.batteryKw = 5; } }
      for (const b of p.buildings) if (b.kind !== 'main') b.feed = { phases: pick(r, ['auto', 1, 3]), rcd: pick(r, ['none', 'rcd300s', 'rcd30']) };
    }
    suggestProject(p, data);
    const res = analyse(p, data);
    inspect(seed, p, res, isDefault);
    // a second run must be stable (same number of points) and keep pinned edits
    const f = p.buildings[0].floors[0];
    const keep = f.points.find((x) => x.type === 'outlet');
    if (keep) { keep.pinned = true; keep.x += 0.1; }
    const n0 = f.points.length;
    suggestProject(p, data);
    if (keep && !f.points.includes(keep)) fail(seed, 'pinned point removed by a new run');
    if (Math.abs(f.points.length - n0) > 2) fail(seed, `unstable re-run: ${n0} → ${f.points.length} points`);
  } catch (e) {
    fail(seed, `${e.stack.split('\n').slice(0, 3).join(' | ')} (${JSON.stringify(opts)})`);
  }
}
// the example plan
try {
  const { project } = buildExample(data);
  const res = analyse(project, data);
  inspect('example', project, res, true);
} catch (e) { fail('example', e.stack); }

console.log(`${N} houses in ${((Date.now() - t0) / 1000).toFixed(1)} s · errors (non-default settings) ${JSON.stringify(errorCodes)} · warnings ${JSON.stringify(warnCodes)}`);
if (fails) { console.log(`${fails} failures`); process.exit(1); }
console.log('✓ check passed');

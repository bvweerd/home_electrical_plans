// npm run snapshot: the outputs of the example and a set of generated houses, compared with the stored
// snapshots in tools/snapshots/. A deliberate change: `node tools/snapshot.mjs --update` and commit it alone.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, loadData } from './lib.mjs';
import { buildExample } from './import-example.mjs';
import { generateHouse } from '../app/js/import/generate.js';
import { suggestProject } from '../app/js/suggest/index.js';
import { analyse } from '../app/js/analysis/index.js';
import { scheduleRows } from '../app/js/output/schedule.js';

const data = loadData();
const dir = path.join(ROOT, 'tools/snapshots');
const update = process.argv.includes('--update');
fs.mkdirSync(dir, { recursive: true });

const r1 = (v) => Math.round(v * 10) / 10;
function summary(p) {
  const a = analyse(p, data);
  const rooms = [];
  for (const b of p.buildings) for (const f of b.floors) for (const r of f.rooms) {
    const c = {};
    for (const q of f.points.filter((x) => x.roomId === r.id)) c[q.type] = (c[q.type] || 0) + 1;
    rooms.push(`${b.name}/${f.name}/${r.name ?? r.type}: ${Object.entries(c).sort().map(([k, v]) => `${k}×${v}`).join(' ')}`);
  }
  return {
    rooms,
    panels: p.buildings.flatMap((b) => b.floors.flatMap((f) => f.panels.map((x) => `${b.name}/${x.kind}@${f.rooms.find((r) => r.id === x.roomId)?.type}`))),
    schedule: scheduleRows(p, a).map((r) => `${r.board} ${r.no} ${r.prot} ${r.poles} ${r.rcd} ${r.phase} ${r.cable} ${r.length ?? ''}m ${r.points}p ${r.label} | ${r.rooms}`),
    boards: a.plan.boards.map((b) => `${b.panel.kind} ${b.size} modules, ${b.rcds.length} RCD`),
    load: a.load ? `${a.load.worst} A worst, ${a.load.imbalancePct} % imbalance` : null,
    checks: a.checks.map((m) => `${m.level} ${m.code}`).sort(),
    bom: a.bom.lines.map((l) => `${l.id} ${l.qty}`),
    totals: Object.fromEntries(Object.entries(a.bom.totals).map(([k, v]) => [k, `${v.sum} kr + ${v.missing} unpriced`])),
    cables: Object.fromEntries(Object.entries(a.runs.totals).map(([k, v]) => [k, r1(v)])),
  };
}

const cases = { example: () => buildExample(data).project };
const variants = [
  { seed: 11, bedrooms: 3 }, { seed: 12, bedrooms: 2, shape: 'L' }, { seed: 13, floors: 2, bedrooms: 4 },
  { seed: 14, bedrooms: 1, garage: true, settings: { ev: true } }, { seed: 15, bedrooms: 3, settings: { construction: 'masonry', wiring: 'junction' } },
  { seed: 16, bedrooms: 2, settings: { construction: 'surface', rcdStrategy: 'rcbo', windowControl: 'timer' } },
];
for (const v of variants) cases[`house-${v.seed}`] = () => {
  const p = generateHouse(v);
  Object.assign(p.settings, v.settings ?? {});
  return suggestProject(p, data);
};

let changed = 0;
for (const [name, make] of Object.entries(cases)) {
  const s = JSON.stringify(summary(make()), null, 1);
  const f = path.join(dir, `${name}.json`);
  if (update || !fs.existsSync(f)) { fs.writeFileSync(f, s + '\n'); console.log(`wrote ${name}`); continue; }
  const old = fs.readFileSync(f, 'utf8').trimEnd();
  if (old !== s) {
    changed++;
    const a = old.split('\n'), b = s.split('\n');
    const diff = b.filter((l) => !a.includes(l)).slice(0, 8).map((l) => `  + ${l.trim()}`).concat(a.filter((l) => !b.includes(l)).slice(0, 8).map((l) => `  - ${l.trim()}`));
    console.log(`✗ ${name} changed:\n${diff.join('\n')}`);
  }
}
if (changed) { console.log(`${changed} snapshots changed (intended? node tools/snapshot.mjs --update)`); process.exit(1); }
console.log('✓ snapshots unchanged');

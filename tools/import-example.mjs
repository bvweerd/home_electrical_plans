// Build app/examples/example.json from app/examples/example-floorplan.png: wall/room detection plus the plan's
// text labels (as OCR would read them), then the suggestions. Also a regression test for the detection.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, readPng, loadData } from './lib.mjs';
import { floorFromImage } from '../app/js/import/plan.js';
import { newProject, normalise } from '../app/js/core/model.js';
import { pointInPoly } from '../app/js/core/geom.js';
import { suggestProject } from '../app/js/suggest/index.js';

// label positions in image pixels (what OCR returns on this plan)
const LABELS = [
  ['Rum', 170, 653], ['WC', 280, 483], ['Dusch/Tvätt', 442, 480], ['Hall', 417, 654], ['Kök', 704, 654],
  ['Matsal', 1034, 591], ['Entré', 767, 839], ['K', 577, 441], ['DM', 674, 441], ['TM', 520, 522],
  ['VVB', 346, 514], ['Köksö', 681, 591], ['Vedspis', 805, 585],
];

export function buildExample(data, { suggest = true } = {}) {
  const img = readPng('app/examples/example-floorplan.png');
  const p = normalise(newProject('Example: one-storey house'));
  p.settings.houseType = 'fritidshus';
  const { floor, det } = floorFromImage(img, { labels: LABELS.map(([text, x, y]) => ({ text, x, y })), rules: data, src: 'examples/example-floorplan.png' });
  // stable ids for the example (snapshots)
  floor.rooms.forEach((r, i) => { r.id = `r${i + 1}`; });
  floor.fixtures.forEach((x, i) => { x.id = `x${i + 1}`; x.roomId = floor.rooms.find((r) => pointInPoly(x, r.poly))?.id; });
  floor.id = p.buildings[0].floors[0].id;
  p.buildings[0].floors[0] = floor;
  if (suggest) suggestProject(p, data);
  return { project: p, det };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const data = loadData();
  const { project, det } = buildExample(data);
  const f = project.buildings[0].floors[0];
  const w = det.openings.filter((o) => o.kind === 'window').length;
  const d = det.openings.filter((o) => o.kind === 'door').length;
  console.log(`scale ${det.scale.toFixed(1)} px/m · walls ${det.walls.length} · windows ${w} · doors ${d} · rooms ${f.rooms.length}`);
  for (const r of f.rooms) {
    const pts = f.points.filter((p) => p.roomId === r.id);
    const c = {};
    for (const p of pts) c[p.type] = (c[p.type] || 0) + 1;
    console.log(`  ${(r.name ?? '?').padEnd(12)} ${String(r.type).padEnd(17)} ${JSON.stringify(c)}`);
  }
  console.log('fixtures', f.fixtures.map((x) => x.type).join(', '));
  console.log('panels', f.panels.map((x) => `${x.kind}@${f.rooms.find((r) => r.id === x.roomId)?.name}`).join(', '));
  if (process.argv.includes('--write')) {
    fs.mkdirSync(path.join(ROOT, 'app/examples'), { recursive: true });
    const { project: bare } = buildExample(data, { suggest: false });
    fs.writeFileSync(path.join(ROOT, 'app/examples/example.json'), JSON.stringify(bare, null, 1));
    console.log('wrote app/examples/example.json (without suggestions)');
  }
}

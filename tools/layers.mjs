// npm run layers: the import graph of app/js follows the layers and has no cycles.
//   core → import, suggest → analysis → output → ui   (a module imports only from its own or a lower layer)
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './lib.mjs';

const RANK = { core: 0, import: 1, suggest: 1, analysis: 2, output: 3, ui: 4 };
const SIBLINGS_FORBIDDEN = [['import', 'suggest'], ['suggest', 'import']];
const base = path.join(ROOT, 'app/js');
const files = [];
(function walk(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (f.endsWith('.js')) files.push(p); } })(base);
const layerOf = (p) => path.relative(base, p).split(path.sep)[0];
const graph = new Map();
let bad = 0;
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  const deps = [...src.matchAll(/(?:import|export)\s[^'"]*?from\s+['"](\.[^'"]+)['"]|import\(\s*['"](\.[^'"]+)['"]\s*\)/g)].map((m) => path.resolve(path.dirname(f), m[1] ?? m[2]));
  graph.set(f, deps);
  const L = layerOf(f);
  if (!(L in RANK)) { console.log(`✗ ${path.relative(ROOT, f)}: not in a layer (${Object.keys(RANK).join(', ')})`); bad++; continue; }
  for (const d of deps) {
    if (!d.startsWith(base)) continue; // vendor
    const M = layerOf(d);
    if (RANK[M] > RANK[L] || SIBLINGS_FORBIDDEN.some(([a, b]) => a === L && b === M)) {
      console.log(`✗ ${path.relative(ROOT, f)} (${L}) imports ${path.relative(ROOT, d)} (${M})`); bad++;
    }
    if (!fs.existsSync(d)) { console.log(`✗ ${path.relative(ROOT, f)}: missing ${path.relative(ROOT, d)}`); bad++; }
  }
}
// cycles
const state = new Map();
const stack = [];
function dfs(f) {
  state.set(f, 1); stack.push(f);
  for (const d of graph.get(f) ?? []) {
    if (!graph.has(d)) continue;
    if (state.get(d) === 1) { console.log(`✗ cycle: ${stack.slice(stack.indexOf(d)).concat(d).map((x) => path.relative(base, x)).join(' → ')}`); bad++; }
    else if (!state.get(d)) dfs(d);
  }
  stack.pop(); state.set(f, 2);
}
for (const f of graph.keys()) if (!state.get(f)) dfs(f);
console.log(bad ? `${bad} problems` : `✓ ${files.length} modules follow the layers, no cycles`);
process.exit(bad ? 1 : 0);

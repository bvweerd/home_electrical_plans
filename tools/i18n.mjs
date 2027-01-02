// npm run i18n: collect the UI texts (t('…') in app/js, data-t in app/index.html, labels of the types,
// messages of the checks) and report what app/i18n/sv.json and nl.json lack, or hold without a source using it.
//   node tools/i18n.mjs --list     print all keys as JSON (to start a translation)
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './lib.mjs';
import { POINT_TYPES, ROOM_TYPES, FIXTURE_TYPES, APPLIANCES } from '../app/js/core/types.js';
import { CONSTRUCTION, WIRING } from '../app/js/core/model.js';
import { LEGEND } from '../app/js/output/symbols.js';
import { readYaml } from './lib.mjs';
import { PROGRESS } from '../app/js/output/drawing.js';
import { STATUS, VISUAL, DETAILS, TESTS, MARK } from '../app/js/output/documents.js';

const keys = new Set();
const add = (s) => { if (s && /\p{L}/u.test(s) && !/^(English|Nederlands|Svenska)$/.test(s)) keys.add(s); }; // (a language has its own name)
const files = [];
(function walk(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (f.endsWith('.js')) files.push(p); } })(path.join(ROOT, 'app/js'));
const lit = /\bt\(\s*(['"`])((?:\\.|(?!\1).)*?)\1\s*[,)]/g;
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  for (const m of src.matchAll(lit)) if (!m[2].includes('${')) add(m[2].replace(/\\'/g, "'"));
  // messages of the checks: msg(level, code, 'text', …)
  for (const m of src.matchAll(/export const NOT_CHECKED = '((?:\\'|[^'])+)'/g)) add(m[1]);
  for (const m of src.matchAll(/msg\('\w+', '\w+', '((?:\\'|[^'])+)'/g)) add(m[1].replace(/\\'/g, "'"));
  // labels translated later: field('Label', …), and { key: 'Text' } maps on lines with opts(/sel(/t({ or in
  // the hints, short-name and group maps
  for (const m of src.matchAll(/field\('((?:\\'|[^'])+)'/g)) add(m[1].replace(/\\'/g, "'"));
  for (const line of src.split('\n')) {
    if (!/opts\(|sel\(|t\(\{|^\s+\w+: '[^']+',?$|\['\w+', '[^']+'\]/.test(line)) continue;
    const ok = (v) => /^[A-Z]/.test(v) && /[a-z]{2}/.test(v) && !/[<§]/.test(v) && !/^(SS|Boverket|Voltimum)\b/.test(v);
    for (const n of line.matchAll(/:\s*'((?:\\'|[^'])+)'/g)) if (ok(n[1])) add(n[1].replace(/\\'/g, "'"));
    for (const n of line.matchAll(/\['\w+', '((?:\\'|[^'])+)'\]/g)) if (ok(n[1])) add(n[1]);
  }
}
for (const m of fs.readFileSync(path.join(ROOT, 'app/index.html'), 'utf8').matchAll(/data-t(?:-title)?[^>]*?>([^<]+)</g)) add(m[1].trim());
for (const m of fs.readFileSync(path.join(ROOT, 'app/index.html'), 'utf8').matchAll(/data-t-title title="([^"]+)"/g)) add(m[1]);
for (const m of fs.readFileSync(path.join(ROOT, 'app/index.html'), 'utf8').matchAll(/title="([^"]+)" data-t/g)) add(m[1]);
for (const m of fs.readFileSync(path.join(ROOT, 'app/index.html'), 'utf8').matchAll(/data-t-title aria-label="([^"]+)"/g)) add(m[1]);
for (const map of [POINT_TYPES, FIXTURE_TYPES, APPLIANCES, CONSTRUCTION]) for (const v of Object.values(map)) add(v.label);
for (const v of [...Object.values(ROOM_TYPES), ...Object.values(WIRING)]) add(v);
for (const [, l] of LEGEND) add(l);
for (const s of ['error', 'warn', 'info', 'Lighting and outlets', 'Wet rooms', 'Window outlets', 'Outdoor', 'Worktop 1', 'Worktop 2', 'Media cabinet', 'Consumer unit', 'Ground floor', 'Upper floor', 'House', 'Garage', 'Outbuilding', 'Window outlets', 'Worktop light', 'Island', 'In the wall at box height', 'Via the ceiling (installation layer or attic)', 'Up from the box into the ceiling', 'Junction box (kopplingsdosa)', 'To another floor', 'in the wall', 'via the ceiling', 'to another floor', 'None', 'To', 'Switched line', 'Switch wiring', 'Switch wiring: light → switch (3G1.5)', 'Two-way switch travellers (5G1.5)', 'Floor plan', 'Points', 'Routes', 'Site', 'Iz (A)', 'Mode', 'Added by you.', 'From the template.', 'Found in the imported plan.', 'Wall moved', 'Corner', 'left wall', 'right wall', 'upper wall', 'lower wall', 'sloping wall']) add(s);

for (const v of Object.values(PROGRESS)) add(v.label);
for (const v of [...Object.values(STATUS), ...VISUAL, ...Object.values(DETAILS), ...Object.values(TESTS), ...Object.values(MARK), 'none (RCDs in the sub-panel)']) add(v);
for (const v of Object.values(readYaml('rules/labour.yaml').tasks ?? {})) add(v.label);
// explanations of the suggestion rules
for (const e of Object.values(readYaml('rules/why.yaml'))) add(e.text);
// the help dialog: [key, text] rows
const dlg = fs.readFileSync(path.join(ROOT, 'app/js/ui/dialogs.js'), 'utf8');
for (const m of dlg.matchAll(/\['((?:\\'|[^'])+)', '((?:\\'|[^'])+)'\],/g)) { add(m[1]); add(m[2]); }
// the search (Ctrl+K): the parts and the names of what it lists
const found = fs.readFileSync(path.join(ROOT, 'app/js/ui/main.js'), 'utf8');
for (const m of found.matchAll(/\badd\('([^']+)', (?:'([^']+)')?/g)) { add(m[1]); add(m[2]); }
for (const m of found.matchAll(/\bact\('([^']+)'/g)) add(m[1]);
for (const m of found.matchAll(/^  \['([^']+)', \['\w+'/gm)) add(m[1]);
for (const m of found.matchAll(/\['\w+', '([A-Z][^']+)'(?:, '\w')?\]/g)) add(m[1]);
// texts that reach t() through a variable are not collected above, but they do stand in a source file
const sources = [...files, ...['app/index.html', 'rules/labour.yaml', 'rules/why.yaml'].map((f) => path.join(ROOT, f))].map((f) => fs.readFileSync(f, 'utf8')).join('\n').replace(/\\'/g, "'");
const all = [...keys].sort((a, b) => a.localeCompare(b));
if (process.argv.includes('--list')) { console.log(JSON.stringify(Object.fromEntries(all.map((k) => [k, ''])), null, 1)); process.exit(0); }
let bad = 0;
for (const lang of ['sv', 'nl']) {
  const f = path.join(ROOT, `app/i18n/${lang}.json`);
  const dict = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {};
  const miss = all.filter((k) => !dict[k]);
  const extra = Object.keys(dict).filter((k) => !k.startsWith('//') && !keys.has(k) && !sources.includes(k));
  // placeholders must survive the translation
  const ph = Object.entries(dict).filter(([k, v]) => !k.startsWith('//') && v && [...k.matchAll(/\{\w+\}/g)].some((m) => !v.includes(m[0])));
  console.log(`${lang}: ${all.length} texts · ${miss.length} missing · ${extra.length} unused · ${ph.length} with lost placeholders`);
  for (const m of miss.slice(0, process.argv.includes('--all') ? 1e9 : 15)) console.log(`  missing: ${m}`);
  for (const [k] of ph) console.log(`  placeholder: ${k}`);
  if (process.argv.includes('-v')) for (const e of extra) console.log(`  unused: ${e}`);
  bad += miss.length + ph.length;
}
// the names of the shopping list stand in the catalogue itself, in the three languages
for (const [id, x] of Object.entries(readYaml('catalog/materials_se.yaml').items)) for (const k of ['name', 'name_sv', 'name_nl']) if (!x[k]) { console.log(`  missing: ${k} of ${id} in catalog/materials_se.yaml`); bad++; }
process.exit(bad ? 1 : 0);

// npm run common: the files in FOLDERS and ALSO are the same in the three apps (moestuin_planner, home_electrical_plans,
// timber_frame_construction); of the PHP only the namespace differs. tools/common.json has their hashes; a test fails when a
// file changed without it. With the other repositories checked out beside this one:
//   npm run common                compare with them            npm run common -- --give   copy the files from here to them
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), LIST = 'tools/common.json', FOLDERS = ['app/js/ui/common', 'nextcloud/lib/Direct', 'nextcloud/js'], ALSO = ['tools/common.mjs', 'nextcloud/lib/Controller/DirectController.php'];
/** @type {Record<string, string>} the repositories, with the namespace of their PHP */
const APPS = { moestuin_planner: 'Moestuin', home_electrical_plans: 'HomeElectricalPlans', timber_frame_construction: 'TimberFrameConstruction' };
const as = (/** @type {string} */ text, /** @type {string} */ name) => text.replace(/\r\n/g, '\n').replace(/\bOCA\\(Moestuin|HomeElectricalPlans|TimberFrameConstruction)\b/g, () => `OCA\\${name}`);
const hash = (/** @type {string} */ f) => createHash('sha256').update(as(fs.readFileSync(f, 'utf8'), 'App')).digest('hex').slice(0, 16);
/** The files of a checkout with their hashes. @param {string} root @returns {Record<string, string>} */
const hashes = (root) => Object.fromEntries([...FOLDERS.filter((d) => fs.existsSync(path.join(root, d))).flatMap((d) => fs.readdirSync(path.join(root, d)).sort().map((f) => `${d}/${f}`)), ...ALSO.filter((f) => fs.existsSync(path.join(root, f)))].map((f) => [f, hash(path.join(root, f))]));

/** What is wrong with the common files of this checkout. @returns {string[]} */
export function commonProblems() {
  const now = hashes(ROOT), known = JSON.parse(fs.readFileSync(path.join(ROOT, LIST), 'utf8'));
  return [...new Set([...Object.keys(now), ...Object.keys(known)])].filter((f) => now[f] !== known[f]).map((f) => `${f} changed: it belongs to three apps, run npm run common -- --give`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const give = process.argv.includes('--give'), write = (root) => fs.writeFileSync(path.join(root, LIST), `${JSON.stringify(hashes(root), null, 2)}\n`);
  if (give) write(ROOT);
  let bad = commonProblems();
  for (const [app, name] of Object.entries(APPS)) {
    const other = path.join(ROOT, '..', app);
    if (path.resolve(other) === path.resolve(ROOT) || !fs.existsSync(path.join(other, 'app'))) continue;
    if (give) {
      for (const f of Object.keys(hashes(ROOT))) { fs.mkdirSync(path.dirname(path.join(other, f)), { recursive: true }); fs.writeFileSync(path.join(other, f), as(fs.readFileSync(path.join(ROOT, f), 'utf8'), name)); }
      write(other); console.log(`copied to ${app}`);
    } else if (fs.existsSync(path.join(other, LIST))) { const a = hashes(ROOT), b = hashes(other); bad = bad.concat(Object.keys({ ...a, ...b }).filter((f) => a[f] !== b[f]).map((f) => `${f} differs from ${app}`)); }
  }
  for (const b of bad) console.log(b);
  if (!bad.length) console.log(`common: ${Object.keys(hashes(ROOT)).length} files, the same`);
  process.exit(bad.length ? 1 : 0);
}

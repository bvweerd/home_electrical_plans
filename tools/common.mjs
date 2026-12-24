// npm run common: the files in app/js/ui/common/ are the same in the three apps (moestuin_planner, home_electrical_plans,
// timber_frame_construction). tools/common.json has their hashes; a test fails when a file changed without it. With the other
// repositories checked out beside this one:
//   npm run common                compare with them            npm run common -- --give   copy the files from here to them
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), DIR = 'app/js/ui/common', LIST = 'tools/common.json';
const APPS = ['moestuin_planner', 'home_electrical_plans', 'timber_frame_construction'];
const hash = (f) => createHash('sha256').update(fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n')).digest('hex').slice(0, 16);
/** The files of a checkout with their hashes. @param {string} root @returns {Record<string, string>} */
const hashes = (root) => Object.fromEntries(fs.readdirSync(path.join(root, DIR)).sort().map((f) => [f, hash(path.join(root, DIR, f))]));

/** What is wrong with the common files of this checkout. @returns {string[]} */
export function commonProblems() {
  const now = hashes(ROOT), known = JSON.parse(fs.readFileSync(path.join(ROOT, LIST), 'utf8'));
  return [...new Set([...Object.keys(now), ...Object.keys(known)])].filter((f) => now[f] !== known[f]).map((f) => `${DIR}/${f} changed: it belongs to three apps, run npm run common -- --give`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const give = process.argv.includes('--give'), write = (root) => fs.writeFileSync(path.join(root, LIST), `${JSON.stringify(hashes(root), null, 2)}\n`);
  if (give) write(ROOT);
  let bad = commonProblems();
  for (const app of APPS) {
    const other = path.join(ROOT, '..', app);
    if (path.resolve(other) === path.resolve(ROOT) || !fs.existsSync(path.join(other, 'app'))) continue;
    if (give) {
      fs.mkdirSync(path.join(other, DIR), { recursive: true });
      for (const f of Object.keys(hashes(ROOT))) fs.copyFileSync(path.join(ROOT, DIR, f), path.join(other, DIR, f));
      write(other); console.log(`copied to ${app}`);
    } else if (fs.existsSync(path.join(other, DIR))) { const a = hashes(ROOT), b = hashes(other); bad = bad.concat(Object.keys({ ...a, ...b }).filter((f) => a[f] !== b[f]).map((f) => `${f} differs from ${app}`)); }
  }
  for (const b of bad) console.log(b);
  if (!bad.length) console.log(`common: ${Object.keys(hashes(ROOT)).length} files, the same`);
  process.exit(bad.length ? 1 : 0);
}

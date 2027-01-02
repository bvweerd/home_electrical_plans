// npm run common: the files in FOLDERS and ALSO are the same in every app; only the names of the app in them differ (the PHP
// namespace, the addresses of the site and of the package). tools/common.json has their hashes; a test fails when a file changed
// without it. With the other repositories checked out beside this one:
//   npm run common                compare with them            npm run common -- --give   copy the files from here to them
// Buildplans has its modules in another folder and takes only what it uses (PART).
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), LIST = 'tools/common.json', JS = 'app/js/ui/common';
const FOLDERS = [JS, 'nextcloud/lib/Direct', 'nextcloud/js'];
const ALSO = ['.githooks/pre-commit', 'docs/shared.md', 'eslint.config.mjs', 'nextcloud/lib/Controller/DirectController.php', 'nextcloud/lib/Controller/PageController.php', 'nextcloud/lib/Service/Frame.php', 'site/nextcloud.sh',
  'tools/common.mjs', 'tools/fakexr.js', 'tools/nextcloud-server.sh', 'tools/nextcloud.mjs', 'tools/offline.mjs', 'tools/preload.mjs', 'tools/layers.mjs', 'tools/serve.mjs', 'tools/sw-off.js', 'tools/worker.js'];
/** @type {Record<string, { php: string, id: string, js?: string }>} the repositories: the namespace of their PHP, their name in Nextcloud, the folder of the modules */
const APPS = {
  moestuin_planner: { php: 'Moestuin', id: 'moestuin' }, home_electrical_plans: { php: 'HomeElectricalPlans', id: 'home_electrical_plans' },
  timber_frame_construction: { php: 'TimberFrameConstruction', id: 'timber_frame_construction' }, Buildplans: { php: 'Buildplans', id: 'buildplans', js: 'configurator/js/app/common' },
};
/** What an app does not take: Buildplans has layers, preload links, icons and menus of its own; home_electrical_plans draws its 3D without three.js, so no augmented
 *  reality; the garden has a stage of its own for it. */
const PART = { Buildplans: /\/(icons|onplan)\.js$|^tools\/(preload|layers|serve)\.mjs$/, home_electrical_plans: /\/(ar|align|arstage|fakexr)\.js$/, moestuin_planner: /\/arstage\.js$/ };
const any = (/** @type {(string)[]} */ names) => `(?:${names.join('|')})`, REPO = any(Object.keys(APPS)), ID = any(Object.values(APPS).map((a) => a.id)), PHP = any(Object.values(APPS).map((a) => a.php));
/** The text as it is in one app. @param {string} text @param {string} repo */
const as = (text, repo) => {
  const { php, id } = APPS[repo] ?? { php: 'App', id: 'app' };
  return text.replace(/\r\n/g, '\n').replace(new RegExp(`\\bOCA\\\\${PHP}\\b`, 'g'), () => `OCA\\${php}`).replace(new RegExp(`(bvweerd(?:\\.github\\.io)?/)${REPO}(?=/)`, 'g'), (_, a) => a + repo)
    .replace(new RegExp(`^APP=${ID}$`, 'm'), () => `APP=${id}`).replace(new RegExp(`/${ID}\\.tar\\.gz`, 'g'), () => `/${id}.tar.gz`);
};
const hash = (/** @type {string} */ f) => createHash('sha256').update(as(fs.readFileSync(f, 'utf8'), 'app')).digest('hex').slice(0, 16);
const nameOf = (/** @type {string} */ root) => Object.keys(APPS).find((a) => fs.existsSync(path.join(root, 'tools/app.mjs')) && fs.readFileSync(path.join(root, 'tools/app.mjs'), 'utf8').includes(`repo: '${a}'`)) ?? '';
/** Where a common file is in a checkout. @param {string} root @param {string} f */
const place = (root, f) => { const js = APPS[nameOf(root)]?.js; return path.join(root, js && f.startsWith(`${JS}/`) ? js + f.slice(JS.length) : f); };
/** The files of a checkout with their hashes. @param {string} root @returns {Record<string, string>} */
const hashes = (root) => Object.fromEntries([...FOLDERS.filter((d) => fs.existsSync(place(root, `${d}/`))).flatMap((d) => fs.readdirSync(place(root, `${d}/`)).sort().map((f) => `${d}/${f}`)), ...ALSO.filter((f) => !PART[nameOf(root)]?.test(f) && fs.existsSync(path.join(root, f)))].map((f) => [f, hash(place(root, f))]));

/** What is wrong with the common files of this checkout. @returns {string[]} */
export function commonProblems() {
  const now = hashes(ROOT), known = JSON.parse(fs.readFileSync(path.join(ROOT, LIST), 'utf8'));
  return [...new Set([...Object.keys(now), ...Object.keys(known)])].filter((f) => now[f] !== known[f]).map((f) => `${f} changed: it belongs to every app, run npm run common -- --give`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const give = process.argv.includes('--give'), write = (/** @type {string} */ root) => fs.writeFileSync(path.join(root, LIST), `${JSON.stringify(hashes(root), null, 2)}\n`);
  if (give) write(ROOT);
  let bad = commonProblems();
  for (const app of Object.keys(APPS)) {
    const other = path.join(ROOT, '..', app), wants = (/** @type {string} */ f) => !PART[app]?.test(f);
    if (path.resolve(other) === path.resolve(ROOT) || nameOf(other) !== app) continue;
    if (give) {
      for (const f of Object.keys(hashes(ROOT)).filter(wants)) { const to = place(other, f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, as(fs.readFileSync(place(ROOT, f), 'utf8'), app)); }
      write(other); console.log(`copied to ${app}`);
    } else if (fs.existsSync(path.join(other, LIST))) {
      const a = hashes(ROOT), b = hashes(other), mine = PART[nameOf(ROOT)];
      bad = bad.concat(Object.keys({ ...a, ...b }).filter((f) => wants(f) && !mine?.test(f) && a[f] !== b[f]).map((f) => `${f} differs from ${app}`));
    }
  }
  for (const b of bad) console.log(b);
  if (!bad.length) console.log(`common: ${Object.keys(hashes(ROOT)).length} files, the same`);
  process.exit(bad.length ? 1 : 0);
}

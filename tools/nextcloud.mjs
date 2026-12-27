// npm run nextcloud: make the Nextcloud app from nextcloud/, app/, rules/ and catalog/ in dist/home_electrical_plans, and pack it as
// dist/home_electrical_plans.tar.gz (docs/nextcloud.md).
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { newProject } from '../app/js/core/model.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), ID = 'home_electrical_plans';
const DIST = path.join(ROOT, 'dist'), OUT = path.join(DIST, ID);
const all = (dir) => fs.readdirSync(path.join(ROOT, dir), { recursive: true }).map((f) => path.join(dir, String(f))).filter((f) => fs.statSync(path.join(ROOT, f)).isFile()).sort();
const files = ['nextcloud', 'app', 'rules', 'catalog'].flatMap(all);
const version = files.reduce((h, f) => h.update(f).update(fs.readFileSync(path.join(ROOT, f))), createHash('sha256')).digest('hex').slice(0, 12);
const WEB = path.join(OUT, 'web', version), put = (to, data) => { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, data); };

fs.rmSync(OUT, { recursive: true, force: true });
const names = new Set();
for (const f of files) {
  const data = fs.readFileSync(path.join(ROOT, f)), ext = path.extname(f);
  if (f.startsWith('nextcloud')) put(path.join(OUT, path.relative('nextcloud', f)), data);
  else if (ext === '.json' || ext === '.yaml') { // these go through the controller, by their bare name (dataUrl in ui/host.js)
    const name = path.basename(f, ext);
    if (names.has(name) || !/^[a-z_]+$/.test(name)) throw new Error(`${f}: a data file needs a name of its own, of a-z and _`);
    names.add(name); put(path.join(WEB, 'data', name), data);
  } else put(path.join(WEB, f.replace(/\.mjs$/, '.js')), data); // not every web server knows .mjs as a script
}
// The controller fills in {base}, and sends the content security policy as a header: Nextcloud allows no <base> element.
const page = fs.readFileSync(path.join(ROOT, 'app/index.html'), 'utf8').replace(/^\s*<meta http-equiv="Content-Security-Policy".*\r?\n/m, '')
  .replace(/(href|src)="(?=(css|js|vendor)\/)/g, '$1="{base}').replace(/"\.\/(?=vendor\/)/g, '"{base}').replaceAll('.mjs"', '.js"')
  .replace('href="../index.html"', 'href="https://bvweerd.github.io/home_electrical_plans/" target="_blank" rel="noopener"');
const preloads = (page.match(/<link rel="modulepreload"/g) ?? []).length;
if ((page.match(/"\{base\}/g) ?? []).length !== 3 + preloads || /Content-Security-Policy|\.mjs"|"\.\.?\//.test(page)) throw new Error('app/index.html looks different: adapt tools/nextcloud.mjs');
put(path.join(WEB, 'app/index.html'), page);
put(path.join(WEB, 'app/examples/example-floorplan.png'), fs.readFileSync(path.join(ROOT, 'docs/img/example-floorplan.png')));
put(path.join(OUT, 'web/current'), `${version}\n`);
put(path.join(OUT, 'web/new.json'), JSON.stringify(newProject())); // for + in the Nextcloud app of a phone (nextcloud/lib/Direct/Creator.php)
execFileSync('tar', ['--owner=0', '--group=0', '-czf', `${ID}.tar.gz`, ID], { cwd: DIST });
console.log(`dist/${ID}.tar.gz · ${version} · ${Math.round(fs.statSync(path.join(DIST, `${ID}.tar.gz`)).size / 1024)} kB`);

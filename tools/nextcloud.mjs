// npm run nextcloud: make the Nextcloud app from nextcloud/ and the folders of the site in dist/<id>, and pack it as dist/<id>.tar.gz
// (docs/nextcloud.md). What is different per app is in tools/app.mjs. This file is the same in every app (npm run common).
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import app from './app.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), { id, page: change = (/** @type {string} */ html) => html, extra = {}, out = null, empty = null } = app.nextcloud;
const DIST = path.join(ROOT, 'dist'), OUT = path.join(DIST, id), PAGE = `${app.home}/index.html`;
// what git knows, and new files that are not ignored: nothing else of a folder gets into the package
const git = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z', 'nextcloud', ...app.folders], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1e8 });
const INSTALL = new RegExp(`^${app.home}/(sw\\.js|[^/]*\\.webmanifest)$`); // inside Nextcloud no offline copy and no app of its own
const files = [...new Set(git.split('\0'))].filter((f) => f && !INSTALL.test(f) && !out?.test(f) && fs.existsSync(path.join(ROOT, f))).sort();
// Browsers keep the files of apps for months: the name of the folder follows from what is in it.
const version = files.reduce((h, f) => h.update(f).update(fs.readFileSync(path.join(ROOT, f))), createHash('sha256')).digest('hex').slice(0, 12);
const WEB = path.join(OUT, 'web', version), put = (/** @type {string} */ to, /** @type {any} */ data) => { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, data); };

fs.rmSync(OUT, { recursive: true, force: true });
for (const f of files) {
  const data = fs.readFileSync(path.join(ROOT, f));
  if (f.startsWith('nextcloud/')) put(path.join(OUT, f.slice('nextcloud/'.length)), data);
  else put(path.join(WEB, f.replace(/\.mjs$/, '.js')), data); // not every web server knows .mjs as a script
}
for (const [to, from] of Object.entries(extra)) put(path.join(WEB, to), fs.readFileSync(path.join(ROOT, from)));
if (fs.existsSync(path.join(ROOT, 'LICENSE'))) put(path.join(OUT, 'LICENSE'), fs.readFileSync(path.join(ROOT, 'LICENSE')));
// The controller fills in {base}, and sends the content security policy as a header: Nextcloud allows no <base> element.
const page = change(fs.readFileSync(path.join(ROOT, PAGE), 'utf8').replaceAll('\r\n', '\n')).replace(/^\s*<(meta http-equiv="Content-Security-Policy"|link rel="(manifest|canonical)").*\n/gm, '')
  .replace(/(href|src)="(?![{#"]|[a-z]+:|\.\.?\/)/g, '$1="{base}').replace(/"\.\/(?=vendor\/)/g, '"{base}').replaceAll('.mjs"', '.js"');
const left = page.match(/Content-Security-Policy|\.mjs"|"\.\.?\/[^"]*"/);
if (left || !page.includes('{base}')) throw new Error(`${PAGE} looks different (${left?.[0]}): adapt tools/app.mjs`);
put(path.join(WEB, PAGE), page);
put(path.join(OUT, 'web/current'), `${version}\n`);
if (empty) put(path.join(OUT, 'web/new.json'), JSON.stringify(empty())); // for + in the Nextcloud app of a phone (nextcloud/lib/Direct/Creator.php)
execFileSync('tar', ['--owner=0', '--group=0', '-czf', `${id}.tar.gz`, id], { cwd: DIST });
console.log(`dist/${id}.tar.gz · ${version} · ${Math.round(fs.statSync(path.join(DIST, `${id}.tar.gz`)).size / 1024)} kB`);

// npm run offline: makes sw.js of the site from tools/worker.js and the list of every file the app needs without internet, each with
// a hash of its content, so a page never gets files of two versions. It runs tools/preload.mjs first, which writes in index.html.
// Run it last, after ANY change in the folders of tools/app.mjs. This file is the same in every app (npm run common).
//   npm run offline                write it              npm run offline -- --check   fail when it is out of date (CI)
//   --root <folder>                a copy of the site, without preload (for a test)
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import app from './app.mjs';

const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), at = process.argv.indexOf('--root'), ROOT = at > 0 ? path.resolve(process.argv[at + 1]) : HERE;
if (at < 0 && app.main) await import('./preload.mjs');
const SW = path.join(ROOT, app.home, 'sw.js'), read = (/** @type {string} */ f) => fs.readFileSync(f, 'utf8').replaceAll('\r\n', '\n');
const WANTED = /\.(js|mjs|css|html|json|yaml|webmanifest|png|jpg|svg|woff2?|wasm|gz)$/, BYTES = /\.(png|jpg|woff2?|wasm|gz)$/;
/** @type {{ out?: RegExp, later?: RegExp, link?: RegExp }} out: not needed without internet; later: kept when it is used; link: an address that can need a newer version */
const { out = null, later = null, link = null } = app.offline ?? {};

const files = app.folders.flatMap((dir) => fs.readdirSync(path.join(ROOT, dir), { recursive: true }).map((f) => `${dir}/${String(f).split(path.sep).join('/')}`))
  .filter((f) => f !== `${app.home}/sw.js` && !/\.d\.ts$/.test(f) && !out?.test(f) && fs.statSync(path.join(ROOT, f)).isFile());
// a file of a kind this tool does not know would be missing without internet, and nobody would see it
const odd = files.filter((f) => !WANTED.test(f) && !/(^|\/)LICENSE[^/]*$|\.LICENSE$|\.ts$/.test(f));
if (odd.length) { console.log(`offline: is this needed without internet? Say so in tools/offline.mjs: ${odd.join(', ')}`); process.exit(1); }
/** As it is on the site: git keeps the line ends of texts as \n (.gitattributes). @param {string} f */
const hash = (f) => createHash('sha256').update(BYTES.test(f) ? fs.readFileSync(path.join(ROOT, f)) : read(path.join(ROOT, f))).digest('hex').slice(0, 20);
// one line per file and no number for the whole: two branches that change different files merge without a conflict
const lines = (/** @type {string[]} */ list) => list.sort().map((f) => `  '${f}': '${hash(f)}',\n`).join('');

const list = files.filter((f) => WANTED.test(f)), now = fs.existsSync(SW) ? read(SW) : '';
// switched off for everybody: no list to keep
if (now === read(path.join(HERE, 'tools/sw-off.js'))) { console.log('offline: SWITCHED OFF, sw.js is tools/sw-off.js'); process.exit(0); }
const fresh = ['files', 'later'].reduce((text, part) => {
  const mark = `  // ${part}: made by tools/offline.mjs\n`;
  if (!text.includes(mark)) throw new Error(`tools/worker.js: the line ${mark.trim()} is missing`);
  return text.replace(mark, () => mark + lines(list.filter((f) => !!later?.test(f) === (part === 'later'))));
}, read(path.join(HERE, 'tools/worker.js')).replace(/^const LINK = .*$/m, (line) => (link ? `const LINK = ${link};` : line)));
if (fresh === now) console.log(`offline: ${list.length} files, up to date`);
else if (process.argv.includes('--check')) { console.log('offline: sw.js is out of date: npm run offline'); process.exit(1); } else { fs.writeFileSync(SW, fresh); console.log(`offline: ${list.length} files written`); }

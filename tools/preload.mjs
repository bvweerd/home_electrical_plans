// npm run preload: the modulepreload links in app/index.html, so the browser asks for every module of the page at once
// instead of finding them import by import. Run it after a module is added, removed or renamed.
//   npm run preload                write them            npm run preload -- --check   fail when they are out of date (in npm run check)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../app'), PAGE = path.join(APP, 'index.html');
const MARK = /[ \t]*<!-- modules: made by tools\/preload\.mjs -->\n(?:[ \t]*<link rel="modulepreload"[^\n]*\n)*/;
const page = fs.readFileSync(PAGE, 'utf8').replaceAll('\r\n', '\n');
const packages = JSON.parse(page.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports;

/** Every module that main.js needs by static import. */
const found = new Set();
const visit = (/** @type {string} */ file) => {
  if (found.has(file)) return;
  found.add(file);
  const source = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of source.matchAll(/(?:^|[;\n}])\s*(?:import|export)\s*(?:[^'"`;()]*?\bfrom\s*)?(['"])([^'"\n]+)\1/g)) {
    if (m[2].startsWith('.')) visit(path.resolve(path.dirname(file), m[2]));
    else if (packages[m[2]]) visit(path.resolve(APP, packages[m[2]]));
  }
};
visit(path.join(APP, 'js/ui/main.js'));

const links = [...found].map((f) => path.relative(APP, f).split(path.sep).join('/')).sort().map((f) => `  <link rel="modulepreload" href="${f}">\n`);
if (!MARK.test(page)) throw new Error('app/index.html: the line <!-- modules: made by tools/preload.mjs --> is missing');
const fresh = page.replace(MARK, () => `  <!-- modules: made by tools/preload.mjs -->\n${links.join('')}`);
if (fresh === page) console.log(`preload: ${links.length} modules, up to date`);
else if (process.argv.includes('--check')) { console.log('preload: app/index.html is out of date: npm run preload'); process.exit(1); } else { fs.writeFileSync(PAGE, fresh); console.log(`preload: ${links.length} modules written`); }

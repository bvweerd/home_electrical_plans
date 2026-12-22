// npm run vendor: copy js-yaml from node_modules to app/vendor/, after an update of the package. The app is served
// without a build step, so it needs its own copy; test/vendor.test.mjs fails when the two differ.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from './lib.mjs';

export function vendored() {
  const dir = path.join(ROOT, 'node_modules/js-yaml');
  const { version } = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const code = fs.readFileSync(path.join(dir, 'dist/js-yaml.mjs'), 'utf8').replace(/\r\n/g, '\n').replace(/\n\/\/# sourceMappingURL=.*\n?$/, '\n');
  return {
    'app/vendor/js-yaml.mjs': `/*! js-yaml ${version} https://github.com/nodeca/js-yaml @license MIT */\n${code}`,
    'app/vendor/js-yaml.LICENSE': fs.readFileSync(path.join(dir, 'LICENSE'), 'utf8').replace(/\r\n/g, '\n'),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) for (const [f, s] of Object.entries(vendored())) fs.writeFileSync(path.join(ROOT, f), s);

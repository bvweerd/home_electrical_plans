import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ROOT } from '../tools/lib.mjs';
import { vendored } from '../tools/vendor.mjs';

const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('the js-yaml copy of the app is the installed package (npm run vendor)', () => {
  for (const [f, s] of Object.entries(vendored())) assert.ok(read(f) === s, `${f} differs: run npm run vendor`);
});

test('the content security policy knows the import map and allows no inline scripts', () => {
  const html = read('app/index.html');
  const map = html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1];
  const policy = html.match(/Content-Security-Policy" content="([^"]*)"/)[1];
  const script = policy.match(/script-src ([^;]*)/)[1];
  assert.ok(script.includes(`'sha256-${crypto.createHash('sha256').update(map).digest('base64')}'`), 'hash of the import map');
  assert.ok(!script.includes("'unsafe-inline'"));
});

test('the pinned versions of the import libraries are the ones the policy allows', () => {
  const policy = read('app/index.html'), nextcloud = read('nextcloud/lib/Controller/PageController.php');
  for (const [url] of read('app/js/ui/importer.js').matchAll(/https:\/\/cdn\.jsdelivr\.net\/npm\/[^/]+\//g)) { assert.ok(policy.includes(url), url); assert.ok(nextcloud.includes(url), `${url} in Nextcloud`); }
});

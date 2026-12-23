// Address and installer: on the protocol, the drawings and the DXF, escaped, and not in a share link.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rules, project } from './helpers.mjs';
import { normalise } from '../app/js/core/model.js';
import { analyse } from '../app/js/analysis/index.js';
import { protocolHTML, notificationHTML } from '../app/js/output/documents.js';
import { renderSheet } from '../app/js/output/drawing.js';
import { reportHTML } from '../app/js/output/report.js';
import { floorDxf } from '../app/js/output/dxf.js';
import { encodeShare, decodeShare } from '../app/js/ui/store.js';

const details = { address: 'Storgatan 1 <b>', property: 'Lunden 4:12', client: 'Lo & Co', designer: 'Alex <i>', company: 'El & Son AB', person: 'Kim Berg', registration: 'reg "77"' };
const shown = ['Storgatan 1 &lt;b&gt;', 'Lunden 4:12', 'El &amp; Son AB', 'Kim Berg', 'reg &quot;77&quot;'];

test('they stand on the protocol, the notification, every sheet and the report, escaped', () => {
  const p = normalise({ ...project(), details }), a = analyse(p, rules), b = p.buildings[0], f = b.floors[0];
  for (const html of [protocolHTML(p, a), notificationHTML(p, a), renderSheet(p, b, f, { analysis: a }), reportHTML(p, a, rules).split('Planning basis.')[0]])
    for (const s of shown) assert.ok(html.includes(s), s);
  // who ordered and who drew it: in the title block, not on the protocol
  for (const s of ['Lo &amp; Co', 'Alex &lt;i&gt;']) assert.ok(renderSheet(p, b, f, { analysis: a }).includes(s), s);
  assert.match(floorDxf(p, b, f, a), /Address: Storgatan 1 <b> \\U\+00B7 Lunden 4:12/);
});

test('without them the protocol and the title block keep their empty places', () => {
  const p = project(), a = analyse(p, rules), sheet = renderSheet(p, p.buildings[0], p.buildings[0].floors[0], { analysis: a });
  assert.match(protocolHTML(p, a), /<td>Address<\/td><td class="fill"><\/td>/);
  assert.match(sheet, />Installer<\/text><text[^>]*>–<\/text>/);
});

test('a file keeps them, a share link leaves them out', async () => {
  const p = normalise({ ...project(), details });
  assert.deepEqual(normalise(JSON.parse(JSON.stringify(p))).details, details);
  const shared = await decodeShare(await encodeShare(p));
  assert.equal(shared.details, undefined);
  for (const v of Object.values(details)) assert.ok(!JSON.stringify(shared).includes(JSON.stringify(v).slice(1, -1)));
  assert.equal(p.details.person, 'Kim Berg'); // the open project itself keeps them
  assert.equal(normalise({ details: 'x' }).details, undefined);
});

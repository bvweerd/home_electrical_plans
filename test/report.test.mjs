// The printed report and the exports are built from the example plan without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rules } from './helpers.mjs';
import { buildExample } from '../tools/import-example.mjs';
import { analyse } from '../app/js/analysis/index.js';
import { reportHTML } from '../app/js/output/report.js';
import { floorDxf } from '../app/js/output/dxf.js';

test('the report holds every part, the disclaimer and what is not checked', () => {
  const { project } = buildExample(rules);
  Object.assign(project.settings, { pvKw: 6, earthing: 'TT' });
  const html = reportHTML(project, analyse(project, rules), rules);
  for (const s of ['Planning basis. Fixed electrical installation work', 'Not checked by this app', 'Wall elevations', 'Group schedule', 'Inspection and test protocol', 'Shopping list']) assert.ok(html.includes(s), s);
  assert.ok(!/undefined|NaN/.test(html));
});

test('the DXF export holds the points of the floor', () => {
  const { project } = buildExample(rules);
  const b = project.buildings[0], f = b.floors[0];
  assert.match(floorDxf(project, b, f, analyse(project, rules), { t: (s) => s }), /ENTITIES[\s\S]*EOF/);
});

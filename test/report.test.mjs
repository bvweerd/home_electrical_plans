// The printed report and the exports are built from the example plan without a browser.
import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { rules } from './helpers.mjs';
import { buildExample } from '../tools/import-example.mjs';
import { analyse } from '../app/js/analysis/index.js';
import { reportHTML } from '../app/js/output/report.js';
import { bomHTML, bomCSV } from '../app/js/output/bomview.js';
import { floorDxf } from '../app/js/output/dxf.js';
import { protocolHTML } from '../app/js/output/documents.js';
import { scheduleRows, scheduleHTML, doorLabelHTML } from '../app/js/output/schedule.js';
import { panelLayoutSVG, singleLineSVG, deviceRows, deviceCSV } from '../app/js/output/panel.js';
import { generateHouse } from '../app/js/import/generate.js';
import { suggestProject } from '../app/js/suggest/index.js';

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

test('the protocol, the schedule and the labels are Swedish and Dutch throughout', () => {
  const p = generateHouse({ seed: 4, floors: 2, bedrooms: 3, garage: true }); // rooms without names: they go by their type
  Object.assign(p.settings, { pvKw: 6, batteryKwh: 10, batteryKw: 5, ev: true });
  suggestProject(p, rules);
  const a = analyse(p, rules);
  for (const lang of ['sv', 'nl']) {
    const dict = JSON.parse(fs.readFileSync(new URL(`../app/i18n/${lang}.json`, import.meta.url), 'utf8'));
    const missing = new Set(), t = (s) => { if (/\p{L}/u.test(s ?? '') && !dict[s]) missing.add(s); return dict[s] ?? s; };
    const rows = scheduleRows(p, a, t);
    const parts = [protocolHTML(p, a, t), scheduleHTML(rows, t).replace(/data-key="[^"]*"/g, ''), doorLabelHTML(rows, t),
      ...a.plan.boards.flatMap((b) => [panelLayoutSVG(a.plan, b, t), singleLineSVG(p, a.plan, b, t), deviceCSV(deviceRows(p, a.plan, b, t), t)])];
    assert.deepEqual([...missing], [], lang);
    for (const part of parts) for (const w of ['bedroom', 'kitchen', 'Sub-panel', 'Consumer unit', 'none (', 'covers', 'Media cabinet']) assert.ok(!part.includes(w), `${lang}: ${w}`);
  }
});

test('the shopping list names every item in the language of the reader', () => {
  const { project } = buildExample(rules), { bom } = analyse(project, rules);
  for (const [lang, key] of [['en', 'name'], ['nl', 'name_nl'], ['sv', 'name_sv']]) {
    const html = bomHTML(bom, rules.catalog, undefined, { lang }), csv = bomCSV(bom, rules.catalog, undefined, lang);
    for (const l of bom.lines) { const name = rules.catalog.items[l.id][key]; assert.ok(html.includes(`<td>${name}</td>`), `${lang}: ${name}`); assert.ok(csv.includes(name), `${lang}, CSV: ${name}`); }
  }
});

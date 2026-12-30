// The complete printable report as one HTML document: drawings per floor, checks, group schedule, door
// label, consumer unit layout, single-line diagram, cable list and the shopping list.
import { notesHTML, lightHTML } from './notes.js';
import { renderSheet, roomText, panelName, detailLines } from './drawing.js';
import { scheduleRows, scheduleHTML, doorLabelHTML, cableRows, cableHTML, pullRows, pullHTML } from './schedule.js';
import { panelLayoutSVG, singleLineSVG } from './panel.js';
import { bomHTML, labourHTML } from './bomview.js';
import { CONSTRUCTION, WIRING } from '../core/model.js';
import { protocolHTML, notificationHTML, revisionsHTML, tradesHTML } from './documents.js';
import { elevationsSvg, elevationRooms } from './elevation.js';
import { drawingSet } from './sheets.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const ident = (s) => s;

/** Message text with its {params} filled in (and translated). */
export function messageText(m, t = ident) {
  return t(m.text).replace(/\{(\w+)\}/g, (_, k) => (m.params?.[k] == null ? `{${k}}` : k === 'type' || k === 'label' ? t(String(m.params[k])) : String(m.params[k])));
}

export const REPORT_CSS = `
div.elevation{break-inside:avoid;margin:8px 0}td.fill{min-width:60px;height:18px}.protocol td.fill{border-bottom:1px solid #999}.protocol .m-out{color:#c5221f;font-weight:700}.protocol .m-warm{color:#b06000;font-weight:700}h2.pb{break-before:page}
body{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#202124;margin:0;padding:16px;font-size:12px}
h1{font-size:20px;margin:0 0 4px}h2{font-size:16px;margin:24px 0 8px;border-bottom:1px solid #dadce0;padding-bottom:4px}
.disclaimer{background:#fef7e0;border:1px solid #f9ab00;padding:8px 12px;border-radius:6px;margin:8px 0}
table{border-collapse:collapse;width:100%;margin:6px 0}th,td{border:1px solid #dadce0;padding:3px 5px;text-align:left;vertical-align:top}
th{background:#f1f3f4}td.num{text-align:right;white-space:nowrap}tr.group th{background:#e8f0fe}
.verify{color:#b06000;font-size:11px}.na{color:#bbb}.note{color:#5f6368}
.msg.error{color:#c5221f}.msg.warn{color:#b06000}.msg.info{color:#1a73e8}
.sheet>svg{width:100%;height:auto;border:1px solid #dadce0;page-break-inside:avoid}
.doorlabel{display:inline-block;vertical-align:top;margin:0 24px 8px 0}.doorlabel ol{padding-left:0;list-style:none;margin:0}
.settings td:first-child{width:35%}
@media print{body{padding:0}h2{page-break-before:auto}.sheet{page-break-after:always}.noprint{display:none}}
@page{size:A4;margin:12mm}
`;

export function reportHTML(project, analysis, rules, { t = ident, lang = 'en', date = null, groupSheets = true } = {}) {
  const d = date ?? new Date().toISOString().slice(0, 10);
  const s = project.settings;
  const rows = scheduleRows(project, analysis, t);
  const parts = [];
  parts.push(`<h1>${esc(t(project.name))}</h1><div>${esc(t('Electrical installation plan'))} · ${d}</div>${detailLines(project, t).map((x) => `<div>${esc(x)}</div>`).join('')}${revisionsHTML(project, t)}`);
  parts.push(`<div class="disclaimer">${esc(t('Planning basis. Fixed electrical installation work in Sweden must be done by a registered electrical installation company (Elsäkerhetslagen 2016:732). This plan was checked against the rules listed below; it does not claim compliance. The electrician decides.'))}</div>`);
  // settings
  const facts = [
    [t('Construction'), t(CONSTRUCTION[s.construction]?.label ?? s.construction)],
    [t('Wiring method'), t(WIRING[s.wiring] ?? s.wiring)],
    [t('Supply'), `${s.phases === 1 ? '1' : '3'}~, ${t('main fuse')} ${s.mainFuse} A, ${s.earthing}`],
    [t('RCD strategy'), t(s.rcdStrategy === 'rcbo' ? 'RCBO per group' : 'Grouped RCDs (at least 2)')],
    [t('Window outlets'), t({ switch: 'Switch at the entrance', timer: 'Timer in the consumer unit', smart: 'Smart relay', none: 'Not switched' }[s.windowControl] ?? s.windowControl)],
    [t('Load estimate'), analysis.load ? `${analysis.load.worst} A ${t('on the busiest phase')} (${['L1', 'L2', 'L3'].map((k) => `${k} ${analysis.load.amps[k]} A`).join(', ')})` : '—'],
  ];
  parts.push(`<table class="settings">${facts.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table>`);
  // checks
  const order = { error: 0, warn: 1, info: 2 };
  const msgs = analysis.checks.slice().sort((a, b) => order[a.level] - order[b.level]);
  parts.push(`<h2>${esc(t('Checks'))}</h2><ul>${msgs.map((m) => `<li class="msg ${m.level}"><b>${esc(t(m.level))}</b>: ${esc(messageText(m, t))}${m.source ? ` <span class="note">(${esc(m.source)})</span>` : ''}</li>`).join('')}</ul>`);
  parts.push(notesHTML(project, t), lightHTML(project, rules, t));
  // drawings
  parts.push(`<h2>${esc(t('Installation drawings'))}</h2>`);
  const set = drawingSet(project, analysis, rules, { t, date: d });
  const sheets = (kind) => set.filter((x) => x.kind === kind).forEach((x) => parts.push(`<div class="sheet">${x.svg}</div>`));
  parts.push(`<p class="note">${esc(t('Reduced to fit this report: the stated scale holds for the A3 drawings (button Drawings). Measure here with the scale bar.'))}</p>`);
  sheets('plan');
  // conduit routes: one route sheet per floor, the pull list, then one sheet per group
  parts.push(`<h2>${esc(t('Conduit routes'))} (${esc(t('route drawing'))})</h2><p class="note">${esc(t('Routes are a proposal; the electrician decides.'))}</p>`);
  const floorsWith = [];
  for (const b of project.buildings) for (const f of b.floors) if (f.rooms.length || f.points.length) floorsWith.push([b, f]);
  sheets('routes');
  // wall elevations of the wet rooms and the kitchen
  const elev = floorsWith.flatMap(([b, f]) => elevationRooms(f).map((r) => [b, f, r]));
  if (elev.length) {
    parts.push(`<h2 class="pb">${esc(t('Wall elevations'))} (${esc(t('väggvyer'))})</h2>`);
    for (const [b, f, r] of elev) parts.push(`<div class="elevation">${elevationsSvg(project, f, r, rules, { t, title: `${t(b.name)} · ${t(f.name)} · ${r.name ?? roomText(r.type ?? '', t)}` })}</div>`);
  }
  const pulls = pullRows(project, analysis, t);
  parts.push(`<h2>${esc(t('Pull list'))}</h2>${pullHTML(pulls, t)}`);
  if (groupSheets) {
    parts.push(`<h2>${esc(t('Routes per group'))}</h2>`);
    for (const board of analysis.plan.boards) for (const c of board.circuits) {
      const r = analysis.runs.circuits.get(c.key);
      if (!r) continue;
      for (const [b, f] of floorsWith) {
        if (!r.segments.some((x) => x.floorId === f.id)) continue;
        parts.push(`<div class="sheet">${renderSheet(project, b, f, { analysis, t, date: d, focus: c.key })}${pullHTML(pulls, t, { key: c.key })}</div>`);
      }
    }
  }
  // schedule
  parts.push(`<h2>${esc(t('Group schedule'))} (${esc(t('gruppförteckning'))})</h2>${scheduleHTML(rows, t)}`);
  parts.push(`<h2>${esc(t('Label for the consumer unit door'))}</h2>${doorLabelHTML(rows, t)}`);
  for (const board of analysis.plan.boards) {
    parts.push(`<h2>${esc(panelName(board.panel, t))}: ${esc(t('layout'))}</h2>${panelLayoutSVG(analysis.plan, board, t)}`);
    parts.push(`<h2>${esc(panelName(board.panel, t))}: ${esc(t('single-line diagram'))}</h2>${singleLineSVG(project, analysis.plan, board, t)}`);
  }
  parts.push(`<h2>${esc(t('Cable list'))}</h2>${cableHTML(cableRows(analysis, t), t)}`);
  parts.push(`<h2>${esc(t('Penetrations and tight boxes'))} (${esc(t('for the other trades'))})</h2>${tradesHTML(analysis.trades, t)}`);
  parts.push(`<h2>${esc(t('Notification to the grid operator'))} (${esc(t('föranmälan'))})</h2>${notificationHTML(project, analysis, t)}`);
  parts.push(`<h2 class="pb">${esc(t('Inspection and test protocol'))} (${esc(t('egenkontroll'))})</h2>${protocolHTML(project, analysis, t)}`);
  parts.push(`<h2>${esc(t('Shopping list'))}</h2>${bomHTML(analysis.bom, rules.catalog, t, { lang })}`);
  if (analysis.labour) parts.push(`<h2>${esc(t('Labour estimate'))}</h2>${labourHTML(analysis.labour, t)}`);
  parts.push(`<p class="note">© ${new Date().getFullYear()} bvweerd. ${esc(t('All rights reserved.'))}</p>`);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(t(project.name))}</title><style>${REPORT_CSS}</style></head><body>${parts.join('\n')}</body></html>`;
}

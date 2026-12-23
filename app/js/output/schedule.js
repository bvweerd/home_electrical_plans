// Group schedule (gruppförteckning), cable list and the label for inside the consumer unit door.
// Rows are plain data; HTML and CSV are rendered from them (no DOM).
import { POINT_TYPES } from '../core/types.js';
import { boardShort, roomText, rcdText, panelName } from './drawing.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const ident = (s) => s;

/** Count the point types on a circuit, e.g. "4 outlets, 2 lights". */
function contents(project, c, t) {
  const byId = new Map();
  for (const b of project.buildings) for (const f of b.floors) for (const p of f.points) byId.set(p.id, p);
  const n = {};
  for (const id of c.points) {
    const p = byId.get(id);
    if (!p) continue;
    const k = POINT_TYPES[p.type]?.label ?? p.type;
    n[k] = (n[k] || 0) + 1;
  }
  return Object.entries(n).map(([k, v]) => `${v} × ${t(k)}`).join(', ');
}

/** Schedule rows for all boards. */
export function scheduleRows(project, analysis, t = ident) {
  const rows = [];
  for (const board of analysis.plan.boards) {
    const short = boardShort(analysis.plan, board);
    for (const c of board.circuits) {
      const run = analysis.runs.circuits.get(c.key) ?? analysis.runs.feeds.find((f) => f.key === c.key);
      rows.push({
        board: short,
        boardName: panelName(board.panel, t),
        no: c.numberLabel,
        key: c.key,
        label: t(c.label ?? c.kind),
        rooms: (c.rooms ?? []).map((r) => roomText(r, t)).join(', '),
        contents: c.kind === 'feed' ? t('Feed to sub-panel') : contents(project, c, t),
        prot: `${c.curve ?? 'C'}${c.prot}`,
        poles: c.poles === 3 ? '3P' : '1P',
        rcd: rcdText(c.rcd, t),
        rcdType: c.rcd === 'RCBO' ? (c.kind === 'ev' ? 'B / A+6 mA DC' : c.rcdType) : '',
        phase: c.phase ?? '',
        cable: run?.ground ?? c.cable,
        length: run?.length ?? c.length ?? null,
        loadW: Math.round(c.loadW ?? 0),
        demandW: Math.round(c.demandW ?? 0),
        vd: c.voltageDrop ?? null,
        iz: c.protection?.iz ?? null,
        method: c.protection ? `${c.protection.method}${c.protection.grouping > 1 ? ` ×${c.protection.grouping}` : ''}` : '',
        zs: c.protection ? `${c.protection.zs} / ${c.protection.zsMax}` : '',
        points: c.points.length,
      });
    }
  }
  return rows;
}

const COLS = [
  ['board', 'Panel'], ['no', 'Group'], ['label', 'Purpose'], ['rooms', 'Rooms'], ['contents', 'Points'], ['prot', 'Protection'],
  ['poles', 'Poles'], ['rcd', 'RCD'], ['phase', 'Phase'], ['cable', 'Cable'], ['length', 'Length (m)'], ['demandW', 'Demand (W)'], ['vd', 'ΔU (%)'],
  ['method', 'Method'], ['iz', 'Iz (A)'], ['zs', 'Zs calc. / max (Ω)'],
];

export function scheduleHTML(rows, t = ident) {
  const head = `<tr>${COLS.map(([, h]) => `<th>${esc(t(h))}</th>`).join('')}</tr>`;
  const body = rows.map((r) => `<tr data-key="${esc(r.key)}">${COLS.map(([k]) => `<td class="c-${k}">${esc(r[k] ?? '')}</td>`).join('')}</tr>`).join('');
  return `<table class="schedule"><thead>${head}</thead><tbody>${body}</tbody></table>`;
}

export function toCSV(rows, cols) {
  const q = (v) => {
    const s = String(v ?? '');
    return /[";,\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  // semicolon: opens directly in Swedish Excel (comma is the decimal separator there)
  return [cols.map(([, h]) => q(h)).join(';'), ...rows.map((r) => cols.map(([k]) => q(typeof r[k] === 'number' ? String(r[k]).replace('.', ',') : r[k])).join(';'))].join('\r\n');
}

export const scheduleCSV = (rows, t = ident) => toCSV(rows, COLS.map(([k, h]) => [k, t(h)]));

/** The short label inside the consumer unit door: "1 Kök, Matsal — Lighting and outlets". */
export function doorLabelHTML(rows, t = ident) {
  const byBoard = {};
  for (const r of rows) (byBoard[r.board] ??= { name: r.boardName, rows: [] }).rows.push(r);
  return Object.values(byBoard).map((b) => `<div class="doorlabel"><h4>${esc(b.name)}</h4><ol>${b.rows.map((r) => `<li value="${parseInt(r.no, 10)}"><b>${esc(r.no)}</b> ${esc(r.prot)} ${esc(r.rcd)} · ${esc(r.rooms || r.label)}${r.rooms ? ` — ${esc(r.label)}` : ''}</li>`).join('')}</ol></div>`).join('');
}

/** Cable list: per circuit and the extra cables, with totals per cable type. */
export function cableRows(analysis, t = ident) {
  const rows = [];
  for (const board of analysis.plan.boards) for (const c of board.circuits) {
    const r = analysis.runs.circuits.get(c.key);
    if (r) rows.push({ what: `${boardShort(analysis.plan, board)} ${c.numberLabel} ${t(c.label ?? '')}`, cable: r.cable, length: r.length, boxes: r.boxes, junctionBoxes: r.junctionBoxes });
  }
  for (const x of analysis.runs.extraCables) rows.push({ what: t(x.kind === 'main_feed' ? 'Meter → consumer unit' : x.kind === 'switch_leg' ? 'Switch wiring' : 'Two-way switch conductors'), cable: x.cable, length: x.length });
  for (const f of analysis.runs.feeds) rows.push({ what: `${t('Ground cable to sub-panel')} (${t('trench')} ${f.trench} m, ${f.depth} m ${t('deep')})`, cable: f.ground, length: f.length });
  for (const d of analysis.runs.data) rows.push({ what: `${t('Data')} ${d.type === 'ap' ? 'AP' : d.type.toUpperCase()}${d.outbuilding ? ` (${t('outbuilding')})` : ''}`, cable: `Cat6 × ${d.ports}`, length: d.length });
  return rows;
}

export function cableTotals(rows) {
  const tot = {};
  for (const r of rows) {
    const m = /^Cat6 × (\d+)$/.exec(r.cable);
    const k = m ? 'Cat6' : r.cable;
    tot[k] = Math.round(((tot[k] || 0) + r.length * (m ? +m[1] : 1)) * 10) / 10;
  }
  return tot;
}

export function cableHTML(rows, t = ident) {
  const tot = cableTotals(rows);
  return `<table class="cables"><thead><tr><th>${esc(t('Run'))}</th><th>${esc(t('Cable'))}</th><th>${esc(t('Length (m)'))}</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(r.what)}</td><td>${esc(r.cable)}</td><td class="num">${r.length}</td></tr>`).join('')}</tbody>
<tfoot>${Object.entries(tot).map(([k, v]) => `<tr><th colspan="2">${esc(t('Total'))} ${esc(k)}</th><td class="num">${v}</td></tr>`).join('')}</tfoot></table>`;
}

const ROUTE = { wall: 'in the wall', ceiling: 'via the ceiling', floor: 'to another floor' };

/**
 * Pull list: per group every stretch of conduit from box to box, how it runs and how long it is,
 * in the order the conduit is pulled from the panel.
 */
const SWITCH_KIND = { switch: 'Switch', switched: 'Switched line', two_way: 'Two-way' };

export function pullRows(project, analysis, t = ident) {
  const names = new Map();
  for (const b of project.buildings) for (const f of b.floors) {
    const room = (id) => { const r = f.rooms.find((x) => x.id === id); return r ? (r.name ?? roomText(r.type ?? '', t)) : ''; };
    for (const p of f.points) names.set(p.id, `${t(POINT_TYPES[p.type]?.label ?? p.type)}${p.roomId ? ` · ${room(p.roomId)}` : ''}${p.label ? ` (${p.label})` : ''}`);
    for (const p of f.panels) names.set(p.id, p.name ? panelName(p, t) : t(p.kind === 'main' ? 'Consumer unit' : p.kind === 'sub' ? 'Sub-panel' : 'Media cabinet'));
    for (const r of f.rooms) names.set(`J:${f.id}:${r.id}`, `${t('Junction box')} · ${r.name ?? roomText(r.type ?? '', t)}`);
  }
  const rows = [];
  for (const board of analysis.plan.boards) {
    const short = boardShort(analysis.plan, board);
    for (const c of board.circuits) {
      const r = analysis.runs.circuits.get(c.key);
      if (!r) continue;
      r.segments.forEach((sg, i) => rows.push({
        key: c.key, group: `${short} ${c.numberLabel}`, label: t(c.label ?? ''), step: i + 1,
        from: names.get(sg.from) ?? t('Junction box'), to: names.get(sg.to) ?? '', route: t(ROUTE[sg.kind] ?? sg.kind),
        up: sg.kind === 'wall' ? '' : [sg.fromUp ? t('up at the start') : '', sg.toUp ? t('down at the end') : ''].filter(Boolean).join(', '),
        length: sg.length, cable: r.cable,
      }));
      // switch wiring of the group's lights
      (r.switchSegs ?? []).forEach((sg) => rows.push({
        key: c.key, group: `${short} ${c.numberLabel}`, label: t(c.label ?? ''), step: t(SWITCH_KIND[sg.kind]),
        from: names.get(sg.from) ?? '', to: names.get(sg.to) ?? '', route: t('via the ceiling'),
        up: [sg.fromUp ? t('up at the start') : '', sg.toUp ? t('down at the end') : ''].filter(Boolean).join(', '),
        length: sg.length, cable: sg.cable,
      }));
    }
  }
  return rows;
}

const PULL_COLS = [['group', 'Group'], ['step', '#'], ['from', 'From'], ['to', 'To'], ['route', 'Route'], ['up', 'Up/down'], ['length', 'Length (m)'], ['cable', 'Conduit']];

export function pullHTML(rows, t = ident, { key = null } = {}) {
  const list = key ? rows.filter((r) => r.key === key) : rows;
  let last = null;
  const body = list.map((r) => {
    const head = r.key !== last && !key ? `<tr class="group"><th colspan="${PULL_COLS.length}">${esc(r.group)} · ${esc(r.label)}</th></tr>` : '';
    last = r.key;
    return head + `<tr data-key="${esc(r.key)}">${PULL_COLS.map(([k]) => `<td class="c-${k}${k === 'length' ? ' num' : ''}">${esc(r[k] ?? '')}</td>`).join('')}</tr>`;
  }).join('');
  const total = Math.round(list.reduce((s, r) => s + r.length, 0) * 10) / 10;
  return `<table class="pull"><thead><tr>${PULL_COLS.map(([, h]) => `<th>${esc(t(h))}</th>`).join('')}</tr></thead><tbody>${body}</tbody><tfoot><tr><th colspan="${PULL_COLS.length - 2}">${esc(t('Total without reserve and waste'))}</th><td class="num">${total}</td><td></td></tr></tfoot></table>`;
}

export const pullCSV = (rows, t = ident) => toCSV(rows, PULL_COLS.map(([k, h]) => [k, t(h)]));

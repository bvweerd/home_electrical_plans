// Group schedule (gruppförteckning), cable list and the label for inside the consumer unit door.
// Rows are plain data; HTML and CSV are rendered from them (no DOM).
import { POINT_TYPES } from '../core/types.js';
import { boardShort } from './drawing.js';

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
        boardName: board.panel.name ?? short,
        no: c.numberLabel,
        key: c.key,
        label: t(c.label ?? c.kind),
        rooms: (c.rooms ?? []).join(', '),
        contents: c.kind === 'feed' ? t('Feed to sub-panel') : contents(project, c, t),
        prot: `${c.curve ?? 'C'}${c.prot}`,
        poles: c.poles === 3 ? '3P' : '1P',
        rcd: c.rcd ?? '',
        rcdType: c.rcd === 'RCBO' ? (c.kind === 'ev' ? 'B / A+6 mA DC' : 'A') : '',
        phase: c.phase ?? '',
        cable: run?.ground ?? c.cable,
        length: run?.length ?? c.length ?? null,
        loadW: Math.round(c.loadW ?? 0),
        demandW: Math.round(c.demandW ?? 0),
        vd: c.voltageDrop ?? null,
        points: c.points.length,
      });
    }
  }
  return rows;
}

const COLS = [
  ['board', 'Panel'], ['no', 'Group'], ['label', 'Purpose'], ['rooms', 'Rooms'], ['contents', 'Points'], ['prot', 'Protection'],
  ['poles', 'Poles'], ['rcd', 'RCD'], ['phase', 'Phase'], ['cable', 'Cable'], ['length', 'Length (m)'], ['demandW', 'Demand (W)'], ['vd', 'ΔU (%)'],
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
  for (const x of analysis.runs.extraCables) rows.push({ what: t(x.kind === 'main_feed' ? 'Meter → consumer unit' : 'Two-way switch conductors'), cable: x.cable, length: x.length });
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

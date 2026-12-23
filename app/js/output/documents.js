// Documents for the installer: the inspection and test protocol (egenkontroll) per group, the summary for the
// notification to the grid operator (föranmälan), and the revision list. Plain HTML strings, no DOM.
import { APPLIANCES } from '../core/types.js';
import { valuesOf } from '../analysis/measure.js';
import { boardShort, roomText, rcdText } from './drawing.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const ident = (s) => s;
const blank = '<td class="fill"></td>';

export const STATUS = {
  planning: 'Planning basis',
  construction: 'For construction (checked by the installer)',
  asbuilt: 'As built (relationsritning)',
};

/** Where the installation is and who makes it (project.details): free text, printed on the protocol and in the title blocks. */
export const DETAILS = {
  address: 'Address',
  property: 'Property designation (fastighetsbeteckning)',
  client: 'Client (byggherre)',
  designer: 'Drawn by',
  company: 'Installer: company',
  person: 'Installer: person',
  registration: 'Registration or authorisation number',
};
const filled = (v) => (v ? `<td>${esc(v)}</td>` : blank);

/** The current revision letter: '–' before the first revision. */
export const revision = (project) => project.revisions?.at(-1)?.rev ?? '–';

/** The next revision letter after the last one: A, B, … Z, AA … */
export function nextRevision(project) {
  const last = project.revisions?.at(-1)?.rev;
  if (!last) return 'A';
  const n = [...last].reduce((v, ch) => v * 26 + ch.charCodeAt(0) - 64, 0) + 1;
  let s = '', k = n;
  while (k > 0) { const r = (k - 1) % 26; s = String.fromCharCode(65 + r) + s; k = Math.floor((k - 1) / 26); }
  return s;
}

export function revisionsHTML(project, t = ident) {
  const list = project.revisions ?? [];
  const status = t(STATUS[project.drawingStatus ?? 'planning']);
  return `<p>${esc(t('Status'))}: <b>${esc(status)}</b> · ${esc(t('Revision'))} ${esc(revision(project))}</p>`
    + (list.length ? `<table class="schedule"><thead><tr><th>${esc(t('Revision'))}</th><th>${esc(t('Date'))}</th><th>${esc(t('Change'))}</th></tr></thead><tbody>${list.map((r) => `<tr><td>${esc(r.rev)}</td><td>${esc(r.date)}</td><td>${esc(r.note)}</td></tr>`).join('')}</tbody></table>` : '');
}

/** The checklist of the visual inspection, by the keys of analysis/measure.js. */
export const VISUAL_ITEMS = {
  contact: 'Protection against direct contact: covers, boxes and the consumer unit closed; no live parts reachable.',
  cables: 'Cables and conduits as planned; conduits fixed, bending radii kept, fire sealing at penetrations.',
  earthing: 'Protective conductors, main protective bonding and supplementary bonding connected (green-yellow).',
  devices: 'Breakers, RCDs and cables match the group schedule; group labels in the consumer unit.',
  zones: 'Bathroom zones: no outlets or switches in zones 0–2; IP class of equipment in the zones.',
  outdoor: 'Outdoor equipment IP44 or better; the heat pump safety switch lockable.',
  handover: 'Documentation handed over: group schedule, drawings, this protocol, manuals.',
};
export const VISUAL = Object.values(VISUAL_ITEMS);

/** What can be measured or judged, in the side panel. */
export const TESTS = {
  rpe: 'Continuity of the protective conductor, R PE (Ω)',
  riso: 'Insulation resistance at 500 V, Riso (MΩ)',
  zs: 'Loop impedance, Zs (Ω)',
  polarity: 'Polarity',
  t1: 'Trip time at IΔn (ms)',
  t5: 'Trip time at 5 × IΔn (ms)',
  button: 'Test button',
  ok: 'Judged by the installer',
};
export const MARK = { ok: 'in order', bad: 'not in order' };
/** A measured value as text; a mark as a word. */
export const valueText = (v, t = ident) => (typeof v === 'number' ? String(v) : t(MARK[v] ?? ''));
const fill = (s, vars) => s.replace(/\{(\w+)\}/g, (m, k) => vars[k] ?? m);
const SIGN = { within: ' ✓', warm: ' !', out: ' ✗' };

/** One cell of the protocol. Without any measurement the form stays empty, to fill in by hand. */
function cell(k, x, started, t) {
  if (x.v != null) return `<td class="m-${x.state}">${esc(valueText(x.v, t))}${typeof x.v === 'number' ? SIGN[x.state] ?? '' : ''}</td>`;
  if (x.state === 'again') return `<td class="fill"><b>${esc(t('measure again'))}</b> <span class="note">(${esc(t('before the change'))}: ${esc(valueText(x.was, t))})</span></td>`;
  return started ? `<td class="fill"><span class="note">${esc(t(k === 'ok' ? 'not judged' : 'not measured'))}</span></td>` : blank;
}

/** Who measured this row, when it differs from the heading. */
const ownMeta = (row) => { const s = [row.record?.by, row.record?.date, row.record?.instrument].filter(Boolean).join(', '); return s ? ` <span class="note">(${esc(s)})</span>` : ''; };

/** "12 of 60 filled in, 1 outside the limit, 2 to measure again": never a verdict on the installation. */
export function measuredSummary({ count, lost }, t = ident) {
  const k = count.again + lost.length;
  return [fill(t('{n} of {all} filled in'), { n: count.filled, all: count.all }), count.out ? fill(t('{n} not in order or outside the limit'), { n: count.out }) : '',
    count.warm ? fill(t('{n} to be judged for warm wires'), { n: count.warm }) : '', k ? fill(t('{n} to measure again'), { n: k }) : ''].filter(Boolean).join(' · ');
}

/**
 * Inspection and test protocol: a visual inspection checklist, one row per group and one per RCD, with the limits and
 * what was measured (analysis/measure.js). SS 436 40 00 chapter 6 (HD 60364-6); ELSÄK-FS 2017:3 egenkontroll.
 */
export function protocolHTML(project, analysis, t = ident) {
  const T = analysis.tests, M = T.limits, meta = project.measurements ?? {};
  const started = T.count.filled + T.count.again > 0;
  const cells = (row) => row.fields.map((k) => cell(k, row.values[k], started, t)).join('');
  const board = (row) => boardShort(analysis.plan, row.board);
  const groups = T.rows.filter((r) => r.of === 'group').map((row) => {
    const c = row.circuit, pr = c.protection ?? {}, lim = row.limits.zs;
    return `<tr><td>${esc(board(row))} ${esc(c.numberLabel)}</td><td>${esc(t(c.label ?? c.kind))}${ownMeta(row)}</td><td>${esc(`${c.curve ?? 'C'}${c.prot}`)}</td><td>${esc(c.cable)}</td><td>${esc(rcdText(c.rcd, t))}</td><td>${pr.zsMax ?? ''} (${lim.max})</td><td>${pr.zs ?? ''}</td>${cells(row)}</tr>`;
  });
  const rcds = T.rows.filter((r) => r.of === 'rcd').map((row) => `<tr><td>${esc(board(row))} ${esc(rcdName(row))}${ownMeta(row)}</td><td>${esc(rcdKind(row, t))}</td>${cells(row)}</tr>`);
  const supply = T.rows.find((r) => r.of === 'supply').values.zs, visual = T.rows.find((r) => r.of === 'visual');
  const s = project.settings, d = project.details ?? {};
  const box = (x) => (x.v === 'ok' ? '☑' : x.v === 'bad' ? '☒' : '☐');
  const said = (x) => (x.v === 'bad' ? ` <b>${esc(t(MARK.bad))}</b>` : x.state === 'again' ? ` <b>${esc(t('inspect again: the plan changed'))}</b>` : '');
  const rcdMs = { g1: M.rcd_ms.general.t1, g5: M.rcd_ms.general.t5, s1: M.rcd_ms.S.t1, s5: M.rcd_ms.S.t5 };
  return `<div class="protocol">
<table class="settings"><tr><td>${esc(t('Installation'))}</td><td>${esc(project.name)}</td></tr>
<tr><td>${esc(t(DETAILS.address))}</td>${filled(d.address)}</tr><tr><td>${esc(t(DETAILS.property))}</td>${filled(d.property)}</tr><tr><td>${esc(t('Supply'))}</td><td>${s.phases === 1 ? '1' : '3'}~ ${s.mainFuse} A ${esc(s.earthing)} · Zs ${esc(t('at the meter'))}: ${s.zsSupply ?? '……'} Ω · ${esc(t('measured'))}: ${supply.v != null ? `${supply.v} Ω${SIGN[supply.state] ?? ''}${supply.limit ? ` (${esc(fill(t('at most {v}'), { v: supply.limit.max }))})` : ''}` : `…… Ω${supply.state === 'again' ? ` (${esc(t('measure again'))})` : ''}`}</td></tr>
<tr><td>${esc(t('Installer (company, registration)'))}</td>${filled([d.company, d.person, d.registration].filter(Boolean).join(' · '))}</tr><tr><td>${esc(t('Measured by'))}</td>${filled(meta.by)}</tr><tr><td>${esc(t('Instrument (make, serial number, calibrated)'))}</td>${filled(meta.instrument)}</tr><tr><td>${esc(t('Date and signature'))}</td><td class="fill">${esc(meta.date ?? '')}</td></tr></table>
${started ? `<p><b>${esc(measuredSummary(T, t))}</b></p><p class="note">${esc(t('✓ checked against the limit in this protocol · ! above the limit for cold wires, below the one for warm wires · ✗ outside the limit. The installer judges the installation.'))}</p>` : ''}
<h3>${esc(t('Visual inspection'))}</h3><table class="schedule"><tbody>${Object.entries(VISUAL_ITEMS).map(([k, v]) => `<tr><td>${box(visual.values[k])}</td><td>${esc(t(v))}${said(visual.values[k])}</td></tr>`).join('')}</tbody></table>
<h3>${esc(t('Measurements per group'))}</h3>
<p class="note">${esc(fill(t('Insulation resistance at 500 V DC: at least {riso} MΩ. Zs max counts for warm wires; a value measured with cold wires must stay below the one in brackets. Continuity of the protective conductor: a low reading, compare with the cable length. Polarity: phase switched.'), { riso: M.insulation_min_mohm }))}</p>
<table class="schedule"><thead><tr><th>${esc(t('Group'))}</th><th>${esc(t('Purpose'))}</th><th>${esc(t('Protection'))}</th><th>${esc(t('Cable'))}</th><th>RCD</th><th>Zs max (Ω)</th><th>Zs ${esc(t('calc.'))} (Ω)</th><th>R PE (Ω)</th><th>Riso (MΩ)</th><th>Zs ${esc(t('measured'))} (Ω)</th><th>${esc(t('Polarity'))}</th><th>${esc(t('OK'))}</th></tr></thead><tbody>${groups.join('')}</tbody></table>
<h3>${esc(t('RCD tests'))}</h3>
<p class="note">${esc(fill(t('Trip time at IΔn at most {g1} ms, at 5 × IΔn at most {g5} ms (type S: at most {s1} ms and {s5} ms); the test button works.'), rcdMs))}</p>
<table class="schedule"><thead><tr><th>RCD</th><th>${esc(t('Rating'))}</th><th>t ${esc(t('at'))} IΔn (ms)</th><th>t ${esc(t('at'))} 5×IΔn (ms)</th><th>${esc(t('Test button'))}</th><th>${esc(t('OK'))}</th></tr></thead><tbody>${rcds.join('')}</tbody></table>
${T.lost.length ? `<h3>${esc(t('Measured on groups that are no longer in the plan'))}</h3><ul>${T.lost.map((m) => `<li>${esc(lostText(m, t))}</li>`).join('')}</ul>` : ''}
<p class="note">${esc(t('Sources: SS 436 40 00 chapter 6 (verification); ELSÄK-FS 2017:3 (egenkontroll). The installer fills in and keeps this protocol.'))}</p></div>`;
}

/** "JFB1", or the number of the group with its own RCD. */
export const rcdName = (row) => (row.rcd ? row.rcd.id : `${row.circuit.numberLabel}${row.circuit.kind === 'feed' ? '' : ' RCBO'}`);
export const rcdKind = (row, t = ident) => (row.rcd ? `${row.rcd.ma} mA ${t('type')} ${row.rcd.type}` : row.circuit.kind === 'feed' ? `${row.circuit.rcd} ${t('type')} A` : `30 mA ${t('type')} ${row.circuit.rcdType}`);

const SHORT = { rpe: ['R PE', 'Ω'], riso: ['Riso', 'MΩ'], zs: ['Zs', 'Ω'], t1: ['t IΔn', 'ms'], t5: ['t 5×IΔn', 'ms'] };
/** A record without a group, in one line: what it was and its values. */
export function lostText(m, t = ident) {
  const values = valuesOf(m).map(([k, v]) => (SHORT[k] ? `${SHORT[k][0]} ${v} ${SHORT[k][1]}` : `${t(TESTS[k] ?? VISUAL_ITEMS[k])}: ${valueText(v, t)}`));
  return `${m.name || m.key || ''}: ${values.join(', ')}${m.date ? ` (${m.date})` : ''}`;
}

/**
 * What the grid operator wants to know before the work (föranmälan, filed by the installer): supply, estimated
 * load and the large loads and generators.
 */
export function notificationRows(project, analysis, t = ident) {
  const s = project.settings, rows = [];
  for (const board of analysis.plan.boards) for (const c of board.circuits) {
    const ap = APPLIANCES[c.appliance];
    const big = c.kind === 'ev' || ap?.isolator || (ap && (ap.W ?? 0) >= 2000) || c.poles === 3;
    if (!big || c.kind === 'feed' || c.appliance === 'pv_inverter' || c.appliance === 'battery') continue;
    rows.push({ what: t(c.label ?? c.kind), kw: Math.round((c.loadW || ap?.W || 0) / 100) / 10, phases: c.on ? c.on.length : c.poles === 3 ? 3 : 1, prot: `${c.curve ?? 'C'}${c.prot}` });
  }
  // generation and storage from the settings, with the protection of their circuit when it is placed
  const circ = (key) => analysis.plan.boards.flatMap((b) => b.circuits).find((c) => c.appliance === key);
  const prot = (c) => (c ? `${c.curve ?? 'C'}${c.prot}` : '');
  const phases = (c, kw) => (c ? (c.poles === 3 ? 3 : 1) : s.phases === 1 || kw <= 3 ? 1 : 3);
  if (Number(s.pvKw) > 0) { const c = circ('pv_inverter'); rows.push({ what: t('Solar panels (micro-production)'), kw: Number(s.pvKw), phases: phases(c, Number(s.pvKw)), prot: prot(c), gen: true }); }
  if (Number(s.batteryKwh) > 0 || Number(s.batteryKw) > 0) {
    const c = circ('battery');
    rows.push({ what: `${t('Home battery')}${Number(s.batteryKwh) > 0 ? ` ${Number(s.batteryKwh)} kWh` : ''}`, kw: Number(s.batteryKw) || 0, phases: phases(c, Number(s.batteryKw) || 0), prot: prot(c), gen: true });
  }
  return rows;
}

export function notificationHTML(project, analysis, t = ident) {
  const s = project.settings, L = analysis.load;
  const rows = notificationRows(project, analysis, t);
  const given = Object.entries(DETAILS).filter(([k]) => project.details?.[k]).map(([k, label]) => `<tr><td>${esc(t(label))}</td><td>${esc(project.details[k])}</td></tr>`);
  return `<table class="settings">
${given.join('')}<tr><td>${esc(t('Supply'))}</td><td>${s.phases === 1 ? '1' : '3'}~ · ${esc(t('main fuse'))} ${s.mainFuse} A · ${esc(s.earthing)}</td></tr>
<tr><td>${esc(t('Load estimate'))}</td><td>${L ? `${L.worst} A ${esc(t('on the busiest phase'))}` : '—'}${L?.evA ? ` · ${esc(t('EV'))} ${L.evA} A${s.evLoadBalancing ? ` (${esc(t('load balancing'))})` : ''}` : ''}</td></tr>
</table>
<table class="schedule"><thead><tr><th>${esc(t('Equipment'))}</th><th>kW</th><th>${esc(t('Phases'))}</th><th>${esc(t('Protection'))}</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(r.what)}${r.gen ? ` (${esc(t('generator'))})` : ''}</td><td>${r.kw || ''}</td><td>${r.phases}</td><td>${esc(r.prot)}</td></tr>`).join('') || `<tr><td colspan="4">—</td></tr>`}</tbody></table>
<p class="note">${esc(t('The registered installer files the notification (föranmälan) with the grid operator before work on the connection, a larger main fuse, an EV charger, a heat pump or solar panels, and the completion notice (färdiganmälan) afterwards.'))}</p>`;
}

/** Notes for the carpenter, the wet-room installer and the fire consultant: penetrations and tight boxes. */
export function tradesHTML(tr, t = ident) {
  if (!tr) return '';
  const KIND = {
    fire: 'Fire-separating wall: seal every penetration with an approved fire sealant or collar (brandtätning).',
    envelope: 'Through the building envelope: airtight and weatherproof seal (vapour barrier and façade).',
    wet: 'Wet-room wall: penetrations only outside the waterproofing, or with a certified collar (tätskikt, branschregler Säker Vatten / GVK / BKR).',
    plate: 'Hole in the top plate (hammarband) above the ceiling.',
  };
  const rows = tr.rows.map((r) => `<tr><td>${esc(r.building)} · ${esc(r.floor)}</td><td>${esc(r.rooms.map((x) => (x ? roomText(x, t) : t('outside'))).join(' ↔ '))}</td><td class="num">${r.n}</td><td>${esc(t(KIND[r.kind]))}</td></tr>`).join('');
  const boxes = [
    tr.timber && tr.airtightWall ? `${tr.airtightWall} × ${t('airtight boxes in exterior walls (vapour barrier)')}` : '',
    tr.timber && tr.airtightCeiling ? `${tr.airtightCeiling} × ${t('airtight ceiling boxes under the roof, or an installation layer inside the vapour barrier')}` : '',
    tr.wetBoxes ? `${tr.wetBoxes} × ${t('boxes in wet rooms: sealed to the waterproofing with the manufacturer\'s collar')}` : '',
  ].filter(Boolean);
  return `<table class="schedule"><thead><tr><th>${esc(t('Where'))}</th><th>${esc(t('Wall between'))}</th><th>${esc(t('Conduits'))}</th><th>${esc(t('What to do'))}</th></tr></thead><tbody>${rows || `<tr><td colspan="4">—</td></tr>`}</tbody></table>`
    + (boxes.length ? `<ul>${boxes.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : '')
    + `<p class="note">${esc(t('From the planned power routes; the conduit count per wall is an estimate, and data conduits come on top (best through the same holes). Agree the penetrations with the carpenter and the wet-room installer before closing the walls.'))}</p>`;
}

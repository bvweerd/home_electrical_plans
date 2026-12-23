// Documents for the installer: the inspection and test protocol (egenkontroll) per group, the summary for the
// notification to the grid operator (föranmälan), and the revision list. Plain HTML strings, no DOM.
import { APPLIANCES } from '../core/types.js';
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

/** The checklist of the visual inspection. */
export const VISUAL = [
  'Protection against direct contact: covers, boxes and the consumer unit closed; no live parts reachable.',
  'Cables and conduits as planned; conduits fixed, bending radii kept, fire sealing at penetrations.',
  'Protective conductors, main protective bonding and supplementary bonding connected (green-yellow).',
  'Breakers, RCDs and cables match the group schedule; group labels in the consumer unit.',
  'Bathroom zones: no outlets or switches in zones 0–2; IP class of equipment in the zones.',
  'Outdoor equipment IP44 or better; the heat pump safety switch lockable.',
  'Documentation handed over: group schedule, drawings, this protocol, manuals.',
];

/**
 * Inspection and test protocol: a visual inspection checklist and one row per group with the calculated limits
 * and empty fields for the measurements. SS 436 40 00 chapter 6 (HD 60364-6); ELSÄK-FS 2017:3 egenkontroll.
 */
export function protocolHTML(project, analysis, t = ident) {
  const groups = [];
  for (const board of analysis.plan.boards) for (const c of board.circuits) {
    const pr = c.protection ?? {};
    groups.push(`<tr><td>${esc(boardShort(analysis.plan, board))} ${esc(c.numberLabel)}</td><td>${esc(t(c.label ?? c.kind))}</td><td>${esc(`${c.curve ?? 'C'}${c.prot}`)}</td><td>${esc(c.cable)}</td><td>${esc(rcdText(c.rcd, t))}</td><td>${pr.zsMax ?? ''}</td><td>${pr.zs ?? ''}</td>${blank.repeat(5)}</tr>`);
  }
  const rcds = [];
  for (const board of analysis.plan.boards) {
    for (const r of board.rcds ?? []) rcds.push(`<tr><td>${esc(boardShort(analysis.plan, board))} ${esc(r.id)}</td><td>${esc(`${r.ma} mA ${t('type')} ${r.type}`)}</td>${blank.repeat(4)}</tr>`);
    for (const c of board.circuits.filter((x) => x.kind === 'feed' && x.feed.rcd !== 'none')) rcds.push(`<tr><td>${esc(boardShort(analysis.plan, board))} ${esc(c.numberLabel)}</td><td>${esc(c.rcd)} ${esc(t('type'))} A</td>${blank.repeat(4)}</tr>`);
    for (const c of board.circuits.filter((x) => x.rcd === 'RCBO')) rcds.push(`<tr><td>${esc(boardShort(analysis.plan, board))} ${esc(c.numberLabel)} RCBO</td><td>${esc(`30 mA ${t('type')} ${c.rcdType}`)}</td>${blank.repeat(4)}</tr>`);
  }
  const s = project.settings, d = project.details ?? {};
  return `<div class="protocol">
<table class="settings"><tr><td>${esc(t('Installation'))}</td><td>${esc(project.name)}</td></tr>
<tr><td>${esc(t(DETAILS.address))}</td>${filled(d.address)}</tr><tr><td>${esc(t(DETAILS.property))}</td>${filled(d.property)}</tr><tr><td>${esc(t('Supply'))}</td><td>${s.phases === 1 ? '1' : '3'}~ ${s.mainFuse} A ${esc(s.earthing)} · Zs ${esc(t('at the meter'))}: ${s.zsSupply ?? '……'} Ω</td></tr>
<tr><td>${esc(t('Installer (company, registration)'))}</td>${filled([d.company, d.person, d.registration].filter(Boolean).join(' · '))}</tr><tr><td>${esc(t('Instrument (make, serial number, calibrated)'))}</td><td class="fill"></td></tr><tr><td>${esc(t('Date and signature'))}</td><td class="fill"></td></tr></table>
<h3>${esc(t('Visual inspection'))}</h3><table class="schedule"><tbody>${VISUAL.map((v) => `<tr><td>☐</td><td>${esc(t(v))}</td></tr>`).join('')}</tbody></table>
<h3>${esc(t('Measurements per group'))}</h3>
<p class="note">${esc(t('Insulation resistance at 500 V DC: at least 1 MΩ. Zs measured must stay below the maximum. Continuity of the protective conductor: a low reading, compare with the cable length. Polarity: phase switched.'))}</p>
<table class="schedule"><thead><tr><th>${esc(t('Group'))}</th><th>${esc(t('Purpose'))}</th><th>${esc(t('Protection'))}</th><th>${esc(t('Cable'))}</th><th>RCD</th><th>Zs max (Ω)</th><th>Zs ${esc(t('calc.'))} (Ω)</th><th>R PE (Ω)</th><th>Riso (MΩ)</th><th>Zs ${esc(t('measured'))} (Ω)</th><th>${esc(t('Polarity'))}</th><th>${esc(t('OK'))}</th></tr></thead><tbody>${groups.join('')}</tbody></table>
<h3>${esc(t('RCD tests'))}</h3>
<p class="note">${esc(t('Trip time at IΔn at most 300 ms, at 5 × IΔn at most 40 ms (type S: at most 500 ms and 150 ms); the test button works.'))}</p>
<table class="schedule"><thead><tr><th>RCD</th><th>${esc(t('Rating'))}</th><th>t ${esc(t('at'))} IΔn (ms)</th><th>t ${esc(t('at'))} 5×IΔn (ms)</th><th>${esc(t('Test button'))}</th><th>${esc(t('OK'))}</th></tr></thead><tbody>${rcds.join('')}</tbody></table>
<p class="note">${esc(t('Sources: SS 436 40 00 chapter 6 (verification); ELSÄK-FS 2017:3 (egenkontroll). The installer fills in and keeps this protocol.'))}</p></div>`;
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
    rows.push({ what: t(c.label ?? c.kind), kw: Math.round((c.loadW || ap?.W || 0) / 100) / 10, phases: c.poles === 3 ? 3 : 1, prot: `${c.curve ?? 'C'}${c.prot}` });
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

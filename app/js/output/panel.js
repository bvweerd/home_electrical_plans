// Consumer unit layout (DIN rail rows, front view) and single-line diagram (enlinjeschema) as SVG strings.
import { boardShort, roomText, panelName } from './drawing.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const ident = (s) => s;

const MOD = 18; // mm per DIN module
const COLOURS = { main_switch: '#e8eaed', spd: '#fde68a', rcd: '#bfdbfe', rcd_feed: '#bfdbfe', mcb: '#ffffff', rcbo: '#d1fae5', timer: '#e9d5ff', spare: 'none' };

/** Front view of a board: rows of 12 or 18 modules with each device, spare modules dashed. */
/**
 * The devices of a board on their DIN rails, in order: main switch, SPD, each RCD followed by its MCBs, RCBOs,
 * the feeds' own RCDs, other MCBs, timer. A device is never split over two rails.
 */
export function placeDevices(board) {
  const perRow = board.size % 18 === 0 && board.size >= 36 ? 18 : 12;
  const rows = Math.ceil(board.size / perRow);
  const items = [];
  const L = board.layout;
  const take = (pred) => L.filter(pred).forEach((x) => items.push(x));
  take((x) => x.what === 'main_switch');
  take((x) => x.what === 'spd');
  for (const r of board.rcds) {
    items.push(L.find((x) => x.what === 'rcd' && x.ref === r.id));
    for (const c of r.circuits) items.push(L.find((x) => x.what === 'mcb' && x.ref === c.key));
  }
  take((x) => x.what === 'rcbo');
  for (const f of L.filter((x) => x.what === 'rcd_feed')) { items.push(f); items.push(L.find((x) => x.what === 'mcb' && x.ref === f.ref)); }
  take((x) => x.what === 'mcb' && !items.includes(x));
  take((x) => x.what === 'timer');
  const placed = [];
  let row = 0, col = 0;
  for (const it of items.filter(Boolean)) {
    if (col + it.modules > perRow) { row++; col = 0; }
    placed.push({ it, row, col });
    col += it.modules;
  }
  return { placed, perRow, rows: Math.max(rows, row + 1) };
}

/**
 * The board as an order list for a manufacturer's online configurator (Hager Ready, Schneider eDesign, ABB):
 * one row per device in rail order, with its rating and the groups behind it. Generic: the configurator's own
 * article numbers are chosen there.
 */
export function deviceRows(project, plan, board, t = ident) {
  const byKey = new Map(board.circuits.map((c) => [c.key, c]));
  const { placed } = placeDevices(board);
  const phases = project.settings.phases === 1 ? 1 : 3;
  return placed.map(({ it, row, col }) => {
    const c = byKey.get(it.ref), rcd = board.rcds.find((q) => q.id === it.ref);
    let device = '', rating = '', groups = '', purpose = '';
    if (it.what === 'main_switch') { device = t('Main switch'); rating = `${phases === 1 ? '1P+N' : '3P+N'} ${project.settings.mainFuse >= 35 ? 63 : 40} A`; }
    else if (it.what === 'spd') { device = board.spd === 'type12' ? t('Surge protection device type 1+2') : t('Surge protection device type 2'); rating = board.phases === 1 ? '1P+N' : '3P+N'; }
    else if (it.what === 'timer') { device = t('Timer and contactor'); purpose = t('Window outlets'); }
    else if (rcd) { device = t('RCD (jordfelsbrytare)'); rating = `${rcd.poles === 2 ? '2P' : '4P'} ${rcd.rating} A ${rcd.ma} mA ${t('type')} ${rcd.type}`; groups = rcd.circuits.map((x) => x.numberLabel).join(', '); }
    else if (it.what === 'rcd_feed' && c) { const k = c.feed?.rcd === 'rcd300s'; device = t('RCD (jordfelsbrytare)'); rating = `4P 40 A ${k ? '300 mA S' : '30 mA'}`; groups = c.numberLabel; purpose = t(c.label ?? ''); }
    else if (c) {
      device = c.afdd ? t('RCBO with arc-fault detection (AFDD)') : it.what === 'rcbo' ? t('RCBO (personskyddsautomat)') : t('MCB (dvärgbrytare)');
      rating = `${it.what === 'rcbo' && c.poles !== 3 && c.rcdType !== 'B' ? '1P+N' : c.poles === 3 ? '3P' : '1P'} ${c.curve ?? 'C'}${c.prot}${it.what === 'rcbo' ? ` + 30 mA ${t('type')} ${c.rcdType}` : ''}`;
      groups = c.numberLabel; purpose = `${t(c.label ?? '')}${c.rooms?.length ? ` (${c.rooms.map((r) => roomText(r, t)).join(', ')})` : ''}`;
    }
    return { pos: `${row + 1}.${col + 1}`, device, rating, modules: it.modules, groups, purpose };
  });
}

export function deviceCSV(rows, t = ident) {
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = [t('Rail.position'), t('Device'), t('Rating'), t('Modules'), t('Group'), t('Purpose')];
  return [head, ...rows.map((r) => [r.pos, r.device, r.rating, r.modules, r.groups, r.purpose])].map((r) => r.map(q).join(';')).join('\r\n') + '\r\n';
}

export function panelLayoutSVG(plan, board, t = ident) {
  const byKey = new Map(board.circuits.map((c) => [c.key, c]));
  const { placed, perRow, rows: rowsUsed } = placeDevices(board);
  const W = perRow * MOD + 40, RH = 110, H = rowsUsed * RH + 50;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" class="panel-layout" viewBox="0 0 ${W} ${H}" width="${W * 2}" height="${H * 2}" font-family="system-ui,sans-serif">`;
  s += `<rect x="2" y="2" width="${W - 4}" height="${H - 4}" rx="6" fill="#f8f9fa" stroke="#5f6368"/>`;
  s += `<text x="12" y="20" font-size="10" font-weight="700">${esc(panelName(board.panel, t))} (${boardShort(plan, board)}) · ${board.size} ${esc(t('modules'))} · ${board.modulesUsed} ${esc(t('used'))}</text>`;
  for (let r = 0; r < rowsUsed; r++) {
    const y = 35 + r * RH;
    s += `<rect x="20" y="${y + 40}" width="${perRow * MOD}" height="7" fill="#c0c4c8"/>`;
    for (let k = 0; k < perRow; k++) s += `<rect x="${20 + k * MOD}" y="${y + 10}" width="${MOD}" height="70" fill="none" stroke="#dadce0" stroke-dasharray="2 2"/>`;
  }
  for (const { it, row: r, col: c } of placed) {
    const x = 20 + c * MOD, y = 35 + r * RH + 10, w = it.modules * MOD;
    const circ = byKey.get(it.ref);
    const rcd = board.rcds.find((q) => q.id === it.ref);
    let top = '', mid = '', bot = '';
    if (it.what === 'main_switch') { top = t('Main switch'); mid = '3P+N'; }
    else if (it.what === 'spd') { top = t('Surge'); mid = board.spd === 'type12' ? 'SPD T1+2' : 'SPD T2'; }
    else if (it.what === 'timer') { top = t('Timer'); mid = t('window'); }
    else if (it.what === 'rcd_feed' && circ) { top = t('RCD'); mid = circ.feed?.rcd === 'rcd300s' ? '300mA S' : '30mA'; bot = circ.numberLabel; }
    else if (rcd) { top = rcd.id; mid = `${rcd.rating}A ${rcd.ma}mA`; bot = `${t('type')} ${rcd.type}`; }
    else if (circ) { top = circ.numberLabel; mid = `${circ.curve ?? 'C'}${circ.prot}`; bot = (circ.rooms?.[0] ? roomText(circ.rooms[0], t) : t(circ.label ?? '')).slice(0, it.modules * 4); }
    s += `<g><rect x="${x + 1}" y="${y}" width="${w - 2}" height="70" rx="2" fill="${COLOURS[it.what] ?? '#fff'}" stroke="#3c4043"/>`;
    s += `<rect x="${x + w / 2 - 4}" y="${y + 28}" width="8" height="14" rx="1" fill="#3c4043"/>`;
    s += `<text x="${x + w / 2}" y="${y + 12}" font-size="8" font-weight="700" text-anchor="middle">${esc(top)}</text>`;
    s += `<text x="${x + w / 2}" y="${y + 23}" font-size="6.5" text-anchor="middle">${esc(mid)}</text>`;
    s += `<text x="${x + w / 2}" y="${y + 58}" font-size="5.5" text-anchor="middle" fill="#5f6368">${esc(bot)}</text></g>`;
  }
  // spare
  const spare = board.size - board.modulesUsed;
  s += `<text x="12" y="${H - 10}" font-size="8" fill="#5f6368">${esc(t('Spare modules'))}: ${spare} · ${esc(t('RCD'))}: ${board.rcds.length} × ${board.rcds[0]?.rating ?? 40} A 30 mA</text>`;
  return s + '</svg>';
}

// Switching devices of the single-line diagram, based on IEC 60617 (verify): a contact blade from its pivot (below) towards
// the fixed contact (above); a cross at the contact: circuit breaker; a bar and a circle: switch-disconnector; a box
// with IΔ: residual current, as in Swedish single-line diagrams (Hager; ELPROCAD).
const blade = (x, y0, y1) => `<line x1="${x}" y1="${y1}" x2="${x - 7}" y2="${y0 + 1}"/>`;
const breaker = (x, y0, y1) => `<g class="breaker"><path d="M ${x - 3} ${y0 - 3} L ${x + 3} ${y0 + 3} M ${x - 3} ${y0 + 3} L ${x + 3} ${y0 - 3}"/>${blade(x, y0, y1)}</g>`;
const disconnector = (x, y0, y1) => `<g class="disconnector"><line x1="${x - 4}" y1="${y0 - 5}" x2="${x + 4}" y2="${y0 - 5}"/><circle cx="${x}" cy="${y0 - 2.5}" r="2.5"/>${blade(x, y0, y1)}</g>`;
const residual = (x, y0, y1) => `<g class="residual"><rect x="${x - 6}" y="${y1}" width="12" height="8" fill="#fff"/><text x="${x}" y="${y1 + 6.3}" font-size="6.5" text-anchor="middle" stroke="none" fill="#202124">IΔ</text></g>`;

/** Legend of the single-line diagram: [symbol, 20 × 32 units, text]. */
export const deviceLegend = (t = ident) => [
  [disconnector, t('Main switch')], [breaker, t('MCB (dvärgbrytare)')],
  [(...a) => disconnector(...a) + residual(...a), t('RCD (jordfelsbrytare)')], [(...a) => breaker(...a) + residual(...a), t('RCBO (personskyddsautomat)')],
].map(([draw, label]) => [`<g stroke="#202124" fill="none"><path d="M 12 0 V 5 M 12 24 V 32"/>${draw(12, 10, 24)}</g>`, label]);

/** Single-line diagram: supply → main switch → (SPD) → RCDs → groups, RCBO groups, feeds. */
export function singleLineSVG(project, plan, board, t = ident, { perRow = Infinity } = {}) {
  const groups = [];
  for (const r of board.rcds) groups.push({ head: r, circuits: r.circuits });
  const rcbo = board.circuits.filter((c) => c.rcd === 'RCBO');
  const feeds = board.circuits.filter((c) => c.kind === 'feed');
  const other = board.circuits.filter((c) => !groups.some((g) => g.circuits.includes(c)) && !rcbo.includes(c) && !feeds.includes(c));
  if (rcbo.length) groups.push({ head: null, label: t('RCBO'), circuits: rcbo });
  if (feeds.length || other.length) groups.push({ head: null, label: '', circuits: [...other, ...feeds] });
  const colW = 46, top = 120, rowH = 290;
  // rows of at most perRow groups (a sheet of paper is not endless); the busbar goes on in the next row
  const rows = [[]];
  let used = 0;
  for (const g of groups) for (let i = 0; i < g.circuits.length;) {
    if (used >= perRow || (used && g.circuits.length <= perRow && used + g.circuits.length > perRow)) { rows.push([]); used = 0; }
    const part = g.circuits.slice(i, i + perRow - used);
    rows.at(-1).push({ ...g, circuits: part });
    i += part.length; used += part.length;
  }
  const W = Math.max(400, ...rows.map((r) => r.reduce((k, g) => k + g.circuits.length * colW + 20, 80))), H = top + 260 + (rows.length - 1) * rowH;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" class="single-line" viewBox="0 0 ${W} ${H}" width="${W * 1.6}" height="${H * 1.6}" font-family="system-ui,sans-serif" stroke="#202124" fill="none">`;
  const txt = (x, y, str, size = 8, extra = '') => `<text x="${x}" y="${y}" font-size="${size}" fill="#202124" stroke="none" ${extra}>${esc(str)}</text>`;
  const isMain = board.panel.kind === 'main';
  // supply
  s += `<line x1="40" y1="10" x2="40" y2="65"/>`;
  s += txt(50, 20, isMain ? `${t('Supply')} ${project.settings.phases === 1 ? '1~' : '3~'} 400/230 V, ${project.settings.earthing}` : `${t('Feed from')} C`, 8);
  s += txt(50, 32, isMain ? `${t('Main fuse')} ${project.settings.mainFuse} A` : '', 8);
  // main switch symbol
  s += `${disconnector(40, 70, 84)}` + txt(50, 74, `${t('Main switch')}`, 7);
  s += `<line x1="40" y1="84" x2="40" y2="95"/><line x1="30" y1="95" x2="${W - 30}" y2="95" stroke-width="2"/>`;
  if (board.spd) s += `<line x1="150" y1="95" x2="150" y2="80"/><rect x="144" y="66" width="12" height="14"/>` + txt(160, 76, board.spd === 'type12' ? 'SPD T1+2' : 'SPD T2', 7);
  rows.forEach((row, k) => {
  if (k) s += `<g transform="translate(0 ${k * rowH})"><line x1="30" y1="95" x2="${W - 30}" y2="95" stroke-width="2"/>` + txt(30, 88, `${t('Busbar, continued')} (${boardShort(plan, board)})`, 7);
  let x = 60;
  for (const g of row) {
    const gx0 = x;
    const gx1 = x + (g.circuits.length - 1) * colW;
    if (g.head) {
      const cx = (gx0 + gx1) / 2, y0 = 108, y1 = 122;
      s += `<line x1="${cx}" y1="95" x2="${cx}" y2="${y0 - 5}"/>${disconnector(cx, y0, y1)}${residual(cx, y0, y1)}`;
      s += txt(cx + 10, y0 + 2, g.head.id, 7, 'font-weight="700"') + txt(cx + 10, y0 + 11, `${g.head.rating}A ${g.head.ma}mA ${g.head.type}`, 6);
      s += `<line x1="${cx}" y1="${y1 + 8}" x2="${cx}" y2="${top + 20}"/><line x1="${gx0}" y1="${top + 20}" x2="${gx1}" y2="${top + 20}"/>`;
    }
    for (const c of g.circuits) {
      const y0 = g.head ? top + 20 : 95;
      s += `<line x1="${x}" y1="${y0}" x2="${x}" y2="${top + 42}"/>`;
      s += breaker(x, top + 42, top + 58) + (c.rcd === 'RCBO' ? residual(x, top + 42, top + 58) : '');
      s += `<line x1="${x}" y1="${top + (c.rcd === 'RCBO' ? 66 : 58)}" x2="${x}" y2="${top + 80}"/>`;
      s += txt(x, top + 92, c.numberLabel, 8, 'text-anchor="middle" font-weight="700"');
      s += txt(x, top + 102, `${c.curve ?? 'C'}${c.prot} ${c.poles === 3 ? '3P' : '1P'}`, 6.5, 'text-anchor="middle"');
      s += txt(x, top + 111, c.cable, 6.5, 'text-anchor="middle"');
      s += txt(x, top + 120, c.phase ?? '', 6, 'text-anchor="middle" fill="#5f6368"');
      const lab = (c.rooms?.map((r) => roomText(r, t)).join(', ') || t(c.label ?? ''));
      s += `<text font-size="6.5" fill="#202124" stroke="none" transform="translate(${x + 2} ${top + 128}) rotate(60)">${esc(lab.slice(0, 26))}</text>`;
      x += colW;
    }
    if (!g.head && g.label) s += `<text x="${gx0 + 6}" y="${top + 14}" font-size="7" fill="#202124" stroke="#fff" stroke-width="3" paint-order="stroke">${esc(g.label)}</text>`; // over the lines
    x += 20;
  }
  if (k) s += '</g>';
  });
  return s + '</svg>';
}

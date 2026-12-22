// The side panel: properties of the selection, checks, groups, consumer unit and shopping list.
import { POINT_TYPES, FIXTURE_TYPES, ROOM_TYPES, APPLIANCES, isSwitch, isLight, isLowVoltage } from '../core/types.js';
import { area, dist } from '../core/geom.js';
import { scheduleRows, scheduleHTML, scheduleCSV, doorLabelHTML, cableRows, cableHTML, pullRows, pullHTML, pullCSV } from '../output/schedule.js';
import { panelLayoutSVG, singleLineSVG, deviceRows, deviceCSV } from '../output/panel.js';
import { bomHTML, bomCSV, wholesaleCSV, labourHTML, bomSummary } from '../output/bomview.js';
import { messageText } from '../output/report.js';
import { boardShort, PROGRESS, PROGRESS_ORDER } from '../output/drawing.js';
import { RATINGS, feedSettings } from '../analysis/circuits.js';
import { pin, setWallLength } from './edit.js';
import { explain } from '../core/why.js';
import { t, language, linkLabels } from './i18n.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const opts = (map, cur, label = (v) => v.label ?? v) => Object.entries(map).map(([k, v]) => `<option value="${k}"${k === cur ? ' selected' : ''}>${esc(t(label(v)))}</option>`).join('');
const num = (v, d = 2) => (v == null ? '' : Math.round(v * 10 ** d) / 10 ** d);

/** What a control in the panel stands for, to find it again after the panel was drawn again. */
const sameControl = (x) => x.tagName + JSON.stringify(x.dataset) + (x.name ?? '');

function field(label, html) { return `<div class="field"><label>${esc(t(label))}</label>${html}</div>`; }
const input = (prop, v, type = 'text', extra = '') => `<input data-prop="${prop}" type="${type}" value="${esc(v ?? '')}" ${extra}>`;
const check = (prop, v) => `<input data-prop="${prop}" type="checkbox"${v ? ' checked' : ''}>`;
const select = (prop, html) => `<select data-prop="${prop}">${html}</select>`;

export class SidePanel {
  constructor(el, tabs, store, app) {
    Object.assign(this, { el, tabs, store, app });
    this.tab = 'props';
    this.bomMode = 'store';
    tabs.addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) this.show(b.dataset.tab); });
    tabs.addEventListener('keydown', (e) => {
      const list = [...tabs.querySelectorAll('[data-tab]')], i = list.indexOf(e.target);
      const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: list.length - 1 }[e.key];
      if (i < 0 || to == null) return;
      e.preventDefault();
      const b = list[(to + list.length) % list.length];
      this.show(b.dataset.tab);
      b.focus();
    });
    el.addEventListener('change', (e) => { this.changing = true; try { this.onChange(e); } finally { this.changing = false; } });
    el.addEventListener('click', (e) => this.onClick(e));
  }

  show(tab) {
    this.tab = tab;
    for (const x of this.tabs.querySelectorAll('[data-tab]')) {
      const on = x.dataset.tab === tab;
      x.classList.toggle('on', on);
      x.setAttribute('aria-selected', on);
      x.tabIndex = on ? 0 : -1;
    }
    this.el.setAttribute('aria-labelledby', `tab-${tab}`);
    this.render();
  }

  /**
   * Draw the panel again. During the change of a field this waits until the event is over, so that Tab reaches the
   * next field first; that field gets the focus back in the new panel.
   */
  render() {
    if (this.changing) {
      this.pending ??= setTimeout(() => { this.pending = null; this.draw(); }, 0);
    } else this.draw();
  }

  draw() {
    if (!this.store.project) return;
    const fn = { props: () => this.props(), checks: () => this.checks(), groups: () => this.groups(), panel: () => this.panel(), bom: () => this.bom() }[this.tab];
    // keep focus and scroll position when the same tab is drawn again
    const top = this.el.scrollTop, had = document.activeElement;
    const key = this.el.contains(had) && had !== this.el ? sameControl(had) : null;
    // on a small screen the footer with the legal note gives its place to the drawing; the note stands here then
    this.el.innerHTML = `${fn()}<p class="legal">${esc(t('Planning basis: fixed installation work must be done by a registered electrical installation company (Elsäkerhetslagen 2016:732). The electrician decides.'))}</p>`;
    linkLabels(this.el);
    this.el.scrollTop = top;
    if (key) [...this.el.querySelectorAll(had.tagName)].find((x) => sameControl(x) === key)?.focus({ preventScroll: true });
    const tc = this.tabs.querySelector('[data-tab=checks]');
    const an = this.app.analysis;
    if (an && tc) {
      const e = an.checks.filter((m) => m.level === 'error').length, w = an.checks.filter((m) => m.level === 'warn').length;
      tc.textContent = `${t('Checks')}${e ? ` · ${e}✖` : ''}${w ? ` · ${w}!` : ''}`;
    }
  }

  // --- properties ----------------------------------------------------------------------------------------
  props() {
    const st = this.store;
    const sel = [...st.selected].map((id) => st.find(id)).filter(Boolean);
    if (!sel.length) return (this.app.canvas.mode === 'site' ? this.progressSummary() : this.toolOptions()) + this.floorSummary();
    if (sel.length > 1) return `<h3>${sel.length} ${esc(t('objects selected'))}</h3><div class="row"><button class="btn" data-act="delete">${esc(t('Delete'))}</button><button class="btn" data-act="unpin">${esc(t('Let suggestions replace them'))}</button></div>`;
    const { kind, obj: o, floor } = sel[0];
    let h = '';
    const origin = o.origin?.startsWith('rule:') ? (o.pinned ? `<span class="pill">${esc(t('suggestion, edited'))}</span>` : `<span class="pill ok">${esc(t('suggestion'))}</span>`) : `<span class="pill">${esc(t('own'))}</span>`;
    if (kind === 'points') {
      const pt = POINT_TYPES[o.type];
      h += `<h3>${esc(t(pt?.label ?? o.type))} ${origin}</h3>`;
      h += field('Type', select('type', opts(POINT_TYPES, o.type)));
      h += field('Renovation', select('status', `<option value="">${esc(t('New'))}</option><option value="existing"${o.status === 'existing' ? ' selected' : ''}>${esc(t('Existing, kept'))}</option><option value="remove"${o.status === 'remove' ? ' selected' : ''}>${esc(t('To be removed'))}</option>`));
      if (pt?.mount === 'wall') h += field('Height (m, box centre)', input('h', o.h, 'number', 'step="0.05" min="0" max="3"'));
      if (['outlet', 'window_outlet', 'worktop_outlet', 'outdoor_outlet'].includes(o.type)) h += field('Sockets', select('sockets', [1, 2, 3, 4, 6].map((n) => `<option${(o.sockets ?? 2) === n ? ' selected' : ''}>${n}</option>`).join('')));
      if (['appliance', 'fixed'].includes(o.type)) h += field('Appliance', select('appliance', `<option value="">—</option>${opts(APPLIANCES, o.appliance)}`));
      if (o.type === 'data') h += field('Ports', input('ports', o.ports ?? 2, 'number', 'min="1" max="8"'));
      if (o.type === 'smoke') h += field('Wired (230 V)', check('wired', o.wired));
      h += field('Label', input('label', o.label));
      if (!isSwitch(o.type) && !isLowVoltage(o.type) && o.type !== 'meter') h += field('Own group name', input('circuit', o.circuit, 'text', `placeholder="${esc(t('automatic'))}"`));
      if (isSwitch(o.type)) {
        // all lights of the floor, the linked ones first, then by distance
        const on = new Set(o.controls ?? []);
        const lights = floor.points.filter((p) => isLight(p.type) || p.type === 'window_outlet')
          .sort((a, b) => (on.has(b.id) - on.has(a.id)) || dist(a, o) - dist(b, o));
        h += `<h3>${esc(t('Controls'))}</h3><p class="muted">${esc(t('Tick the lights, or Ctrl/⌘ + click a light on the drawing.'))}</p>`;
        h += lights.map((l) => `<label class="field"><span>${esc(t(POINT_TYPES[l.type].label))} · ${esc(this.roomName(floor, l.roomId))} · ${dist(l, o).toFixed(1)} m</span><input type="checkbox" data-control="${l.id}"${on.has(l.id) ? ' checked' : ''}></label>`).join('') || `<p class="muted">${esc(t('No lights on this floor.'))}</p>`;
      }
      if (isLight(o.type) || o.type === 'window_outlet') {
        const by = floor.points.filter((p) => isSwitch(p.type) && (p.controls ?? []).includes(o.id));
        h += `<h3>${esc(t('Switched by'))}</h3>` + (by.length ? `<p class="muted">${by.map((p) => `${esc(t(POINT_TYPES[p.type].label))} · ${esc(this.roomName(floor, p.roomId))}`).join('<br>')}</p>` : `<p class="muted">${esc(t('No switch yet.'))}</p>`) + `<p class="muted">${esc(t('Ctrl/⌘ + click a switch on the drawing to link or unlink it.'))}</p>`;
      }
      const c = this.app.analysis?.plan.byPoint.get(o.id);
      if (c) h += `<p class="muted">${esc(t('Group'))} ${esc(c.numberLabel)} · ${esc(t(c.label))} · ${esc(c.cable)} · ${esc(c.curve)}${c.prot}</p>`;
      h += whyBox(o, this.app.rules?.why);
    } else if (kind === 'rooms') {
      h += `<h3>${esc(o.name ?? t(ROOM_TYPES[o.type] ?? 'Room'))} ${origin}</h3>`;
      h += field('Name', input('name', o.name));
      h += field('Type', select('type', `<option value="">—</option>${opts(ROOM_TYPES, o.type)}`));
      h += `<p class="muted">${area(o.poly).toFixed(1)} m² · ${floor.points.filter((p) => p.roomId === o.id).length} ${esc(t('points'))}</p>`;
      h += `<div class="row"><button class="btn" data-act="suggestRoom">${esc(t('Suggest again for this floor'))}</button><button class="btn" data-act="elevations">${esc(t('Wall elevations'))}</button></div>`;
    } else if (kind === 'walls') {
      h += `<h3>${esc(t('Wall'))} ${origin}</h3>`;
      h += field('Thickness (m)', input('thickness', o.thickness, 'number', 'step="0.01" min="0.05" max="0.8"'));
      h += field('Exterior wall', check('exterior', o.exterior));
      h += field('Fire-separating wall (brandcellsgräns)', check('fire', o.fire));
      h += field('Length (m)', input('length', num(dist(o.a, o.b)), 'number', 'step="0.01" min="0.1"'));
      h += `<p class="muted">${esc(t('Floor plan mode: drag the wall to move it, drag a corner to reshape. A new length moves the end at the corner handle B; the walls there follow.'))}</p>`;
    } else if (kind === 'openings') {
      h += `<h3>${esc(t(o.kind === 'door' ? 'Door' : 'Window'))} ${origin}</h3>`;
      h += field('Kind', select('kind', `<option value="door"${o.kind === 'door' ? ' selected' : ''}>${esc(t('Door'))}</option><option value="window"${o.kind === 'window' ? ' selected' : ''}>${esc(t('Window'))}</option>`));
      h += field('Width (m)', input('width', o.width, 'number', 'step="0.05" min="0.4" max="5"'));
      h += field('From the wall end (m)', input('edge', num(o.t - o.width / 2), 'number', 'step="0.01" min="0"'));
      if (o.kind === 'window') h += field('Sill height (m)', input('sill', o.sill, 'number', 'step="0.05" min="0" max="2"'));
      if (o.kind === 'door') h += `<div class="row"><button class="btn" data-act="flipHinge">${esc(t('Flip hinge'))}</button><button class="btn" data-act="flipSide">${esc(t('Flip swing'))}</button></div>`;
    } else if (kind === 'fixtures') {
      h += `<h3>${esc(t(FIXTURE_TYPES[o.type]?.label ?? o.type))} ${origin}</h3>`;
      h += field('Type', select('type', opts(FIXTURE_TYPES, o.type)));
      h += field('Width (m)', input('w', o.w ?? FIXTURE_TYPES[o.type]?.w, 'number', 'step="0.05" min="0.2"'));
      h += field('Depth (m)', input('d', o.d ?? FIXTURE_TYPES[o.type]?.d, 'number', 'step="0.05" min="0.2"'));
      h += whyBox(o, this.app.rules?.why);
      h += `<div class="row"><button class="btn" data-act="rotate">${esc(t('Rotate 90°'))} (R)</button></div>`;
    } else if (kind === 'panels') {
      h += `<h3>${esc(t(o.name ?? 'Panel'))} ${origin}</h3>`;
      h += field('Renovation', select('status', `<option value="">${esc(t('New'))}</option><option value="existing"${o.status === 'existing' ? ' selected' : ''}>${esc(t('Existing, kept'))}</option><option value="remove"${o.status === 'remove' ? ' selected' : ''}>${esc(t('To be removed'))}</option>`));
      h += field('Name', input('name', o.name));
      h += field('Kind', select('kind', opts({ main: 'Consumer unit', sub: 'Sub-panel', media: 'Media cabinet' }, o.kind)));
      h += field('Height (m, centre)', input('h', o.h, 'number', 'step="0.05" min="0.3" max="2"'));
      h += whyBox(o, this.app.rules?.why);
    }
    h += `<div class="row"><button class="btn" data-act="delete">${esc(t('Delete'))} (Del)</button>${o.pinned && o.origin?.startsWith('rule:') ? `<button class="btn" data-act="unpin">${esc(t('Let suggestions replace it'))}</button>` : ''}</div>`;
    return h;
  }

  roomName(floor, id) { const r = floor.rooms.find((x) => x.id === id); return r ? (r.name ?? t(ROOM_TYPES[r.type] ?? '')) : ''; }

  toolOptions() {
    const o = this.app.toolOpts, tool = this.app.canvas.tool;
    let h = '';
    if (tool === 'wall') {
      h += `<h3>${esc(t('Wall tool'))}</h3><p class="muted">${esc(t('Click to place corners; double-click or Enter ends the wall, Esc cancels. Corners snap to 5 cm, to wall ends and to 0°/90°.'))}</p>`;
      h += field('Thickness (m)', `<input data-opt="wallThickness" type="number" step="0.01" value="${o.wallThickness}">`);
      h += field('Exterior wall', `<input data-opt="exterior" type="checkbox"${o.exterior ? ' checked' : ''}>`);
    } else if (tool === 'door' || tool === 'window') {
      h += `<h3>${esc(t(tool === 'door' ? 'Door tool' : 'Window tool'))}</h3><p class="muted">${esc(t('Click on a wall.'))}</p>`;
      h += field('Width (m)', `<input data-opt="${tool}Width" type="number" step="0.05" value="${o[`${tool}Width`]}">`);
    } else if (tool === 'room') {
      h += `<h3>${esc(t('Room tool'))}</h3><p class="muted">${esc(t('Click inside closed walls to make a room. Shift + drag draws a rectangular room.'))}</p>`;
    } else if (tool.startsWith('point:') || tool === 'points') {
      h += `<h3>${esc(t('Place a point'))}</h3>${field('Type', `<select data-opt="pointType">${opts(POINT_TYPES, this.app.canvas.toolArg)}</select>`)}<p class="muted">${esc(t('Wall points snap to the nearest wall face.'))}</p>`;
    } else if (tool.startsWith('fixture:')) {
      h += `<h3>${esc(t('Place furniture or an appliance'))}</h3>${field('Type', `<select data-opt="fixtureType">${opts(FIXTURE_TYPES, this.app.canvas.toolArg)}</select>`)}<p class="muted">${esc(t('Suggestions use furniture: beds get outlets on both sides, the TV place six, the hob its own group.'))}</p>`;
    } else if (tool.startsWith('panel:')) {
      h += `<h3>${esc(t('Place a panel'))}</h3>${field('Kind', `<select data-opt="panelKind">${opts({ main: 'Consumer unit', sub: 'Sub-panel', media: 'Media cabinet' }, this.app.canvas.toolArg)}</select>`)}`;
    } else if (tool === 'calibrate') {
      h += `<h3>${esc(t('Calibrate the scale'))}</h3><p class="muted">${esc(t('Click the two ends of a known length (a dimension line or a wall), then enter the real length.'))}</p>`;
    }
    return h;
  }

  /** Site mode: how far the work is, per step and per room. */
  progressSummary() {
    const st = this.store, f = st.floor;
    const pts = f.points.filter((p) => p.status !== 'existing' && p.status !== 'remove');
    const count = (list) => Object.fromEntries(PROGRESS_ORDER.map((k) => [k, list.filter((p) => (p.progress ?? 'none') === k).length]));
    const all = count(pts);
    const pct = pts.length ? Math.round(pts.reduce((t, p) => t + PROGRESS_ORDER.indexOf(p.progress ?? 'none'), 0) / (pts.length * 3) * 100) : 0;
    let h = `<h3>${esc(t('Progress on site'))} · ${pct} %</h3><div class="progressbar"><span style="width:${pct}%"></span></div><table class="mini">`;
    for (const k of PROGRESS_ORDER) h += `<tr><td><span class="dot" style="background:${PROGRESS[k].colour}"></span> ${esc(t(PROGRESS[k].label))}</td><td class="num">${all[k]}</td></tr>`;
    h += `</table><table class="mini"><thead><tr><th>${esc(t('Room'))}</th>${PROGRESS_ORDER.slice(1).map((k) => `<th><span class="dot" style="background:${PROGRESS[k].colour}"></span></th>`).join('')}<th>${esc(t('points'))}</th></tr></thead><tbody>`;
    for (const r of f.rooms) {
      const list = pts.filter((p) => p.roomId === r.id);
      if (!list.length) continue;
      const c = count(list);
      h += `<tr><td>${esc(r.name ?? t(ROOM_TYPES[r.type] ?? ''))}</td>${PROGRESS_ORDER.slice(1).map((k) => `<td class="num">${c[k] || ''}</td>`).join('')}<td class="num">${list.length}</td></tr>`;
    }
    return h + `</tbody></table><p class="muted">${esc(t('Click a point to mark the next step: box and conduit → cable pulled → connected and tested. Click a room for its wall elevations.'))}</p>`;
  }

  floorSummary() {
    const st = this.store, f = st.floor, an = this.app.analysis;
    let h = `<h3>${esc(t(st.building.name))} · ${esc(t(f.name))}</h3>`;
    const A = f.rooms.reduce((s, r) => s + area(r.poly), 0);
    h += `<p class="muted">${f.rooms.length} ${esc(t('rooms'))} · ${A.toFixed(0)} m² · ${f.points.length} ${esc(t('points'))}</p>`;
    if (!f.walls.length && !f.rooms.length) {
      h += `<p>${esc(t('Start by importing a floor plan, drawing walls, or using a template (New).'))}</p><div class="row"><button class="btn primary" data-act="import">${esc(t('Import floor plan'))}</button><button class="btn" data-act="new">${esc(t('Templates'))}</button></div>`;
    } else if (!f.points.length) {
      h += `<p>${esc(t('Check the room names and types, then press Suggest.'))}</p><div class="row"><button class="btn primary" data-act="suggest">${esc(t('Suggest'))}</button></div>`;
    }
    h += `<table><thead><tr><th>${esc(t('Room'))}</th><th>${esc(t('Type'))}</th><th class="num">m²</th><th class="num">${esc(t('Points'))}</th></tr></thead><tbody>`;
    for (const r of f.rooms) h += `<tr data-select="${r.id}"><td>${esc(r.name ?? '')}</td><td>${esc(t(ROOM_TYPES[r.type] ?? r.type ?? '?'))}</td><td class="num">${area(r.poly).toFixed(1)}</td><td class="num">${f.points.filter((p) => p.roomId === r.id).length}</td></tr>`;
    h += '</tbody></table>';
    if (an?.load) h += `<p class="muted">${esc(t('Load estimate'))}: ${an.load.worst} A ${esc(t('on the busiest phase'))} · ${esc(t('main fuse'))} ${an.load.mainFuse} A</p>`;
    h += `<p class="muted">${esc(t('Tips: drag points to move them (they stay where you put them); Del deletes; R rotates furniture; scroll to zoom; drag the background or hold Space to pan.'))}</p>`;
    return h;
  }

  // --- checks --------------------------------------------------------------------------------------------
  checks() {
    const an = this.app.analysis;
    if (!an) return '';
    const order = { error: 0, warn: 1, info: 2 };
    const ms = an.checks.slice().sort((a, b) => order[a.level] - order[b.level]);
    return `<p class="muted">${esc(t('Checked against the rules below. Click a message to select the objects.'))}</p>` +
      ms.map((m, i) => `<div class="msg ${m.level}" data-msg="${i}" data-ids="${esc(m.ids.join(','))}">${esc(messageText(m, t))}${m.source ? `<small>${esc(m.source)}</small>` : ''}</div>`).join('');
  }

  // --- groups --------------------------------------------------------------------------------------------
  groups() {
    const an = this.app.analysis;
    if (!an) return '';
    const rows = scheduleRows(this.store.project, an, t);
    let h = `<div class="row"><button class="btn" data-act="csvSchedule">CSV</button><button class="btn" data-act="csvPull">${esc(t('Pull list'))} CSV</button>${this.app.focusRun ? `<button class="btn" data-act="clearFocus">${esc(t('Show all routes'))}</button>` : ''}${this.app.focusRun && [...(this.app.analysis?.runs.circuits.get(this.app.focusRun)?.segments ?? []), ...(this.app.analysis?.runs.circuits.get(this.app.focusRun)?.switchSegs ?? [])].some((x) => x.edited) ? `<button class="btn" data-act="resetRoutes">${esc(t('Back to the suggested route'))}</button>` : ''}<span class="muted">${esc(t('Click a group to see its route and points; change protection, RCD or cable below.'))}</span></div>`;
    h += `<div class="bomwrap" tabindex="0">${scheduleHTML(rows, t)}</div>`;
    const key = this.selGroup;
    const c = key && an.plan.boards.flatMap((b) => b.circuits).find((x) => x.key === key);
    if (c) {
      const ov = this.store.project.overrides[key] ?? {};
      h += `<h3>${esc(t('Group'))} ${esc(c.numberLabel)}: ${esc(t(c.label))}</h3>`;
      h += field('Label', `<input data-ov="label" value="${esc(ov.label ?? '')}" placeholder="${esc(t(c.label))}">`);
      h += field('Protection (A)', `<select data-ov="prot"><option value="">${esc(t('automatic'))} (${c.prot})</option>${RATINGS.map((a) => `<option${ov.prot === a ? ' selected' : ''}>${a}</option>`).join('')}</select>`);
      h += field('Trip curve', `<select data-ov="curve"><option value="">${esc(t('automatic'))} (${c.curve})</option>${['B', 'C'].map((a) => `<option${ov.curve === a ? ' selected' : ''}>${a}</option>`).join('')}</select>`);
      h += field('Cable', `<select data-ov="cable"><option value="">${esc(t('automatic'))} (${c.cable})</option>${['3G1.5', '3G2.5', '3G6', '5G1.5', '5G2.5', '5G6', '5G10', '5G16'].map((a) => `<option${ov.cable === a ? ' selected' : ''}>${a}</option>`).join('')}</select>`);
      const board = an.plan.boards.find((b) => b.circuits.includes(c));
      h += field('RCD', this.rcdSelect(board, c));
      if (c.poles !== 3 && board.phases !== 1) h += field('Phase', this.phaseSelect(c));
      h += `<h3>${esc(t('Pull list'))}</h3><div class="bomwrap" tabindex="0">${pullHTML(pullRows(this.store.project, an, t), t, { key: c.key })}</div>`;
      h += `<p class="muted">${esc(t('Group keys follow the rooms; if you change the rooms or the grouping, check overrides again.'))}</p>`;
    }
    h += `<h3>${esc(t('Cable list'))}</h3>${cableHTML(cableRows(an, t), t)}`;
    return h;
  }

  // --- panel ---------------------------------------------------------------------------------------------
  rcdSelect(board, c, key = '') {
    const ov = c.override ?? {};
    const k = key ? ` data-key="${esc(key)}"` : '';
    const o = (v, label) => `<option value="${v}"${(ov.rcd ?? '') === v ? ' selected' : ''}>${esc(label)}</option>`;
    return `<select data-ov="rcd"${k} aria-label="${esc(t('RCD'))}">${o('', `${c.rcd ?? '—'} · ${t('auto')}`)}${board.rcds.map((r) => o(r.id, r.id)).join('')}${o(`JFB${board.rcds.length + 1}`, `JFB${board.rcds.length + 1} (${t('new')})`)}${o('RCBO', t('RCBO (own RCD)'))}${o('none', t('none'))}</select>`;
  }

  phaseSelect(c, key = '') {
    const ov = c.override ?? {};
    const k = key ? ` data-key="${esc(key)}"` : '';
    return `<select data-ov="phase"${k} aria-label="${esc(t('Phase'))}"><option value="">${esc(c.phase ?? '')} · ${esc(t('auto'))}</option>${['L1', 'L2', 'L3'].map((p) => `<option${ov.phase === p ? ' selected' : ''}>${p}</option>`).join('')}</select>`;
  }

  panel() {
    const an = this.app.analysis;
    if (!an) return '';
    if (!an.plan.boards.length) return `<p>${esc(t('No consumer unit yet: press Suggest or place one with the panel tool.'))}</p>`;
    const project = this.store.project;
    const rows = scheduleRows(project, an, t);
    let h = `<p class="muted">${esc(t('Arrange the consumer unit: move groups between RCDs, give a group its own RCBO, fix its phase or change the order. Your choices are kept when you suggest again.'))}</p>`;
    for (const b of an.plan.boards) {
      const P = b.panel;
      h += `<h3>${esc(t(P.name ?? 'Consumer unit'))} (${boardShort(an.plan, b)}) · ${b.phases === 1 ? '1~ 230 V' : '3~ 400 V'}</h3>`;
      // board settings
      h += `<div class="grid2">`;
      h += field('RCDs (jordfelsbrytare)', `<select data-board="${P.id}" data-bprop="rcdCount"><option value="">${esc(t('automatic'))} (${b.rcdsAuto})</option>${[1, 2, 3, 4, 5, 6].map((n) => `<option${P.rcdCount === n ? ' selected' : ''}>${n}</option>`).join('')}</select>`);
      h += field('Size (modules)', `<select data-board="${P.id}" data-bprop="modules"><option value="">${esc(t('automatic'))} (${b.sizeAuto})</option>${[12, 18, 24, 36, 48, 54, 72, 96].filter((n) => n >= b.modulesUsed).map((n) => `<option${P.modules === n ? ' selected' : ''}>${n}</option>`).join('')}</select>`);
      h += `</div><p class="muted">${b.modulesUsed} ${esc(t('modules used'))} · ${b.size - b.modulesUsed} ${esc(t('free'))}</p>`;
      if (P.kind === 'sub' && b.fedBy) h += this.feedForm(b);
      // groups per block
      const names = [...b.rcds.map((r) => `${r.id} ${r.rating} A 30 mA`), t('RCBO (own RCD)'), t('Other')];
      h += `<table class="arrange"><thead><tr><th>${esc(t('Group'))}</th><th>${esc(t('Purpose'))}</th><th>${esc(t('RCD'))}</th><th>${esc(t('Phase'))}</th><th>A</th><th></th></tr></thead><tbody>`;
      b.blocks.forEach((blk, bi) => {
        if (!blk.length) return;
        h += `<tr class="group"><th colspan="6">${esc(names[bi] ?? '')}</th></tr>`;
        blk.forEach((c, i) => {
          const fixedPhase = c.poles === 3 || b.phases === 1;
          h += `<tr data-key="${esc(c.key)}"><td>${esc(c.numberLabel)}</td><td>${esc(t(c.label))}<br><small class="muted">${esc((c.rooms ?? []).join(', '))}</small></td>`;
          h += `<td>${c.kind === 'feed' ? esc(c.rcd) : this.rcdSelect(b, c, c.key)}</td>`;
          h += `<td>${fixedPhase || c.kind === 'feed' ? esc(c.phase ?? '') : this.phaseSelect(c, c.key)}</td>`;
          h += `<td>${c.kind === 'feed' ? c.prot : `<select data-ov="prot" data-key="${esc(c.key)}" aria-label="${esc(t('Protection (A)'))}">${RATINGS.map((a) => `<option${c.prot === a ? ' selected' : ''}>${a}</option>`).join('')}</select>`}</td>`;
          h += `<td class="nowrap"><button class="mini" data-act="moveGroup" data-dir="-1" data-key="${esc(c.key)}"${i === 0 ? ' disabled' : ''} aria-label="${esc(t('Move up'))}">▲</button><button class="mini" data-act="moveGroup" data-dir="1" data-key="${esc(c.key)}"${i === blk.length - 1 ? ' disabled' : ''} aria-label="${esc(t('Move down'))}">▼</button></td></tr>`;
        });
      });
      h += `</tbody></table>`;
      h += `<div class="panelsvg">${panelLayoutSVG(an.plan, b, t)}</div>`;
      h += `<div class="row"><button class="btn" data-act="csvDevices" data-board="${P.id}" title="${esc(t('The devices in rail order, to enter in a manufacturer configurator (Hager Ready, Schneider eDesign, ABB) or to order'))}">${esc(t('Device list'))} CSV</button></div>`;
      h += `<details><summary>${esc(t('Single-line diagram'))}</summary><div class="panelsvg" tabindex="0" style="overflow-x:auto">${singleLineSVG(project, an.plan, b, t)}</div></details>`;
    }
    h += `<div class="row"><button class="btn" data-act="resetPanel">${esc(t('Back to the suggested arrangement'))}</button></div>`;
    h += `<h3>${esc(t('Label for the door'))}</h3>${doorLabelHTML(rows, t)}`;
    return h;
  }

  /** The feed to a sub-panel: phases, breaker, cable and RCD in the main panel. */
  feedForm(b) {
    const bld = b.building, f = bld.feed ?? {}, fs = b.fedBy.feed;
    const s = this.store.project.settings;
    const o = (v, cur, label) => `<option value="${v}"${String(cur ?? '') === String(v) ? ' selected' : ''}>${esc(label)}</option>`;
    let h = `<h4>${esc(t('Feed from the main panel'))}</h4><div class="grid2">`;
    h += field('Phases', `<select data-feed="${bld.id}" data-fprop="phases"${s.phases === 1 ? ' disabled' : ''}>${o('', f.phases, `${t('automatic')} (${fs.phases})`)}${o(1, f.phases, '1 (230 V)')}${o(3, f.phases, '3 (400 V)')}</select>`);
    h += field('Breaker in the main panel (A)', `<select data-feed="${bld.id}" data-fprop="prot">${o('', f.prot, `${t('automatic')} (${fs.prot})`)}${RATINGS.map((a) => o(a, f.prot, `${a}${a >= s.mainFuse ? ` (≥ ${t('main fuse')})` : ''}`)).join('')}</select>`);
    h += field('Cable', `<select data-feed="${bld.id}" data-fprop="cable">${o('', f.cable, `${t('automatic')} (${fs.cable})`)}${(fs.phases === 3 ? ['5G6', '5G10', '5G16'] : ['3G6', '3G10']).map((c) => o(c, f.cable, c)).join('')}</select>`);
    h += field('RCD in the main panel', `<select data-feed="${bld.id}" data-fprop="rcd">${o('', f.rcd, `${t('automatic')} (${t(s.earthing === 'TT' ? '300 mA type S (selective)' : 'none (30 mA in the sub-panel)')})`)}${o('none', f.rcd, t('none (30 mA in the sub-panel)'))}${o('rcd300s', f.rcd, t('300 mA type S (selective)'))}${o('rcd30', f.rcd, t('30 mA (not selective)'))}</select>`);
    h += `</div><p class="muted">${esc(t('Ground cable'))}: ${esc(fs.ground)}. ${esc(t('The sub-panel has its own main switch and 30 mA RCDs. A 300 mA type S RCD in the main panel is allowed as extra fire protection; it does not replace the 30 mA RCDs.'))}</p>`;
    return h;
  }

  // --- shopping list -------------------------------------------------------------------------------------
  bom() {
    const an = this.app.analysis;
    if (!an) return '';
    const sum = bomSummary(an.bom), kr = (v) => `${Math.round(v).toLocaleString('sv-SE')} kr`;
    const top = `<div class="costsum"><div><span class="muted">${esc(t('Material, cheapest store per item'))}</span><b>${kr(sum.sum)}</b>${sum.missing ? `<span class="verify">+ ${sum.missing} ${esc(t('without price'))}</span>` : ''}</div>`
      + (an.labour ? `<div><span class="muted">${esc(t('Electrician (estimate, after ROT)'))}</span><b>${kr(an.labour.all.net)}</b><span class="muted">${esc(t('if you do the preparation'))}: ${kr(an.labour.electrician.net)}</span></div>` : '') + '</div>';
    return top + `<div class="row"><select data-bommode aria-label="${esc(t('Prices'))}"><option value="store"${this.bomMode === 'store' ? ' selected' : ''}>${esc(t('Per store'))}</option><option value="cheapest"${this.bomMode === 'cheapest' ? ' selected' : ''}>${esc(t('Cheapest per item'))}</option></select><button class="btn" data-act="csvBom">CSV</button><button class="btn" data-act="csvWholesale" title="${esc(t('Order list with E-numbers for an electrical wholesaler'))}">${esc(t('Wholesaler (E-nr)'))} CSV</button></div><div class="bomwrap" tabindex="0">${bomHTML(an.bom, this.app.rules.catalog, t, { mode: this.bomMode, swedish: language() === 'sv' })}</div><h3>${esc(t('Labour estimate'))}</h3><div class="bomwrap" tabindex="0">${labourHTML(an.labour, t)}</div>`;
  }

  // --- events --------------------------------------------------------------------------------------------
  onChange(e) {
    const el = e.target;
    const st = this.store;
    if (el.dataset.opt) {
      const v = el.type === 'checkbox' ? el.checked : el.type === 'number' ? parseFloat(el.value) : el.value;
      if (el.dataset.opt === 'pointType') return this.app.canvas.setTool('point:', v);
      if (el.dataset.opt === 'fixtureType') return this.app.canvas.setTool('fixture:', v);
      if (el.dataset.opt === 'panelKind') return this.app.canvas.setTool('panel:', v);
      this.app.toolOpts[el.dataset.opt] = v;
      return;
    }
    if (el.dataset.bommode != null) { this.bomMode = el.value; this.render(); return; }
    if (el.dataset.board) {
      st.commit((p) => {
        const P = p.buildings.flatMap((b) => b.floors.flatMap((f) => f.panels)).find((x) => x.id === el.dataset.board);
        if (!P) return;
        if (el.value === '') delete P[el.dataset.bprop]; else P[el.dataset.bprop] = parseInt(el.value, 10);
      });
      return;
    }
    if (el.dataset.feed) {
      st.commit((p) => {
        const bld = p.buildings.find((b) => b.id === el.dataset.feed);
        if (!bld) return;
        const f = (bld.feed ??= {});
        const k = el.dataset.fprop;
        const v = el.value === '' ? null : ['phases', 'prot'].includes(k) ? parseInt(el.value, 10) : el.value;
        if (v == null) delete f[k]; else f[k] = v;
        // a cable for the other number of phases does not fit any more
        if (k === 'phases') delete f.cable;
        if (!Object.keys(f).length) delete bld.feed;
      });
      return;
    }
    if (el.dataset.ov) {
      const key = el.dataset.key ?? this.selGroup;
      st.commit((p) => {
        const ov = (p.overrides[key] ??= {});
        const k = el.dataset.ov;
        const v = el.value === '' ? null : k === 'prot' ? parseInt(el.value, 10) : el.value;
        if (v == null) delete ov[k]; else ov[k] = v;
        if (!Object.keys(ov).length) delete p.overrides[key];
      });
      return;
    }
    if (el.dataset.control) {
      const id = [...st.selected][0];
      st.commit(() => {
        const o = st.find(id).obj;
        const set = new Set(o.controls ?? []);
        if (el.checked) set.add(el.dataset.control); else set.delete(el.dataset.control);
        o.controls = [...set];
        pin(o);
      });
      return;
    }
    if (el.dataset.prop) {
      const id = [...st.selected][0];
      const prop = el.dataset.prop;
      let v = el.type === 'checkbox' ? el.checked : el.type === 'number' ? parseFloat(el.value) : el.value;
      if (prop === 'sockets') v = parseInt(v, 10);
      if (v === '' && ['circuit', 'label', 'name', 'appliance', 'type', 'status'].includes(prop)) v = null;
      st.commit(() => {
        const fd = st.find(id);
        if (!fd) return;
        const o = fd.obj;
        if (fd.kind === 'walls' && prop === 'length') { if (v > 0.1) setWallLength(fd.floor, o, v); return; }
        if (fd.kind === 'openings' && prop === 'edge') { if (v >= 0) o.t = Math.round((v + o.width / 2) * 1000) / 1000; pin(o); return; }
        if (v == null) delete o[prop]; else o[prop] = v;
        if (fd.kind === 'points' && prop === 'type') { const pt = POINT_TYPES[v]; if (pt?.mount === 'wall' && o.h == null) o.h = pt.h; if (pt?.mount === 'ceiling') o.h = null; }
        pin(o);
      });
    }
  }

  /** Swap a group with its neighbour in its block (RCD) and keep that order. */
  moveGroup(key, dir) {
    const an = this.app.analysis;
    for (const b of an.plan.boards) for (const blk of b.blocks) {
      const i = blk.findIndex((c) => c.key === key);
      if (i < 0 || !blk[i + dir]) continue;
      const order = blk.map((c) => c.key);
      [order[i], order[i + dir]] = [order[i + dir], order[i]];
      this.store.commit((p) => { order.forEach((k, n) => { (p.overrides[k] ??= {}).order = n; }); });
      return;
    }
  }

  onClick(e) {
    const st = this.store;
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act) {
      const ids = [...st.selected];
      if (act === 'delete') { this.app.deleteSelected(); return; }
      if (act === 'unpin') { st.commit(() => { for (const id of ids) { const o = st.find(id)?.obj; if (o) delete o.pinned; } }); return; }
      if (act === 'rotate') { st.commit(() => { const o = st.find(ids[0]).obj; o.rot = ((o.rot ?? 90) + 90) % 360; pin(o); }); return; }
      if (act === 'flipHinge' || act === 'flipSide') {
        st.commit(() => { const o = st.find(ids[0]).obj; o.swing ??= { hinge: 'a', side: 1 }; if (act === 'flipHinge') o.swing.hinge = o.swing.hinge === 'a' ? 'b' : 'a'; else o.swing.side = -(o.swing.side ?? 1); pin(o); });
        return;
      }
      if (act === 'suggestRoom' || act === 'suggest') { this.app.suggest(); return; }
      if (act === 'moveGroup') { this.moveGroup(e.target.closest('[data-key]').dataset.key, parseInt(e.target.closest('[data-dir]').dataset.dir, 10)); return; }
      if (act === 'clearFocus') { this.selGroup = null; this.app.showRun(null); return; }
      if (act === 'csvPull') { this.app.download(`${this.app.fileName(st.project.name, 'Pull list')}.csv`, '﻿' + pullCSV(pullRows(st.project, this.app.analysis, t), t), 'text/csv'); return; }
      if (act === 'showRun') { this.app.showRun(e.target.closest('[data-key]').dataset.key); return; }
      if (act === 'resetPanel') {
        st.commit((p) => {
          for (const o of Object.values(p.overrides)) { delete o.rcd; delete o.phase; delete o.order; }
          for (const k of Object.keys(p.overrides)) if (!Object.keys(p.overrides[k]).length) delete p.overrides[k];
          for (const b of p.buildings) for (const f of b.floors) for (const P of f.panels) { delete P.rcdCount; delete P.modules; }
        });
        return;
      }
      if (act === 'import') { this.app.importFile(); return; }
      if (act === 'new') { this.app.newDialog(); return; }
      if (act === 'csvSchedule') { this.app.download(`${this.app.fileName(st.project.name, 'Group schedule')}.csv`, '﻿' + scheduleCSV(scheduleRows(st.project, this.app.analysis, t), t), 'text/csv'); return; }
      if (act === 'elevations') { this.app.elevations(ids[0]); return; }
      if (act === 'resetRoutes') {
        const r = this.app.analysis?.runs.circuits.get(this.app.focusRun);
        if (r) st.commit((p) => { for (const b of p.buildings) for (const f of b.floors) if (f.routes) { for (const sg of r.segments) if (f.id === sg.floorId) delete f.routes[`${sg.from}>${sg.to}`]; for (const sg of r.switchSegs ?? []) if (f.id === sg.floorId) delete f.routes[`s:${sg.from}>${sg.to}`]; } });
        return;
      }
      if (act === 'csvDevices') {
        const b = this.app.analysis.plan.boards.find((x) => x.panel.id === e.target.closest('[data-board]').dataset.board);
        if (b) this.app.download(`${this.app.fileName(st.project.name, b.panel.name ?? 'Consumer unit', 'Device list')}.csv`, '\ufeff' + deviceCSV(deviceRows(st.project, this.app.analysis.plan, b, t), t), 'text/csv');
        return;
      }
      if (act === 'csvWholesale') { this.app.download(`${this.app.fileName(st.project.name, 'Wholesaler (E-nr)')}.csv`, '\ufeff' + wholesaleCSV(this.app.analysis.bom, this.app.rules.catalog, t), 'text/csv'); return; }
      if (act === 'csvBom') { this.app.download(`${this.app.fileName(st.project.name, 'Shopping list')}.csv`, '﻿' + bomCSV(this.app.analysis.bom, this.app.rules.catalog, t), 'text/csv'); return; }
    }
    const sel = e.target.closest('[data-select]');
    if (sel) { st.select(sel.dataset.select); return; }
    const msg = e.target.closest('[data-ids]');
    if (msg) { const ids = msg.dataset.ids.split(',').filter(Boolean); if (ids.length) this.app.focusIds(ids); return; }
    const row = e.target.closest('tr[data-key]');
    if (row && this.tab === 'groups') {
      this.selGroup = row.dataset.key;
      this.app.showRun(this.selGroup);
    }
  }
}

/** The explanation of a suggestion: why it is there and where the rule comes from. */
export function whyBox(o, table) {
  const e = explain(o.origin, table);
  if (!e) {
    const from = { user: 'Added by you.', template: 'From the template.', import: 'Found in the imported plan.' }[o.origin];
    return from ? `<p class="muted">${esc(t(from))}</p>` : '';
  }
  const src = e.source === 'practice' ? t('Swedish practice (not a standard)') : e.source;
  return `<div class="why"><b>${esc(t('Why here'))}</b><br>${esc(t(e.text))}<div class="src">${esc(t('Source'))}: ${esc(src)}${e.verify ? ` · ${esc(t('to verify against the standard'))}` : ''}${o.pinned ? ` · ${esc(t('edited by you'))}` : ''}</div></div>`;
}

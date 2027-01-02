// The side panel: properties of the selection, checks, groups, consumer unit and shopping list.
import { POINT_TYPES, FIXTURE_TYPES, ROOM_TYPES, APPLIANCES, isSwitch, isSwitched, canSwitch, isLight, isLowVoltage } from '../core/types.js';
import { area, dist } from '../core/geom.js';
import { scheduleRows, scheduleHTML, scheduleCSV, doorLabelHTML, cableRows, cableHTML, pullRows, pullHTML, pullCSV } from '../output/schedule.js';
import { panelLayoutSVG, singleLineSVG, deviceRows, deviceCSV } from '../output/panel.js';
import { bomHTML, bomCSV, wholesaleCSV, labourHTML, bomSummary } from '../output/bomview.js';
import { messageText } from '../output/report.js';
import { boardShort, roomText, PROGRESS, PROGRESS_ORDER } from '../output/drawing.js';
import { RATINGS } from '../analysis/circuits.js';
import { MARKS, ZERO, META, setMeasured, setMeta, dropMeasured } from '../analysis/measure.js';
import { TESTS, MARK, VISUAL_ITEMS, measuredSummary, rcdName, rcdKind, lostText, valueText } from '../output/documents.js';
import { pin, setWallLength, roomAtPoint } from './edit.js';
import { positionOf, placeAt, nameOf, objectsByRoom } from './position.js';
import { pointSymbol } from '../output/symbols.js';
import { openingCentre, wallInfo } from '../suggest/roomgeo.js';
import { explain } from '../core/why.js';
import { allowRemoved } from '../core/removed.js';
import { glyph } from './glyphs.js';
import { lightOf } from '../analysis/light.js';
import { bendWall, bowOf } from './curve.js';
import { noteBox, notesTab, notesClick, NOTE_ACTS } from './notes.js';
import { t, language, linkLabels } from './i18n.js';
import { runColour } from '../output/drawing.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const opts = (map, cur, label = (v) => v.label ?? v) => Object.entries(map).map(([k, v]) => `<option value="${k}"${k === cur ? ' selected' : ''}>${esc(t(label(v)))}</option>`).join('');
const num = (v, d = 2) => (v == null ? '' : Math.round(v * 10 ** d) / 10 ** d);

/** What a control in the panel stands for, to find it again after the panel was drawn again. */
const sameControl = (x) => x.tagName + JSON.stringify(x.dataset) + (x.name ?? '');

function field(label, html) { return `<div class="field"><label>${esc(t(label))}</label>${html}</div>`; }
const input = (prop, v, type = 'text', extra = '') => `<input data-prop="${prop}" type="${type}" value="${esc(v ?? '')}" ${extra}>`;
const check = (prop, v) => `<input data-prop="${prop}" type="checkbox"${v ? ' checked' : ''}>`;
const OUTLETS = ['outlet', 'window_outlet', 'worktop_outlet', 'outdoor_outlet'];
const select = (prop, html) => `<select data-prop="${prop}">${html}</select>`;

export class SidePanel {
  constructor(el, tabs, store, app) {
    Object.assign(this, { el, tabs, store, app });
    this.tab = 'props';
    this.bomMode = 'store';
    this.query = '';
    this.open = new Set(); // the foldable parts that are open, by data-fold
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
    // the group under the pointer in the list stands out on the drawing
    el.addEventListener('pointerover', (e) => { if (this.tab === 'groups' && e.pointerType !== 'touch') this.app.canvas.hint(e.target.closest('.listrow[data-key]')?.dataset.key ?? null); });
    el.addEventListener('pointerleave', () => this.app.canvas.hint(null));
    el.addEventListener('input', (e) => { if (e.target.dataset.search != null) { this.query = e.target.value; this.filter(); } });
    el.addEventListener('toggle', (e) => {
      const k = e.target.dataset?.fold;
      if (k && !this.query) { if (e.target.open) this.open.add(k); else this.open.delete(k); }
    }, true);
    el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); this.app.canvas.svg.focus(); } });
  }

  show(tab) {
    this.tab = tab;
    for (const x of this.tabs.querySelectorAll('[data-tab]')) {
      const on = x.dataset.tab === tab;
      x.classList.toggle('on', on);
      x.setAttribute('aria-selected', on);
      x.tabIndex = on ? 0 : -1;
      if (on) this.tabs.scrollLeft = x.offsetLeft - this.tabs.offsetLeft - 40; // on a phone the tabs scroll sideways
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
    const fn = { props: () => this.props(), checks: () => this.checks(), groups: () => this.groups(), panel: () => this.panel(), bom: () => this.bom(), notes: () => notesTab(this) }[this.tab];
    // keep focus and scroll position when the same tab is drawn again
    const top = this.el.scrollTop, had = document.activeElement;
    const key = this.el.contains(had) && had !== this.el ? sameControl(had) : null;
    // on a small screen the footer with the legal note gives its place to the drawing; the note stands here then
    this.el.innerHTML = `${fn()}<p class="legal">${esc(t('Planning basis: fixed installation work must be done by a registered electrical installation company (Elsäkerhetslagen 2016:732). The electrician decides.'))}</p>`;
    linkLabels(this.el);
    this.filter();
    this.el.scrollTop = top;
    if (key) [...this.el.querySelectorAll(had.tagName)].find((x) => sameControl(x) === key)?.focus({ preventScroll: true });
    const tc = this.tabs.querySelector('[data-tab=checks]');
    const an = this.app.analysis;
    if (an && tc) {
      const e = an.checks.filter((m) => m.level === 'error').length, w = an.checks.filter((m) => m.level === 'warn').length;
      const open = (this.store.project.comments ?? []).filter((c) => !c.done).length, tn = this.tabs.querySelector('[data-tab=notes]');
      tn.title = t('Notes');
      tn.innerHTML = `${glyph('notes')}<span class="sr">${esc(t('Notes'))}</span>${open ? ` <span class="badge">${open}</span>` : ''}`;
      tc.innerHTML = `${esc(t('Checks'))}${e ? ` <span class="badge error">${e}</span>` : w ? ` <span class="badge warn">${w}</span>` : ''}`;
    }
  }

  /** Focus the first field of the object (after Enter on the drawing). */
  focusFirst() { this.el.querySelector('.field input, .field select')?.focus(); }

  /** A part that starts closed; it stays open once opened. now: what is set in it, shown while it is closed. */
  fold(key, title, html, now = '') {
    return `<details class="more" data-fold="${esc(key)}"${this.open.has(key) ? ' open' : ''}><summary>${esc(title)}${now ? ` <span class="muted">${esc(now)}</span>` : ''}</summary>${html}</details>`;
  }

  /** What light a room needs, and what the lamps give that have their lumens filled in. */
  light(floor, room) {
    const l = lightOf(floor, room, this.app.rules);
    if (!l) return '';
    const lines = [t('Usual here: {low} to {high} lux, so about {a} to {b} lumens in total.', { low: l.lux[0], high: l.lux[1], a: l.lumens[0], b: l.lumens[1] }),
      l.known ? t('{n} of {m} lamps have their lumens filled in: {lm} lumens, about {lux} lux on average.', { n: l.known, m: l.lamps, lm: l.planned, lux: l.gives }) : t('Choose a lamp and fill in its lumens (on the package) to see what it gives.')];
    return `<h3>${esc(t('Light'))}</h3><p>${lines.map(esc).join('<br>')}</p><p class="muted">${esc(t('Guidance, not a requirement: an average, not how the light is spread.'))}</p>`;
  }

  // --- where an object is ----------------------------------------------------------------------------------
  /** "From the left corner (m)": what the distance to end a or b of an axis is measured from. */
  fromLabel(x, end) {
    const side = x.ends[end === 'a' ? 0 : 1];
    if (x.normal) return { left: t('From the left corner (m)'), right: t('From the right corner (m)'), top: t('From the upper corner (m)'), bottom: t('From the lower corner (m)') }[side];
    return { left: t('From the left (m)'), right: t('From the right (m)'), top: t('From the top (m)'), bottom: t('From the bottom (m)') }[side];
  }

  /** The distance to the nearest corner (or wall) as a field, with the distance to the other side next to it. */
  position(floor, kind, o) {
    return positionOf(floor, kind, o).map((x, i) => {
      const other = x.near === 'a' ? 'b' : 'a';
      return `<div class="field"><label>${esc(this.fromLabel(x, x.near))}</label><span class="pair"><input data-pos="${i}" name="${x.near}" type="number" step="0.01" min="0" value="${x[x.near].toFixed(2)}"><span class="muted">${esc(this.fromLabel(x, other))}: ${x[other].toFixed(2)}</span></span></div>`;
    }).join('');
  }

  /** The title of the object: its picture, what it is, where it is and its id. */
  title(floor, kind, o, origin) {
    const n = nameOf(floor, kind, o, t), pt = kind === 'points' ? POINT_TYPES[o.type] : null;
    const pic = pt ? `<svg class="pic" viewBox="-0.45 -0.15 0.9 0.75" aria-hidden="true">${pointSymbol({ x: 0, y: pt.mount === 'wall' ? 0 : 0.25, h: pt.mount === 'wall' ? 1 : null, angle: 90, sockets: o.sockets ?? pt.sockets }, pt.sym)}</svg>` : '';
    return `<button class="btn back" data-act="list">‹ ${esc(t('All objects'))}</button><div class="title">${pic}<div><h3 tabindex="-1">${esc(n.what)}</h3><p class="muted">${esc(n.where)}${n.where ? ' · ' : ''}<span class="oid">${esc(o.id)}</span> ${origin}</p></div></div>`;
  }

  /** The four ways a door can open, as pictures in the direction of the wall. */
  doorSwing(floor, o) {
    const w = floor.walls.find((x) => x.id === o.wallId), c = openingCentre(floor, o);
    if (!w || !c || o.width >= 1.6) return '';
    const { dir } = wallInfo(w), ends = positionOf(floor, 'openings', o)[0]?.ends ?? ['left', 'right'];
    const axisDir = positionOf(floor, 'openings', o)[0]?.dir ?? dir, same = axisDir.x * dir.x + axisDir.y * dir.y > 0;
    const names = { left: t('hinge on the left'), right: t('hinge on the right'), top: t('hinge at the top'), bottom: t('hinge at the bottom') };
    const cur = { hinge: o.swing?.hinge ?? 'a', side: o.swing?.side ?? 1 };
    let h = '';
    for (const side of [1, -1]) for (const hinge of ['a', 'b']) {
      const into = roomAtPoint(floor, { x: c.x - dir.y * side * 0.5, y: c.y + dir.x * side * 0.5 });
      const label = `${t('Opens to')} ${into ? into.name || t(ROOM_TYPES[into.type] ?? 'Room') : t('outside')}, ${names[ends[(hinge === 'a') === same ? 0 : 1]]}`;
      const x = hinge === 'a' ? -0.5 : 0.5, on = cur.hinge === hinge && cur.side === side;
      h += `<button class="choice" data-act="swing" data-hinge="${hinge}" data-side="${side}" aria-pressed="${on}" title="${esc(label)}" aria-label="${esc(label)}"><svg viewBox="-1.15 -1.15 2.3 2.3" aria-hidden="true"><g transform="rotate(${Math.atan2(dir.y, dir.x) * 180 / Math.PI})" fill="none" stroke="currentColor"><path d="M-1.1 0H-.5M.5 0H1.1" stroke-width=".22"/><path d="M${x} 0V${side}" stroke-width=".09"/><path d="M${x} ${side}A1 1 0 0 ${(hinge === 'a' ? 0 : 1) ^ (side === 1 ? 0 : 1)} ${-x} 0" stroke-width=".04"/></g></svg></button>`;
    }
    return `<div class="field"><span class="label">${esc(t('Opens'))}</span><div class="choices" role="group" aria-label="${esc(t('Opens'))}">${h}</div></div>`;
  }

  // --- properties ----------------------------------------------------------------------------------------
  props() {
    const st = this.store;
    const sel = [...st.selected].map((id) => st.find(id)).filter(Boolean);
    if (!sel.length) return (this.app.canvas.mode === 'site' ? this.progressSummary() : this.toolOptions()) + this.floorSummary();
    if (sel.length > 1) return this.bulk(sel);
    const { kind, obj: o, floor } = sel[0];
    const origin = o.origin?.startsWith('rule:') ? (o.pinned ? `<span class="pill">${esc(t('suggestion, edited'))}</span>` : `<span class="pill ok">${esc(t('suggestion'))}</span>`) : `<span class="pill">${esc(t('own'))}</span>`;
    const status = () => field('Renovation', select('status', this.statusOptions(o.status ?? '')));
    const statusNow = { existing: t('Existing, kept'), remove: t('To be removed') }[o.status];
    const more = (html, ...now) => this.fold('more', t('More options'), html, now.filter(Boolean).join(' · '));
    let h = this.title(floor, kind, o, origin);
    if (kind === 'points') {
      const pt = POINT_TYPES[o.type];
      const c = this.app.analysis?.plan.byPoint.get(o.id);
      if (['appliance', 'fixed'].includes(o.type)) h += field('Appliance', select('appliance', `<option value="">—</option>${opts(APPLIANCES, o.appliance)}`));
      if (pt?.mount === 'wall') h += field('Height (m, box centre)', input('h', o.h, 'number', 'step="0.05" min="0" max="3"'));
      if (OUTLETS.includes(o.type)) h += field('Sockets', select('sockets', [1, 2, 3, 4, 6].map((n) => `<option${(o.sockets ?? 2) === n ? ' selected' : ''}>${n}</option>`).join('')));
      if (o.type === 'data') h += field('Ports', input('ports', o.ports ?? 2, 'number', 'min="1" max="8"'));
      if (o.type === 'smoke') h += field('Wired (230 V)', check('wired', o.wired));
      if (['switch', 'switch2'].includes(o.type)) h += field('Smart relay behind it (app)', check('smart', o.smart));
      if (isLight(o.type)) h += field('Light of the lamp (lumen)', input('lumens', o.lumens, 'number', 'step="50" min="0" max="50000"'));
      if (o.type === 'blind') h += field('Outside on the façade', check('outdoor', o.outdoor));
      h += this.position(floor, kind, o);
      if (isSwitch(o.type)) {
        // all lights of the floor, the linked ones first, then by distance
        const on = new Set(o.controls ?? []);
        const lights = floor.points.filter((p) => canSwitch(o.type, p.type))
          .sort((a, b) => (on.has(b.id) - on.has(a.id)) || dist(a, o) - dist(b, o));
        const row = (l) => `<label class="field"><span>${esc(t(POINT_TYPES[l.type].label))} · ${esc(this.roomName(floor, l.roomId))} · ${dist(l, o).toFixed(1)} m</span><input type="checkbox" data-control="${l.id}"${on.has(l.id) ? ' checked' : ''}></label>`;
        h += `<h3>${esc(t('Controls'))}</h3><p class="muted">${esc(o.type === 'blind_switch' ? t('Tick the blinds, or Ctrl/⌘ + click one on the drawing.') : t('Tick the lights, or Ctrl/⌘ + click a light on the drawing.'))}</p>`;
        // the linked ones and the nearest; the rest of the floor folded away
        const first = Math.max(on.size, 5);
        h += lights.slice(0, first).map(row).join('') || `<p class="muted">${esc(o.type === 'blind_switch' ? t('No blinds on this floor.') : t('No lights on this floor.'))}</p>`;
        if (lights.length > first) h += this.fold('lights', `${o.type === 'blind_switch' ? t('Others on this floor') : t('Other lights on this floor')} (${lights.length - first})`, lights.slice(first).map(row).join(''));
      }
      if (isSwitched(o.type)) {
        const by = floor.points.filter((p) => isSwitch(p.type) && (p.controls ?? []).includes(o.id));
        h += `<h3>${esc(t('Switched by'))}</h3>` + (by.map((p) => this.row('points', p, floor)).join('') || `<p class="muted">${esc(t('No switch yet.'))}</p>`) + `<p class="muted">${esc(t('Ctrl/⌘ + click a switch on the drawing to link or unlink it.'))}</p>`;
      }
      if (c) h += `<p class="muted">${esc(t('Group'))} ${esc(c.numberLabel)} · ${esc(t(c.label))} · ${esc(c.cable)} · ${esc(c.curve)}${c.prot} <button class="btn small" data-act="openGroup" data-key="${esc(c.key)}">${esc(t('Open the group'))}</button></p>`;
      const ownGroup = !isSwitch(o.type) && !isLowVoltage(o.type) && o.type !== 'meter';
      h += more(field('Type', select('type', opts(POINT_TYPES, o.type))) + status() + field('Label', input('label', o.label))
        + (ownGroup ? field('Own group name', input('circuit', o.circuit, 'text', `placeholder="${esc(t('automatic'))}${c ? ` (${esc(c.numberLabel)})` : ''}"`)) : ''),
      t(pt?.label ?? o.type), statusNow ?? t('New'), ownGroup ? `${t('Group')}: ${o.circuit || t('automatic')}` : '', o.label);
      h += whyBox(o, this.app.rules?.why);
    } else if (kind === 'rooms') {
      h += field('Name', input('name', o.name));
      h += field('Type', select('type', `<option value="">—</option>${opts(ROOM_TYPES, o.type)}`));
      const items = objectsByRoom(floor, this.listKinds()).find((g) => g.room === o)?.items ?? [];
      h += `<p class="muted">${area(o.poly).toFixed(1)} m² · ${floor.points.filter((p) => p.roomId === o.id).length} ${esc(t('points'))}</p>`;
      h += this.light(floor, o);
      h += `<div class="row"><button class="btn" data-act="suggestRoom" data-room="${esc(o.id)}">${esc(t('Suggest for this room'))}</button><button class="btn" data-act="elevations">${esc(t('Wall elevations'))}</button></div>`;
      h += this.fold('inroom', `${t('In this room')} (${items.length})`, items.map((i) => this.row(i.kind, i.obj, floor)).join(''));
    } else if (kind === 'walls') {
      if (!o.arc) h += field('Length (m)', input('length', num(dist(o.a, o.b)), 'number', 'step="0.01" min="0.1"'));
      h += field('Bow in the middle (m; minus: the other way)', input('bow', num(bowOf(floor, o)), 'number', 'step="0.1"'));
      h += field('Thickness (m)', input('thickness', o.thickness, 'number', 'step="0.01" min="0.05" max="0.8"'));
      h += field('Exterior wall', check('exterior', o.exterior));
      h += field('Fire-separating wall (brandcellsgräns)', check('fire', o.fire));
      h += `<p class="muted">${esc(t('Floor plan mode: drag the wall to move it, drag a corner to reshape. A new length moves the end at the corner handle B; the walls there follow.'))}</p>`;
    } else if (kind === 'openings') {
      h += field('Width (m)', input('width', o.width, 'number', 'step="0.05" min="0.4" max="5"'));
      h += this.position(floor, kind, o);
      if (o.kind === 'window') h += field('Sill height (m)', input('sill', o.sill, 'number', 'step="0.05" min="0" max="2"'));
      if (o.kind === 'door') h += this.doorSwing(floor, o);
      h += more(field('Kind', select('kind', `<option value="door"${o.kind === 'door' ? ' selected' : ''}>${esc(t('Door'))}</option><option value="window"${o.kind === 'window' ? ' selected' : ''}>${esc(t('Window'))}</option>`)), t(o.kind === 'door' ? 'Door' : 'Window'));
    } else if (kind === 'fixtures') {
      h += field('Width (m)', input('w', o.w ?? FIXTURE_TYPES[o.type]?.w, 'number', 'step="0.05" min="0.2"'));
      h += field('Depth (m)', input('d', o.d ?? FIXTURE_TYPES[o.type]?.d, 'number', 'step="0.05" min="0.2"'));
      h += this.position(floor, kind, o);
      h += `<div class="row"><button class="btn" data-act="rotate">${esc(t('Rotate 90°'))} (R)</button></div>`;
      h += more(field('Type', select('type', opts(FIXTURE_TYPES, o.type))), t(FIXTURE_TYPES[o.type]?.label ?? o.type));
      h += whyBox(o, this.app.rules?.why);
    } else if (kind === 'panels') {
      h += field('Height (m, centre)', input('h', o.h, 'number', 'step="0.05" min="0.3" max="2"'));
      h += this.position(floor, kind, o);
      h += more(field('Name', input('name', o.name)) + field('Kind', select('kind', opts({ main: 'Consumer unit', sub: 'Sub-panel', media: 'Media cabinet' }, o.kind))) + status(), statusNow ?? t('New'));
      h += whyBox(o, this.app.rules?.why);
    }
    if (['points', 'panels', 'rooms', 'fixtures'].includes(kind)) h += noteBox(this, o);
    h += `<div class="row"><button class="btn" data-act="delete">${esc(t('Delete'))} (Del)</button>${o.pinned && o.origin?.startsWith('rule:') ? `<button class="btn" data-act="unpin">${esc(t('Let suggestions replace it'))}</button>` : ''}</div>`;
    return h;
  }

  statusOptions(cur) {
    return `<option value=""${cur === '' ? ' selected' : ''}>${esc(t('New'))}</option><option value="existing"${cur === 'existing' ? ' selected' : ''}>${esc(t('Existing, kept'))}</option><option value="remove"${cur === 'remove' ? ' selected' : ''}>${esc(t('To be removed'))}</option>`;
  }

  /** Several objects: the settings they share, and the list of them. A field is empty when they differ. */
  bulk(sel) {
    const all = (kind, fn = () => true) => sel.every((x) => x.kind === kind && fn(x.obj));
    const same = (prop, d) => { const v = new Set(sel.map((x) => x.obj[prop] ?? d)); return v.size === 1 ? [...v][0] : undefined; };
    const pick = (v) => (v === undefined ? `<option disabled selected>${esc(t('different'))}</option>` : '');
    const text = (prop, type, extra = '') => { const v = same(prop, ''); return input(prop, v ?? '', type, `${extra}${v === undefined ? ` placeholder="${esc(t('different'))}"` : ''}`); };
    let h = `<button class="btn back" data-act="list">‹ ${esc(t('All objects'))}</button><h3 tabindex="-1">${sel.length} ${esc(t('objects selected'))}</h3>`;
    if (all('points', (o) => POINT_TYPES[o.type]?.mount === 'wall')) h += field('Height (m, box centre)', text('h', 'number', 'step="0.05" min="0" max="3"'));
    if (all('points', (o) => OUTLETS.includes(o.type))) { const v = same('sockets', 2); h += field('Sockets', select('sockets', pick(v) + [1, 2, 3, 4, 6].map((n) => `<option${v === n ? ' selected' : ''}>${n}</option>`).join(''))); }
    if (all('points')) { const v = same('status', ''); h += field('Renovation', select('status', pick(v) + this.statusOptions(v))); }
    if (all('points', (o) => !isSwitch(o.type) && !isLowVoltage(o.type) && o.type !== 'meter')) h += field('Own group name', text('circuit', 'text'));
    if (all('openings')) h += field('Width (m)', text('width', 'number', 'step="0.05" min="0.4" max="5"'));
    if (all('walls')) h += field('Thickness (m)', text('thickness', 'number', 'step="0.01" min="0.05" max="0.8"'));
    if (all('rooms')) { const v = same('type', ''); h += field('Type', select('type', pick(v) + opts(ROOM_TYPES, v))); }
    h += `<div class="row"><button class="btn" data-act="delete">${esc(t('Delete'))}</button><button class="btn" data-act="unpin">${esc(t('Let suggestions replace them'))}</button></div>`;
    return h + sel.map((x) => this.row(x.kind, x.obj, x.floor, true)).join('');
  }

  // --- the list of objects ---------------------------------------------------------------------------------
  listKinds() { return this.app.canvas.mode === 'plan' ? ['openings', 'fixtures'] : ['panels', 'points']; }

  /** One line of a list: a button that opens the object. Nothing in the list itself can be changed. */
  row(kind, o, floor, room = false) {
    const n = nameOf(floor, kind, o, t), c = kind === 'points' ? this.app.analysis?.plan.byPoint.get(o.id) : null;
    const where = room ? n.where : n.where.split(', ').at(-1);
    // the label of a suggestion is an English note of the rule; once the user edited the point it is theirs
    const facts = [where, kind === 'walls' ? `${dist(o.a, o.b).toFixed(2)} m` : o.h != null ? `${t('height')} ${num(o.h)} m` : '', o.pinned ? o.label : '', c ? `${t('Group')} ${c.numberLabel}` : ''].filter(Boolean).join(' · ');
    return `<button class="listrow" data-select="${o.id}" data-text="${esc(`${n.what} ${n.where} ${facts} ${o.label ?? ''} ${o.id}`.toLowerCase())}"><b>${esc(n.what)}</b><span class="muted">${esc(facts)}</span></button>`;
  }

  /** Everything on this floor per room, to find and open an object, or to select many of them at once. */
  objectList(floor) {
    if (!floor.rooms.length && !floor.walls.length) return '';
    const plan = this.app.canvas.mode === 'plan';
    let h = `<div class="field search"><label>${esc(t('Search'))}</label><input type="search" data-search placeholder="${esc(t('e.g. outlet kitchen'))}" value="${esc(this.query)}"></div><p class="row" data-found hidden><button class="btn" data-act="selectFound"></button></p>`;
    for (const { room, items } of objectsByRoom(floor, this.listKinds())) {
      const rows = items.map((i) => this.row(i.kind, i.obj, floor)).join('');
      if (!room) { h += this.fold('noroom', `${t('Not in a room')} (${items.length})`, rows); continue; }
      const type = t(ROOM_TYPES[room.type] ?? '?'), name = room.name || type;
      h += this.fold(room.id, name, `<button class="listrow" data-select="${room.id}" data-text=""><b>${esc(t('Name and type of the room'))}</b><span class="muted">${esc(type)}</span></button>${rows}<div class="row"><button class="btn small" data-act="suggestRoom" data-room="${esc(room.id)}">${esc(t('Suggest for this room'))}</button></div>`, `${name === type ? '' : `${type} · `}${area(room.poly).toFixed(1)} m² · ${items.length}`);
    }
    if (plan) h += this.fold('walls', `${t('Walls')} (${floor.walls.length})`, floor.walls.map((w) => this.row('walls', w, floor, true)).join(''));
    return h;
  }

  /** Show only the rows with all the words of the search; the rooms with a match open. */
  filter() {
    const box = this.el.querySelector('[data-found]');
    if (!box) return;
    const words = this.query.toLowerCase().split(/\s+/).filter(Boolean);
    let n = 0;
    for (const d of this.el.querySelectorAll('details[data-fold]')) {
      let hits = 0;
      for (const r of d.querySelectorAll('.listrow')) {
        r.hidden = words.length > 0 && (!r.dataset.text || !words.every((w) => r.dataset.text.includes(w)));
        if (!r.hidden) hits++;
      }
      d.hidden = words.length > 0 && !hits;
      d.open = words.length ? hits > 0 : this.open.has(d.dataset.fold);
      if (words.length) n += hits;
    }
    box.hidden = !words.length;
    const b = box.querySelector('button');
    b.textContent = n ? t('Select these {n}', { n }) : t('Nothing found');
    b.disabled = !n;
  }

  roomName(floor, id) { const r = floor.rooms.find((x) => x.id === id); return r ? (r.name ?? t(ROOM_TYPES[r.type] ?? '')) : ''; }

  toolOptions() {
    const o = this.app.toolOpts, tool = this.app.canvas.tool;
    let h = '';
    if (tool === 'wall') {
      h += `<h3>${esc(t('Wall tool'))}</h3><p class="muted">${esc(t('Click to place corners, or type the length and press Enter. Double-click or Enter ends the wall, Esc cancels. Corners snap to 5 cm, to wall ends and to 0°/90°; hold Ctrl/⌘ to place them freely.'))}</p>`;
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
    } else if (tool === 'measure') {
      h += `<h3>${esc(t('Measure'))}</h3><p class="muted">${esc(t('Click two places. Shift keeps the line straight, Ctrl/⌘ measures anywhere. Nothing is changed in the plan.'))}</p>`;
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
    const stat = (v, what) => `<div><b>${v}</b><span class="muted">${esc(what)}</span></div>`;
    h += `<div class="stats">${stat(f.rooms.length, t('rooms'))}${stat(`${A.toFixed(0)} m²`, t('area'))}${stat(f.points.length, t('points'))}</div>`;
    if (!f.walls.length && !f.rooms.length) {
      h += `<p>${esc(t('Start by importing a floor plan, drawing walls, or using a template (New).'))}</p><div class="row"><button class="btn primary" data-act="import">${esc(t('Import floor plan'))}</button><button class="btn" data-act="new">${esc(t('Templates'))}</button></div>`;
    } else if (!f.points.length) {
      h += `<p>${esc(t('Check the room names and types, then press Suggest.'))}</p><div class="row"><button class="btn primary" data-act="suggest">${esc(t('Suggest'))}</button></div>`;
    }
    if (f.removed?.length) h += `<p class="muted">${esc(t('Suggestions you deleted here stay away: {n}.', { n: f.removed.length }))} <button class="btn small" data-act="allowRemoved">${esc(t('Suggest them again'))}</button></p>`;
    h += this.objectList(f);
    if (an?.load) h += `<p class="muted">${esc(t('Load estimate'))}: ${an.load.worst} A ${esc(t('on the busiest phase'))} · ${esc(t('main fuse'))} ${an.load.mainFuse} A</p>`;
    h += `<p class="muted">${esc(t('Tips: drag a box round points to select them together; Alt + drag copies; hold Space to move the plan; the right mouse button shows what you can do; Ctrl/⌘ + K searches everything.'))}</p>`;
    return h;
  }

  // --- checks --------------------------------------------------------------------------------------------
  checks() {
    const an = this.app.analysis;
    if (!an) return '';
    const order = { error: 0, warn: 1, info: 2 };
    const ms = an.checks.slice().sort((a, b) => order[a.level] - order[b.level]);
    const row = (m, i) => `<${m.ids.length ? 'button' : 'div'} class="msg ${m.level}" data-msg="${i}" data-ids="${esc(m.ids.join(','))}">${esc(messageText(m, t))}${m.source ? `<small>${esc(m.source)}</small>` : ''}</${m.ids.length ? 'button' : 'div'}>`;
    const part = (level) => ms.map((m, i) => (m.level === level ? row(m, i) : '')).filter(Boolean), errors = part('error'), warnings = part('warn'), notes = part('info');
    const block = (title, list) => (list.length ? `<h3>${esc(title)} <span class="muted">${list.length}</span></h3>${list.join('')}` : '');
    // what asks for a decision stands open; what is only good to know is one line until it is opened
    return `${errors.length + warnings.length ? `<p class="muted">${esc(t('Checked against the rules below. Click a message to select the objects.'))}</p>` : `<p class="allgood">✓ ${esc(t('Nothing to solve.'))}</p>`}${block(t('To solve'), errors)}${block(t('To look at'), warnings)}${notes.length ? this.fold('notes', `${t('Good to know')} (${notes.length})`, notes.join('')) : ''}`;
  }

  // --- groups --------------------------------------------------------------------------------------------
  groups() {
    const an = this.app.analysis;
    if (!an) return '';
    const boards = an.plan.boards, c = this.selGroup && boards.flatMap((b) => b.circuits).find((x) => x.key === this.selGroup);
    if (c) return this.group(c, boards.find((b) => b.circuits.includes(c)));
    if (this.selTest) {
      const row = an.tests.rows.find((x) => x.id === this.selTest);
      if (row) return this.testPage(row);
      if (this.selTest === 'protocol') return this.protocol();
      this.selTest = null;
    }
    const rows = scheduleRows(this.store.project, an, t);
    let h = `<button class="listrow" data-test="protocol"><b>${esc(t('Inspection and test protocol'))}</b><span class="muted">${esc(measuredSummary(an.tests, t))}</span></button><p class="muted">${esc(t('Click a group to see its route on the drawing and to change it.'))}</p>`;
    for (const b of boards) {
      if (boards.length > 1) h += `<h3>${esc(t(b.panel.name ?? 'Consumer unit'))} (${boardShort(an.plan, b)})</h3>`;
      h += b.circuits.map((x) => this.groupRow(x)).join('');
    }
    const rcds = an.tests.rows.filter((x) => x.rcd);
    if (rcds.length) h += this.fold('rcds', `${t('Tests of the RCDs')} (${rcds.length})`, rcds.map((x) => `<button class="listrow" data-test="${esc(x.id)}"><b>${esc(boardShort(an.plan, x.board))} ${esc(rcdName(x))}</b><span class="muted">${esc([rcdKind(x, t), this.testState([x])].filter(Boolean).join(' · '))}</span></button>`).join(''));
    h += this.fold('schedule', t('Group schedule (table)'), `<div class="bomwrap" tabindex="0">${scheduleHTML(rows, t)}</div>`);
    h += this.fold('cables', t('Cable list'), `<div class="bomwrap" tabindex="0">${cableHTML(cableRows(an, t), t)}</div>`);
    return h + `<div class="row"><button class="btn" data-act="csvSchedule">${esc(t('Group schedule'))} CSV</button><button class="btn" data-act="csvPull">${esc(t('Pull list'))} CSV</button></div>`;
  }

  groupRow(c) {
    const rooms = (c.rooms ?? []).map((n) => roomText(n, t)).join(', ');
    return `<button class="listrow" data-key="${esc(c.key)}"><b><span class="no" style="--c:${runColour(c.number)}">${esc(c.numberLabel)}</span> ${esc(t(c.label))}</b><span class="muted">${esc([rooms, `${c.curve}${c.prot}`, c.cable, c.rcd, c.kind === 'feed' ? '' : `${t('Points')}: ${c.points.length}`, this.testState(this.testRows(c))].filter(Boolean).join(' · '))}</span></button>`;
  }

  /** One group: what is usually changed first, the rest with its automatic value under More options. */
  group(c, board) {
    const an = this.app.analysis, ov = this.store.project.overrides[c.key] ?? {}, run = an.runs.circuits.get(c.key);
    const r = scheduleRows(this.store.project, an, t).find((x) => x.key === c.key);
    let h = `<button class="btn back" data-act="clearFocus">‹ ${esc(t('All groups'))}</button><h3 tabindex="-1">${esc(t('Group'))} ${esc(c.numberLabel)}: ${esc(t(c.label))}</h3>`;
    h += `<p class="muted">${esc([(c.rooms ?? []).map((n) => roomText(n, t)).join(', '), r?.contents, r?.length != null ? `${r.length} m` : '', r?.vd != null ? `ΔU ${r.vd} %` : ''].filter(Boolean).join(' · '))}</p>`;
    if (c.kind === 'feed') h += this.feedForm(an.plan.boards.find((b) => b.fedBy === c) ?? board);
    else {
      h += field('Label', `<input data-ov="label" value="${esc(ov.label ?? '')}" placeholder="${esc(t(c.label))}">`);
      h += field('Protection (A)', `<select data-ov="prot"><option value="">${esc(t('automatic'))}${ov.prot ? '' : ` (${c.prot})`}</option>${RATINGS.map((a) => `<option${ov.prot === a ? ' selected' : ''}>${a}</option>`).join('')}</select>`);
      let m = field('Cable', `<select data-ov="cable"><option value="">${esc(t('automatic'))}${ov.cable ? '' : ` (${c.cable})`}</option>${['3G1.5', '3G2.5', '3G6', '5G1.5', '5G2.5', '5G6', '5G10', '5G16'].map((a) => `<option${ov.cable === a ? ' selected' : ''}>${a}</option>`).join('')}</select>`);
      m += field('Trip curve', `<select data-ov="curve"><option value="">${esc(t('automatic'))}${ov.curve ? '' : ` (${c.curve})`}</option>${['B', 'C'].map((a) => `<option${ov.curve === a ? ' selected' : ''}>${a}</option>`).join('')}</select>`);
      m += field('RCD', this.rcdSelect(board, c));
      if (c.poles !== 3 && board.phases !== 1) m += field('Phase', this.phaseSelect(c));
      const own = ['cable', 'curve', 'rcd', 'phase'].filter((k) => ov[k]).map((k) => ov[k]);
      h += this.fold('group', t('More options'), m + `<p class="muted">${esc(t('Group keys follow the rooms; if you change the rooms or the grouping, check overrides again.'))}</p>`, own.join(' · ') || `${t('automatic')}: ${[c.cable, c.curve, c.rcd, c.phase].filter(Boolean).join(' · ')}`);
    }
    if ([...(run?.segments ?? []), ...(run?.switchSegs ?? [])].some((x) => x.edited)) h += `<div class="row"><button class="btn" data-act="resetRoutes">${esc(t('Back to the suggested route'))}</button></div>`;
    const pts = c.points.map((id) => this.store.find(id)).filter(Boolean);
    if (pts.length) h += this.fold('gpoints', `${t('Points')} (${pts.length})`, pts.map((x) => this.row('points', x.obj, x.floor, true)).join(''));
    const tests = this.testRows(c);
    h += this.fold('tests', t('Measurements'), tests.map((x) => (x.of === 'rcd' ? `<h4>${esc(t('RCD of this group'))}</h4>` : '') + this.testFields(x)).join('') + this.testNote(), this.testState(tests) || t('not measured'));
    return h + this.fold('pull', t('Pull list'), `<div class="bomwrap" tabindex="0">${pullHTML(pullRows(this.store.project, an, t), t, { key: c.key })}</div>`);
  }

  // --- measurements --------------------------------------------------------------------------------------
  /** The rows of the test protocol for a group: the group itself and its own RCD. */
  testRows(c) { return this.app.analysis.tests.rows.filter((x) => x.circuit === c); }

  /** In a list: what stands out, or how far it is; nothing as long as nothing was measured. */
  testState(rows) {
    const all = rows.flatMap((x) => Object.values(x.values)), has = (s) => all.some((x) => x.state === s), n = all.filter((x) => x.v != null).length;
    return [has('out') ? t('not in order or outside the limit') : '', has('again') ? t('measure again') : '', n ? t('{n} of {all} filled in', { n, all: all.length }) : ''].filter(Boolean).join(' · ');
  }

  /** What a value means, next to its field. */
  verdict(x, k = '') {
    const l = x.limit, limit = !l ? '' : l.min != null ? t('at least {v}', { v: l.min }) : t('at most {v}', { v: l.max });
    const pill = (cls, text) => `<span class="pill ${cls}">${esc(text)}</span>`;
    if (x.state === 'none') return `<span class="muted">${esc([t(k === 'ok' ? 'not judged' : 'not measured'), limit].filter(Boolean).join(' · '))}</span>`;
    if (x.state === 'again') return `${pill('warn', t('measure again'))} <span class="muted">${esc(t('before the change'))}: ${esc(valueText(x.was, t))}</span>`;
    if (x.state === 'within') return pill('ok', `${t('checked')}: ${limit}`);
    if (x.state === 'warm') return pill('warn', t('above {v} (cold wires), to be judged', { v: l.max }));
    if (x.state === 'out') return pill('error', typeof x.v === 'number' ? `${t('outside the limit')}: ${limit}` : t(MARK.bad));
    return typeof x.v === 'number' ? `<span class="muted">${esc(t('no limit in this app'))}</span>` : '';
  }

  mark(row, k, x) { return `<select data-mv="${k}" data-row="${esc(row.id)}" aria-label="${esc(t(TESTS[k] ?? VISUAL_ITEMS[k]))}"><option value="">—</option>${Object.entries(MARK).map(([v, l]) => `<option value="${v}"${x.v === v ? ' selected' : ''}>${esc(t(l))}</option>`).join('')}</select>`; }

  testFields(row) {
    let h = '';
    for (const [k, x] of Object.entries(row.values)) {
      const control = MARKS.has(k) ? this.mark(row, k, x) : `<input data-mv="${k}" data-row="${esc(row.id)}" type="number" inputmode="decimal" step="any" min="0" max="99999" value="${x.v ?? ''}">`;
      h += field(TESTS[k], `<span class="pair">${control}<span>${this.verdict(x, k)}</span></span>`);
    }
    const m = this.store.project.measurements ?? {}, r = row.record ?? {};
    if (row.old.length) h += `<div class="row"><button class="btn small" data-act="dropOld" data-row="${esc(row.id)}">${esc(t('Remove the values from before the change'))}</button></div>`;
    return h + this.fold(`meta:${row.id}`, t('By someone else or on another day'), this.metaFields((k) => `data-mm="${k}" data-row="${esc(row.id)}"`, r, m), META.map((k) => r[k]).filter(Boolean).join(' · '));
  }

  metaFields(attr, now, usual = {}) {
    const one = (k, label, type = 'text') => field(label, `<input ${attr(k)} type="${type}" maxlength="120" autocomplete="off" value="${esc(now[k] ?? '')}"${usual[k] ? ` placeholder="${esc(usual[k])}"` : ''}>`);
    return one('by', 'Measured by') + one('date', 'Date', 'date') + one('instrument', 'Instrument (make, serial number, calibrated)');
  }

  testNote() {
    const s = this.app.analysis.tests.limits.source;
    return `<p class="muted">${esc(t('The values are checked against limits from the sources below; the installer judges the installation.'))} ${esc([s.insulation, s.zs, s.rcd].join(' · '))}</p>`;
  }

  /** One RCD that protects several groups. */
  testPage(row) {
    return `<button class="btn back" data-act="allGroups">‹ ${esc(t('All groups'))}</button><h3 tabindex="-1">${esc(boardShort(this.app.analysis.plan, row.board))} ${esc(rcdName(row))} · ${esc(rcdKind(row, t))}</h3><p class="muted">${esc(t('Groups'))}: ${esc(row.rcd.circuits.map((c) => `${c.numberLabel} ${t(c.label)}`).join(' · '))}</p>${this.testFields(row)}${this.testNote()}`;
  }

  /** What holds for the installation as a whole: who measured, the supply and the visual inspection. */
  protocol() {
    const T = this.app.analysis.tests, m = this.store.project.measurements ?? {}, of = (k) => T.rows.find((x) => x.of === k), supply = of('supply'), visual = of('visual');
    let h = `<button class="btn back" data-act="allGroups">‹ ${esc(t('All groups'))}</button><h3 tabindex="-1">${esc(t('Inspection and test protocol'))}</h3><p>${esc(measuredSummary(T, t))}</p>`;
    h += `<p class="muted">${esc(t('Open a group or an RCD in the list to enter its values. An empty value counts as not measured.'))}</p>`;
    h += this.metaFields((k) => `data-mh="${k}"`, m) + `<p class="muted">${esc(t('Holds for every value without its own name or date. A copied link leaves out who measured.'))}</p>`;
    h += field('Loop impedance at the meter, measured (Ω)', `<span class="pair"><input data-mv="zs" data-row="${esc(supply.id)}" type="number" inputmode="decimal" step="any" min="0" max="99999" value="${supply.values.zs.v ?? ''}"><span>${this.verdict(supply.values.zs)}</span></span>`);
    h += `<h3>${esc(t('Visual inspection'))}</h3>`;
    for (const [k, x] of Object.entries(visual.values)) h += `<div class="field wide"><span>${esc(t(VISUAL_ITEMS[k]))}${x.state === 'again' ? ` <span class="pill warn">${esc(t('inspect again: the plan changed'))}</span>` : ''}</span>${this.mark(visual, k, x)}</div>`;
    if (T.lost.length) h += `<h3>${esc(t('Measured on groups that are no longer in the plan'))}</h3>${T.lost.map((r, i) => `<div class="field wide"><span>${esc(lostText(r, t))}</span><button class="btn small" data-act="dropLost" data-i="${i}">${esc(t('Delete'))}</button></div>`).join('')}`;
    return `${h}<div class="row"><button class="btn" data-act="settings">${esc(t('Address and installer'))}</button><button class="btn" data-act="report">${esc(t('Report / print'))}</button></div>`;
  }

  /** What a record is called when its group is gone later. */
  testName(row) {
    const c = row.circuit, short = row.board ? boardShort(this.app.analysis.plan, row.board) : '';
    if (!row.board) return t(row.of === 'supply' ? 'Loop impedance at the meter, measured (Ω)' : 'Visual inspection');
    return row.of === 'rcd' ? `${short} ${rcdName(row)}` : `${short} ${c.numberLabel} ${t(c.label)}${c.rooms?.length ? `, ${c.rooms.map((n) => roomText(n, t)).join(', ')}` : ''}`;
  }

  /** A field of the protocol: a measured value, or who, when and with what. */
  onMeasure(el) {
    const st = this.store, d = el.dataset, text = el.value.trim();
    if (d.mh) { st.commit((p) => setMeta(p, d.mh, text)); return; }
    const row = this.app.analysis.tests.rows.find((x) => x.id === d.row);
    if (!row) return;
    if (d.mm) { st.commit((p) => setMeasured(p, row, d.mm, text || null, this.testName(row))); return; }
    const v = el.type !== 'number' ? text || null : text === '' ? null : parseFloat(text);
    if (el.type === 'number' && (!el.validity.valid || (v === 0 && !ZERO.has(d.mv)))) {
      this.app.toast(el.validationMessage || t('A measured value of 0 is not possible here.'));
      this.render();
      return;
    }
    st.commit((p) => setMeasured(p, row, d.mv, v, this.testName(row)));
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
      h += `<p class="muted">${b.modulesUsed} ${esc(t('modules used'))} · ${b.size - b.modulesUsed} ${esc(t('free'))}</p>`;
      h += this.fold(`board:${P.id}`, t('More options'), field('RCDs (jordfelsbrytare)', `<select data-board="${P.id}" data-bprop="rcdCount"><option value="">${esc(t('automatic'))} (${b.rcdsAuto})</option>${[1, 2, 3, 4, 5, 6].map((n) => `<option${P.rcdCount === n ? ' selected' : ''}>${n}</option>`).join('')}</select>`)
        + field('Size (modules)', `<select data-board="${P.id}" data-bprop="modules"><option value="">${esc(t('automatic'))} (${b.sizeAuto})</option>${[12, 18, 24, 36, 48, 54, 72, 96].filter((n) => n >= b.modulesUsed).map((n) => `<option${P.modules === n ? ' selected' : ''}>${n}</option>`).join('')}</select>`),
      `${t('RCDs (jordfelsbrytare)')}: ${P.rcdCount ?? `${t('automatic')} (${b.rcdsAuto})`} · ${t('Size (modules)')}: ${P.modules ?? `${t('automatic')} (${b.sizeAuto})`}`);
      if (P.kind === 'sub' && b.fedBy) h += this.feedForm(b);
      // groups per block
      const names = [...b.rcds.map((r) => `${r.id} ${r.rating} A 30 mA`), t('RCBO (own RCD)'), t('Other')];
      b.blocks.forEach((blk, bi) => {
        if (!blk.length) return;
        h += `<h4>${esc(names[bi] ?? '')}</h4>`;
        blk.forEach((c, i) => {
          const fixedPhase = c.poles === 3 || b.phases === 1;
          const no = `<span class="no" style="--c:${runColour(c.number)}">${esc(c.numberLabel)}</span>`, what = t(c.label), facts = [(c.rooms ?? []).map((n) => roomText(n, t)).join(', '), c.phase, `${c.curve}${c.prot}`].filter(Boolean).join(' · ');
          if (this.openRow !== c.key) { h += `<button class="listrow" data-arrange="${esc(c.key)}" aria-expanded="false"><b>${no} ${esc(what)}</b><span class="muted">${esc(facts)}</span></button>`; return; }
          h += `<div class="openrow"><button class="listrow" data-arrange="${esc(c.key)}" aria-expanded="true"><b>${no} ${esc(what)}</b><span class="muted">${esc(facts)}</span></button>`;
          if (c.kind === 'feed') h += `<p class="muted">${esc(t('Change the feed at the sub-panel below.'))}</p>`;
          else {
            h += field('RCD', this.rcdSelect(b, c, c.key));
            if (!fixedPhase) h += field('Phase', this.phaseSelect(c, c.key));
            const own = this.store.project.overrides[c.key]?.prot;
            h += field('Protection (A)', `<select data-ov="prot" data-key="${esc(c.key)}"><option value="">${esc(t('automatic'))}${own ? '' : ` (${c.prot})`}</option>${RATINGS.map((a) => `<option${own === a ? ' selected' : ''}>${a}</option>`).join('')}</select>`);
          }
          h += `<div class="row"><button class="btn" data-act="moveGroup" data-dir="-1" data-key="${esc(c.key)}"${i === 0 ? ' disabled' : ''}>▲ ${esc(t('Move up'))}</button><button class="btn" data-act="moveGroup" data-dir="1" data-key="${esc(c.key)}"${i === blk.length - 1 ? ' disabled' : ''}>▼ ${esc(t('Move down'))}</button></div></div>`;
        });
      });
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
    let h = `<h4>${esc(t('Feed from the main panel'))}</h4><div>`;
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
    return top + `<div class="row"><select data-bommode aria-label="${esc(t('Prices'))}"><option value="store"${this.bomMode === 'store' ? ' selected' : ''}>${esc(t('Per store'))}</option><option value="cheapest"${this.bomMode === 'cheapest' ? ' selected' : ''}>${esc(t('Cheapest per item'))}</option></select><button class="btn" data-act="csvBom">CSV</button><button class="btn" data-act="csvWholesale" title="${esc(t('Order list with E-numbers for an electrical wholesaler'))}">${esc(t('Wholesaler (E-nr)'))} CSV</button></div><div class="bomwrap" tabindex="0">${bomHTML(an.bom, this.app.rules.catalog, t, { mode: this.bomMode, lang: language() })}</div><h3>${esc(t('Labour estimate'))}</h3><div class="bomwrap" tabindex="0">${labourHTML(an.labour, t)}</div>`;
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
    if (el.dataset.mv || el.dataset.mm || el.dataset.mh) { this.onMeasure(el); return; }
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
    if (el.dataset.pos != null) {
      const fd = st.find([...st.selected][0]), v = parseFloat(el.value);
      if (fd && v >= 0) st.commit(() => placeAt(fd.floor, fd.kind, fd.obj, +el.dataset.pos, el.name, v));
      this.render(); // also when nothing changed: the field shows the real distance again
      return;
    }
    if (el.dataset.prop) {
      const prop = el.dataset.prop;
      let v = el.type === 'checkbox' ? el.checked : el.type === 'number' ? parseFloat(el.value) : el.value;
      if (prop === 'sockets') v = parseInt(v, 10);
      if (v === '' && ['circuit', 'label', 'name', 'appliance', 'type', 'status', 'note'].includes(prop)) v = null;
      if (el.type === 'number' && (!Number.isFinite(v) || !el.validity.valid)) {
        // not a possible value: say why and keep the old one
        this.app.toast(el.validationMessage || t('Enter a number.'));
        this.render();
        return;
      }
      // one object, or the same change to all that are selected
      st.commit(() => [...st.selected].forEach((id) => {
        const fd = st.find(id);
        if (!fd) return;
        const o = fd.obj;
        if (fd.kind === 'walls' && prop === 'length') { if (v > 0.1) setWallLength(fd.floor, o, v); return; }
        if (fd.kind === 'walls' && prop === 'bow') { if (!bendWall(fd.floor, o, v || 0)) this.app.toast(t('A door or window does not fit in a wall that is bent this far. Move it, make it narrower or bend the wall less.')); return; }
        if (v == null) delete o[prop]; else o[prop] = v;
        if (fd.kind === 'points' && prop === 'type') { const pt = POINT_TYPES[v]; if (pt?.mount === 'wall' && o.h == null) o.h = pt.h; if (pt?.mount === 'ceiling') o.h = null; }
        pin(o);
      }));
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
      if (NOTE_ACTS.has(act)) { notesClick(this, act, e.target.closest('[data-act]')); return; }
      const ids = [...st.selected];
      if (act === 'delete') { this.app.deleteSelected(); return; }
      if (act === 'unpin') { st.commit(() => { for (const id of ids) { const o = st.find(id)?.obj; if (o) delete o.pinned; } }); return; }
      if (act === 'rotate') { st.commit(() => { const o = st.find(ids[0]).obj; o.rot = ((o.rot ?? 90) + 90) % 360; pin(o); }); return; }
      if (act === 'swing') {
        const b = e.target.closest('[data-act]').dataset;
        st.commit(() => { const o = st.find(ids[0]).obj; o.swing = { ...o.swing, hinge: b.hinge, side: +b.side }; pin(o); });
        return;
      }
      if (act === 'list') { st.select([]); this.focusRow(ids[0]); return; }
      if (act === 'selectFound') { st.select([...this.el.querySelectorAll('details .listrow:not([hidden])')].map((x) => x.dataset.select)); this.focusTitle(); return; }
      if (act === 'openGroup') { this.app.showRun(e.target.closest('[data-key]').dataset.key); this.show('groups'); this.focusTitle(); return; }
      if (act === 'allowRemoved') { st.commit(() => allowRemoved(st.floor)); this.app.suggest(); return; }
      if (act === 'suggest') { this.app.suggest(); return; }
      if (act === 'suggestRoom') { this.app.suggestRoom(e.target.closest('[data-room]').dataset.room); return; }
      if (act === 'moveGroup') { this.moveGroup(e.target.closest('[data-key]').dataset.key, parseInt(e.target.closest('[data-dir]').dataset.dir, 10)); return; }
      if (act === 'clearFocus') { const k = this.selGroup; this.app.showRun(null); this.focusRow(k); return; }
      if (act === 'allGroups') { const k = this.selTest; this.selTest = null; this.render(); this.focusRow(k); return; }
      if (act === 'settings') { this.app.settings(); return; }
      if (act === 'report') { this.app.report(); return; }
      if (act === 'dropLost') { const r = this.app.analysis.tests.lost[+e.target.closest('[data-i]').dataset.i]; st.commit((p) => dropMeasured(p, [r])); return; }
      if (act === 'dropOld') { const r = this.app.analysis.tests.rows.find((x) => x.id === e.target.closest('[data-row]').dataset.row); st.commit((p) => dropMeasured(p, r.old)); return; }
      if (act === 'csvPull') { this.app.download(`${this.app.fileName(st.project.name, 'Pull list')}.csv`, '﻿' + pullCSV(pullRows(st.project, this.app.analysis, t), t), 'text/csv'); return; }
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
      if (act === 'csvBom') { this.app.download(`${this.app.fileName(st.project.name, 'Shopping list')}.csv`, '﻿' + bomCSV(this.app.analysis.bom, this.app.rules.catalog, t, language()), 'text/csv'); return; }
    }
    const sel = e.target.closest('[data-select]');
    if (sel) { if (this.tab === 'notes') this.open.add('note'); this.app.focusIds([sel.dataset.select]); this.app.canvas.reveal(sel.dataset.select); this.focusTitle(); return; }
    const msg = e.target.closest('[data-ids]');
    if (msg) { const ids = msg.dataset.ids.split(',').filter(Boolean); if (ids.length) { this.app.showPlan?.(); this.app.focusIds(ids); this.focusTitle(); } return; }
    const arrange = e.target.closest('[data-arrange]')?.dataset.arrange;
    if (arrange) { this.openRow = this.openRow === arrange ? null : arrange; this.render(); return; }
    const test = e.target.closest('[data-test]')?.dataset.test;
    if (test) { this.selTest = test; this.render(); this.focusTitle(); return; }
    const row = e.target.closest('[data-key]');
    if (row && this.tab === 'groups' && row.dataset.key !== this.selGroup) { this.app.showRun(row.dataset.key); this.focusTitle(); }
  }

  /** Another object or list is shown: start reading at its title. */
  focusTitle() { this.el.scrollTop = 0; this.el.querySelector('h3[tabindex]')?.focus({ preventScroll: true }); }

  /** Back in the list: at the row of the object that was open. */
  focusRow(id) {
    const row = [...this.el.querySelectorAll('.listrow')].find((x) => x.dataset.select === id || x.dataset.key === id || x.dataset.test === id);
    if (!row) return;
    const d = row.closest('details');
    if (d) d.open = true;
    row.focus();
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

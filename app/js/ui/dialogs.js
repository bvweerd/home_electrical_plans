// Dialogs: new project (templates, example, import), settings, buildings and floors, number prompt, progress.
import { CONSTRUCTION, WIRING, newProject, newFloor, uid } from '../core/model.js';
import { ROOM_TYPES } from '../core/types.js';
import { area, bbox, centroid } from '../core/geom.js';
import { generateHouse, rectBuilding } from '../import/generate.js';
import { t, linkLabels, infoButton } from './i18n.js';
import { icon } from './common/icons.js';
import { STATUS, DETAILS, nextRevision } from '../output/documents.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export class Dialogs {
  constructor(dlg, form, app) {
    Object.assign(this, { dlg, form, app });
    // a wrong value in a closed part: open it, or the browser cannot show what is wrong
    form.addEventListener('invalid', (e) => { const d = e.target.closest('details'); if (d) d.open = true; }, true);
  }

  open(html, onSubmit, { onOpen } = {}) {
    this.form.innerHTML = html;
    linkLabels(this.form);
    return new Promise((resolve) => {
      const done = (val) => { this.dlg.close(); this.form.onsubmit = null; this.form.onclick = null; this.form.onkeydown = null; resolve(val); };
      this.form.onsubmit = (e) => {
        e.preventDefault();
        const btn = e.submitter;
        if (btn?.value === 'cancel') return done(null);
        const r = onSubmit?.(new FormData(this.form), btn?.value);
        if (r !== false) done(r ?? true);
      };
      // Enter in a field: the browser presses the first button of the form, which is Cancel. Press the main one.
      this.form.onkeydown = (e) => {
        const main = this.form.querySelector('button.primary[value]');
        if (e.key !== 'Enter' || e.isComposing || !main || !e.target.matches('input:not([type="checkbox"], [type="radio"], [type="file"])')) return;
        e.preventDefault();
        this.form.requestSubmit(main);
      };
      this.form.onclick = (e) => {
        const card = e.target.closest('[data-choice]');
        if (card) { e.preventDefault(); done(card.dataset.choice); }
      };
      // The close event of a previous dialog arrives after this one opened (the start dialog chains into the
      // template dialog): only a close that leaves the dialog closed ends this one.
      this.dlg.onclose = () => { if (!this.dlg.open) resolve(null); };
      this.dlg.showModal();
      onOpen?.(this.form);
    });
  }

  close() { if (this.dlg.open) this.dlg.close(); }

  /** The plans in this browser. @param {{ id: string, name: string, open: boolean }[]} list @returns {Promise<string | null>} 'open:id', 'copy:id', 'remove:id' or 'new' */
  plans(list) {
    const row = ({ id, name, open }) => `<li><button class="link" data-choice="open:${esc(id)}">${esc(name)}</button>${open ? ` <b>${esc(t('open now'))}</b>` : ''}<span class="acts"><button class="btn small" data-choice="copy:${esc(id)}" aria-label="${esc(`${t('Copy')}: ${name}`)}">${esc(t('Copy'))}</button>${open ? '' : `<button class="btn small" data-choice="remove:${esc(id)}" aria-label="${esc(`${t('Remove')}: ${name}`)}">${esc(t('Remove'))}</button>`}</span></li>`;
    return this.open(`<h2>${esc(t('My plans'))}</h2>${list.length ? `<ul class="plans">${list.map(row).join('')}</ul>` : ''}
<p class="muted">${esc(t('The plans are kept in this browser only. Save a plan as a file to keep it safe or to take it to another computer.'))}</p>
<div class="buttons"><button class="btn" data-choice="new">${esc(t('New plan'))}</button><button class="btn primary" value="cancel" formnovalidate>${esc(t('Close'))}</button></div>`);
  }

  /** Help: how to work with the drawing. */
  help() {
    const rows = [
      ['Ctrl/⌘ + K', 'Search: commands, rooms, groups and everything that can be placed.'],
      ['1 · 2 · 3 · 4', 'Mode: Floor plan (walls, doors, windows, rooms, furniture) · Points (outlets, lights, switches, panels) · Routes (groups and conduit routes) · Site (progress).'],
      ['Click', 'Select what the mode works on. You do not have to hit the line: the nearest symbol or wall counts.'],
      ['Shift + click', 'Add to or remove from the selection.'],
      ['Drag beside objects', 'Floor plan and Points: draw a box to select what lies in it. With Shift it is added.'],
      ['Ctrl/⌘ + A', 'Select everything on the floor that the mode works on.'],
      ['Drag', 'Move the selection. Wall points snap to the nearest wall. With Shift it moves straight, with Ctrl/⌘ it does not line up.'],
      ['Alt + drag', 'Copy the selection and move the copy.'],
      ['Type a number', 'While you draw a wall or drag: the length or distance in metres; Enter puts it there.'],
      ['Esc', 'Stop a drag and put everything back; back to Select; select nothing.'],
      ['Drag a wall', 'Floor plan: move it sideways; walls against it, rooms and points on it follow. Drag a corner handle to reshape. Doors and windows slide along their wall.'],
      ['Ctrl/⌘ + drag a room', 'Floor plan: move a room outline on its own.'],
      ['Drag from the toolbar', 'Place a new point, furniture or panel where you drop it.'],
      ['Drag a round handle', 'Change the width of a door or window, or the size of furniture.'],
      ['Ctrl/⌘ + click', 'Link or unlink a switch and a light: select one, then Ctrl/⌘ + click the other.'],
      ['Right mouse button', 'What you can do there: copy, paste here, line up, select the same type or group. On a touch screen: hold your finger.'],
      ['Ctrl/⌘ + C · X · V', 'Copy, cut and paste, also to another floor.'],
      ['Ctrl/⌘ + D', 'Duplicate the selection.'],
      ['Ctrl/⌘ + Z / Y', 'Undo / redo.'],
      ['Del', 'Delete the selection.'],
      ['R', 'Rotate furniture 90°.'],
      ['V · M · W · D · N', 'Select · measure · wall · door · window.'],
      ['S', 'Snap on or off.'],
      ['Hover', 'Shows what a point is, its group and why it is there.'],
      ['F · Shift + F · + · −', 'Fit the drawing · zoom to the selection · zoom in · zoom out.'],
      ['Space + drag', 'Move the plan; also with the middle or right mouse button, or with one finger. Scroll or pinch to zoom.'],
      ['Page Down / Up', 'On the drawing: select the next or previous object.'],
      ['Arrow keys', 'On the drawing: move the selected object 1 cm, with Shift 10 cm. With nothing selected they move the view.'],
      ['Enter · Esc', 'From the drawing to the fields of the selected object, and back.'],
    ];
    const html = `<h2>${esc(t('Help'))}</h2>
<div class="help"><dl>${rows.map(([k, v]) => `<dt>${esc(t(k))}</dt><dd>${esc(t(v))}</dd>`).join('')}</dl>
<p class="muted">${esc(t('Every suggestion can be changed. What you change is kept when you press Suggest again; the side panel says why a suggestion is there and where the rule comes from.'))}</p></div>
<div class="buttons"><button class="btn primary" value="ok">${esc(t('Close'))}</button></div>`;
    return this.open(html);
  }

  /** Start dialog: example, template, import, empty. Returns a project or 'import' or null. */
  async newProject({ first = false } = {}) {
    const html = `<h2>${esc(t(first ? 'Welcome' : 'New plan'))}</h2>
<p class="muted">${esc(t('Plan the electrical installation of a Swedish home: points, groups, consumer unit, Ethernet and a priced shopping list. The result is a planning basis for your electrician.'))}</p>
<div class="cards">
 <button class="card" data-choice="import">${icon('import')}<b>${esc(t('Import a floor plan'))}</b><span class="muted">${esc(t('Image or PDF, with or without dimensions. Walls, doors, windows and rooms are detected; room names are read when possible.'))}</span></button>
 <button class="card" data-choice="example">${icon('building')}<b>${esc(t('Open the example'))}</b><span class="muted">${esc(t('A small one-storey house, imported from a floor plan.'))}</span></button>
 <button class="card" data-choice="template">${icon('template')}<b>${esc(t('Start from a template'))}</b><span class="muted">${esc(t('A generated house from size, bedrooms and floors; adjust it afterwards.'))}</span></button>
 <button class="card" data-choice="empty">${icon('draw')}<b>${esc(t('Empty plan'))}</b><span class="muted">${esc(t('Draw walls and rooms yourself.'))}</span></button>
</div>
<div class="buttons"><button class="btn" value="cancel" formnovalidate>${esc(t(first ? 'Close' : 'Cancel'))}</button></div>`;
    const choice = await this.open(html);
    if (!choice || choice === true) return null;
    if (choice === 'empty') return newProject(t('New project'));
    if (choice === 'import' || choice === 'example') return choice;
    if (choice === 'template') return this.template();
    return null;
  }

  async template() {
    const html = `<h2>${esc(t('House from a template'))}</h2>
<div class="field"><label>${esc(t('Floors'))}</label><select name="floors"><option value="1">1</option><option value="2">2 (${esc(t('1½-storey / two-storey'))})</option></select></div>
<div class="field"><label>${esc(t('Bedrooms'))}</label><input name="bedrooms" type="number" min="1" max="6" value="3"></div>
<div class="field"><label>${esc(t('Floor area per floor (m²)'))}</label><input name="area" type="number" min="30" max="300" value="" placeholder="${esc(t('automatic'))}"></div>
<div class="field"><label>${esc(t('Shape'))}</label><select name="shape"><option value="rect">${esc(t('Rectangle'))}</option><option value="L">${esc(t('L-shape'))}</option></select></div>
<div class="field"><label>${esc(t('Detached garage'))}</label><input name="garage" type="checkbox"></div>
<div class="field"><label>${esc(t('Variant'))}</label><input name="seed" type="number" min="1" value="${1 + Math.floor(Math.random() * 999)}"></div>
<div class="buttons"><button class="btn" value="cancel" formnovalidate>${esc(t('Cancel'))}</button><button class="btn primary" value="ok">${esc(t('Create'))}</button></div>`;
    return this.open(html, (fd) => generateHouse({
      name: t('Generated house'), floors: +fd.get('floors'), bedrooms: +fd.get('bedrooms'), area: fd.get('area') ? +fd.get('area') : undefined,
      shape: fd.get('shape'), garage: fd.get('garage') === 'on', seed: +fd.get('seed'),
    }));
  }

  /**
   * Ask the type of the rooms that have none (no name in the imported plan, or not a known one) before the
   * suggestions run. Returns { room id: type } for the ones that were chosen, or null when cancelled.
   */
  async roomTypes(floors) {
    const all = floors.flatMap(({ floor }) => floor.rooms.filter((r) => !r.type)), no = new Map(all.map((r, i) => [r, i + 1]));
    const options = Object.entries(ROOM_TYPES).map(([k, v]) => `<option value="${k}">${esc(t(v))}</option>`).join('');
    // a small plan with numbers, to see which room is meant
    const plan = (floor) => {
      const b = bbox(floor.rooms.flatMap((r) => r.poly)), size = Math.max(b.w, b.h) / 14;
      const room = (r) => { const c = centroid(r.poly); return `<polygon points="${r.poly.map((q) => `${q.x},${q.y}`).join(' ')}" class="${r.type ? '' : 'ask'}"/>${no.has(r) ? `<text x="${c.x}" y="${c.y}" font-size="${size}">${no.get(r)}</text>` : ''}`; };
      return `<svg class="roomsplan" viewBox="${b.x0 - size / 4} ${b.y0 - size / 4} ${b.w + size / 2} ${b.h + size / 2}" aria-hidden="true">${floor.rooms.map(room).join('')}</svg>`;
    };
    const html = `<h2>${esc(t('Which rooms are these?'))}</h2>
<p class="muted">${esc(t('These rooms have no type, so the app does not know what they need. A room without a type stays empty.'))}</p>
${floors.map(({ building, floor }) => `<fieldset><legend>${esc(t(building.name))} · ${esc(t(floor.name))}</legend>${plan(floor)}${floor.rooms.filter((r) => no.has(r)).map((r) => `<div class="field"><label>${no.get(r)}${r.name ? ` · ${esc(r.name)}` : ''} · ${area(r.poly).toFixed(1)} m²</label><select name="room${no.get(r)}"><option value="">${esc(t('unknown'))}</option>${options}</select></div>`).join('')}</fieldset>`).join('')}
<div class="buttons sticky"><button class="btn" value="cancel" formnovalidate>${esc(t('Cancel'))}</button><button class="btn primary" value="ok">${esc(t('Suggest'))}</button></div>`;
    return this.open(html, (fd) => Object.fromEntries(all.map((r) => [r.id, fd.get(`room${no.get(r)}`)]).filter(([, v]) => v)));
  }

  async settings(project) {
    const s = project.settings;
    const sel = (name, map, cur) => `<select name="${name}">${Object.entries(map).map(([k, v]) => `<option value="${k}"${String(cur) === k ? ' selected' : ''}>${esc(v.text ?? t(v.label ?? v))}</option>`).join('')}</select>`;
    const chk = (name, v) => `<input type="checkbox" name="${name}"${v ? ' checked' : ''}>`;
    const stores = Object.entries(this.app.rules.catalog.stores);
    const field = (label, control, info = '') => `<div class="field"><span class="fieldname"><label>${esc(t(label))}</label>${info ? infoButton(info) : ''}</span>${control}</div>`;
    const number = (name, v, step, placeholder) => `<input name="${name}" type="number" step="${step}" min="0" placeholder="${esc(placeholder)}" value="${v || ''}">`;
    const step = (title, html) => `<fieldset><legend>${esc(title)}</legend>${html}</fieldset>`;
    // what is set in the closed part, so that nothing important hides there
    const more = (html, now) => `<details class="more"><summary>${esc(t('More options'))} <span class="muted">${esc(now.filter(Boolean).join(' · '))}</span></summary>${html}</details>`;
    const yes = (v) => (v ? t('yes') : t('no'));
    const methods = { A1: 'A1: conduit in an insulated wall', B1: 'B1: conduit in or on a wall', B2: 'B2: cable in a channel on the wall', C: 'C: cable clipped on a wall' };
    const auto = this.app.rules.placement.protection.method[s.construction] ?? 'B1';
    const strategy = { grouped: 'Grouped RCDs (at least 2)', rcbo: 'RCBO per group' };
    const known = (name) => sel(name, { unknown: 'Not known', yes: 'Yes', no: 'No' }, s[name]);
    const below = { none: 'Nowhere', kitchen_hall: 'Kitchen, hall and entrance', all: 'In every dry room' };
    const html = `<h2>${esc(t('Settings'))}</h2>`
      + step(t('1. House and supply'),
        field('Construction', sel('construction', CONSTRUCTION, s.construction), t('Decides where conduits can run, how much the cables can carry and which boxes are on the shopping list.'))
        + field('Main fuse (A)', sel('mainFuse', { 16: '16 A', 20: '20 A', 25: '25 A', 35: '35 A', 50: '50 A', 63: '63 A' }, s.mainFuse), t('On the grid contract or on the fuses at the meter.'))
        + field('Phases', sel('phases', { 3: '3 (400 V)', 1: '1 (230 V)' }, s.phases))
        + more(field('Wiring method', sel('wiring', WIRING, s.wiring))
          + field('Ceiling height (m)', `<input name="ceilingHeight" type="number" step="0.05" min="1.8" max="6" required value="${s.ceilingHeight}">`)
          + field('Earthing system', sel('earthing', { 'TN-C-S': 'TN-C-S', 'TN-S': 'TN-S', TT: 'TT' }, s.earthing), t('TN-C-S is usual in Swedish houses. The grid operator knows which one you have; with TT the house has its own earth electrode.'))
          + field('Overhead supply line', chk('overheadSupply', s.overheadSupply), t('The supply comes to the house on poles. Then the surge protection must also stand a lightning current (type 1+2).'))
          + field('Lightning rod on the house', chk('lightningRod', s.lightningRod), t('External lightning protection (åskledare). The surge protection becomes type 1+2; the rod itself is not planned here.')),
        [t(WIRING[s.wiring]?.label ?? WIRING[s.wiring]), `${s.ceilingHeight} m`, s.earthing, s.overheadSupply ? t('Overhead supply line') : '', s.lightningRod ? t('Lightning rod on the house') : '']))
      + step(t('2. What you want in the house'),
        field('EV charger', chk('ev', s.ev))
        + field('Ventilation', sel('ventilation', { room: 'An extract fan in every wet room', central: 'Central: heat recovery (FTX) or exhaust air unit' }, s.ventilation ?? 'room'))
        + field('Heat pump outdoor unit', sel('heatPump', { air_air: 'Air-to-air heat pump / air conditioner', air_water: 'Air-to-water heat pump', none: 'None' }, s.heatPump ?? 'none'))
        + field('Heating of the rooms', sel('heating', { other: 'Heat pump, district heating or boiler', electric: 'Electric radiators or floor heating' }, s.heating), t('With electric heating the load estimate counts the heat the rooms need on a cold day, also when no heaters are drawn.'))
        + field('Ethernet (data outlets)', chk('data', s.data))
        + field('Wi-Fi access points (PoE)', chk('accessPoints', s.accessPoints))
        + field('Window outlets', sel('windowControl', { switch: 'Switch at the entrance', timer: 'Timer in the consumer unit', smart: 'Smart relay', none: 'Not switched' }, s.windowControl), t('Outlets at the windows for lamps, switched together.'))
        + more(field('EV load balancing', chk('evLoadBalancing', s.evLoadBalancing), t('The charger lowers its power when the house uses much, so the main fuse does not blow.'))
          + field('Insulation of the house', sel('insulation', { new: 'New (rules from 2010 or later)', newer: 'Reasonable (about 1980 to 2010)', older: 'Older' }, s.insulation), t('For the estimate of electric heating per m².'))
          + field('Wired smoke alarms (230 V)', chk('smokeWired', s.smokeWired))
          + field('Outlet below the switch', sel('outletBelowSwitch', below, s.outletBelowSwitch)),
        [`${t('EV load balancing')}: ${yes(s.evLoadBalancing)}`, `${t('Wired smoke alarms (230 V)')}: ${yes(s.smokeWired)}`, `${t('Outlet below the switch')}: ${t(below[s.outletBelowSwitch])}`]))
      + step(t('3. Solar PV and battery'),
        field('Solar PV inverter (kW)', number('pvKw', s.pvKw, 0.1, t('none')))
        + field('Home battery capacity (kWh)', number('batteryKwh', s.batteryKwh, 0.1, t('none')))
        + field('Home battery power (kW)', number('batteryKw', s.batteryKw, 0.1, t('none')))
        + more(field('Solar panels in series per string', number('pvSeries', s.pvSeries, 1, t('not known')), t('The longest string. From the design of the solar company.'))
          + field('Open-circuit voltage per panel, Voc (V)', number('pvVoc', s.pvVoc, 0.1, t('not known')), t('On the data sheet of the panel (at 25 °C).'))
          + field('Highest DC voltage of the inverter (V)', number('pvMaxV', s.pvMaxV, 1, t('not known')))
          + field('DC cable from the panels to the inverter (m)', number('pvDcM', s.pvDcM, 1, t('not known'))),
        [s.pvSeries && s.pvVoc ? `${s.pvSeries} × ${s.pvVoc} V` : '', s.pvDcM ? `${s.pvDcM} m` : '']))
      + step(t('4. For the electrician'),
        field('RCD strategy', sel('rcdStrategy', strategy, s.rcdStrategy), t('With an RCBO per group a fault switches off only that group. Grouped RCDs cost less.'))
        + field('Arc-fault detection (AFDD) for bedrooms', chk('afdd', s.afdd), t('A breaker that also reacts to a spark in a damaged cable or a loose wire. Recommended for bedrooms and wooden houses, not required; it costs more.'))
        + field('Loop impedance at the meter, Zs (Ω)', number('zsSupply', s.zsSupply, 0.01, t('ask the grid operator')), t('Needed to check that the breakers switch off fast enough. Without it the checks use an assumed value.'))
        + more(field('Installation method of the cables', sel('installMethod', { auto: { text: `${t('automatic')} (${methods[auto] ? t(methods[auto]) : auto})` }, ...methods }, s.installMethod ?? 'auto'))
          + field('Groups bunched together near the panel', number('bundled', s.bundled, 1, t('0 = estimate')))
          + field('Existing groups behind an RCD', known('existingRcd'), t('Renovation: does the existing installation have a residual current device (jordfelsbrytare)?'))
          + field('Existing outlets with earth', known('existingEarth')),
        [`${t('Installation method of the cables')}: ${s.installMethod && s.installMethod !== 'auto' ? s.installMethod : `${t('automatic')} (${auto})`}`, s.bundled ? `${t('Groups bunched together near the panel')}: ${s.bundled}` : '']))
      + step(t('5. Drawings and shopping list'),
        field('Status', sel('drawingStatus', STATUS, project.drawingStatus ?? 'planning'))
        + field('North on the plan (°)', `<input name="north" type="number" min="-360" max="360" step="any" placeholder="${esc(t('not known'))}" value="${esc(project.north ?? '')}">`, t('Degrees clockwise from the top of the plan: 0 = up, 90 = right. Empty: no north arrow.'))
        + `<div class="field"><label>${esc(t('New revision'))} ${esc(nextRevision(project))}</label><input name="revisionNote" placeholder="${esc(t('what changed (empty: no new revision)'))}"></div>`
        + ((project.revisions ?? []).length ? `<p class="muted">${project.revisions.map((r) => `${esc(r.rev)} ${esc(r.date)}: ${esc(r.note)}`).join('<br>')}</p>` : '')
        + `<div class="field" role="group" aria-label="${esc(t('Stores in the shopping list'))}"><span class="fieldname">${esc(t('Stores in the shopping list'))}</span><span>${stores.map(([k, v]) => `<label class="tick"><input type="checkbox" name="store_${k}"${s.stores.includes(k) ? ' checked' : ''}> ${esc(v.name)}</label>`).join('')}</span></div>`)
      + step(t('6. Address and installer'),
        Object.entries(DETAILS).map(([k, label]) => field(label, `<input name="details_${k}" maxlength="120" autocomplete="off" value="${esc(project.details?.[k] ?? '')}">`)).join('')
        + `<p class="muted">${esc(t('Printed on the protocol and the drawings, and kept in a saved file; a copied link leaves them out.'))}</p>`)
      + `<p class="muted">${esc(t('Changes apply to the next suggestion run (press Suggest); your own edits are kept.'))}</p>
<div class="buttons sticky"><button class="btn" value="cancel" formnovalidate>${esc(t('Cancel'))}</button><button class="btn primary" value="ok">${esc(t('Save'))}</button></div>`;
    return this.open(html, (fd) => {
      const out = {};
      for (const k of ['construction', 'wiring', 'rcdStrategy', 'windowControl', 'outletBelowSwitch', 'ventilation', 'heatPump', 'earthing', 'installMethod', 'heating', 'insulation', 'existingRcd', 'existingEarth']) out[k] = fd.get(k);
      out.zsSupply = parseFloat(fd.get('zsSupply')) > 0 ? parseFloat(fd.get('zsSupply')) : null;
      out.bundled = parseInt(fd.get('bundled'), 10) > 0 ? parseInt(fd.get('bundled'), 10) : 0;
      for (const k of ['pvKw', 'batteryKwh', 'batteryKw', 'pvVoc', 'pvMaxV', 'pvDcM', 'pvSeries']) out[k] = parseFloat(fd.get(k)) > 0 ? parseFloat(fd.get(k)) : 0;
      for (const k of ['ceilingHeight', 'mainFuse', 'phases']) out[k] = parseFloat(fd.get(k));
      for (const k of ['smokeWired', 'data', 'accessPoints', 'ev', 'evLoadBalancing', 'afdd', 'overheadSupply', 'lightningRod']) out[k] = fd.get(k) === 'on';
      out.stores = stores.map(([k]) => k).filter((k) => fd.get(`store_${k}`) === 'on');
      out.drawingStatus = fd.get('drawingStatus');
      out.north = Number.isFinite(parseFloat(fd.get('north'))) ? parseFloat(fd.get('north')) : null;
      out.details = Object.fromEntries(Object.keys(DETAILS).map((k) => [k, String(fd.get(`details_${k}`) ?? '').trim()]).filter(([, v]) => v));
      out.revisionNote = String(fd.get('revisionNote') ?? '').trim();
      return out;
    });
  }

  /** Add a building (garage / outbuilding) or a floor. */
  async addBuilding(project) {
    const html = `<h2>${esc(t('Add a building'))}</h2>
<div class="field"><label>${esc(t('Kind'))}</label><select name="kind"><option value="garage">${esc(t('Garage'))}</option><option value="outbuilding">${esc(t('Outbuilding (friggebod, attefallshus, workshop)'))}</option></select></div>
<div class="field"><label>${esc(t('Name'))}</label><input name="name" value="${esc(t('Garage'))}"></div>
<div class="field"><label>${esc(t('Width (m)'))}</label><input name="width" type="number" step="0.1" value="6"></div>
<div class="field"><label>${esc(t('Depth (m)'))}</label><input name="depth" type="number" step="0.1" value="7"></div>
<div class="field"><label>${esc(t('Distance from the house (m)'))}</label><input name="dist" type="number" step="0.5" value="8"></div>
<div class="field"><label>${esc(t('Own sub-panel'))}</label><input name="sub" type="checkbox" checked></div>
<p class="muted">${esc(t('A building with its own sub-panel gets a ground cable from the main consumer unit (in a trench, 0.35 m deep at least, warning tape).'))}</p>
<div class="buttons"><button class="btn" value="cancel" formnovalidate>${esc(t('Cancel'))}</button><button class="btn primary" value="ok">${esc(t('Add'))}</button></div>`;
    return this.open(html, (fd) => {
      const main = project.buildings[0];
      const xs = main.floors.flatMap((f) => f.walls.flatMap((w) => [w.a.x, w.b.x]));
      const right = (xs.length ? Math.max(...xs) : 10) + (main.offset?.x ?? 0);
      const b = rectBuilding({ name: fd.get('name') || t('Garage'), kind: fd.get('kind'), width: +fd.get('width'), depth: +fd.get('depth'), offset: { x: right + +fd.get('dist'), y: main.offset?.y ?? 0 } });
      b.wantSubPanel = fd.get('sub') === 'on';
      return b;
    }, {
      onOpen: (form) => form.kind.addEventListener('change', () => { form.name.value = t(form.kind.value === 'garage' ? 'Garage' : 'Outbuilding'); }),
    });
  }

  async addFloor(building) {
    const html = `<h2>${esc(t('Add a floor'))}</h2>
<div class="field"><label>${esc(t('Name'))}</label><input name="name" value="${esc(t(building.floors.length === 1 ? 'Upper floor' : 'Basement'))}"></div>
<div class="field"><label>${esc(t('Level'))}</label><select name="level"><option value="up">${esc(t('Above the top floor'))}</option><option value="down">${esc(t('Below the lowest floor (basement)'))}</option></select></div>
<div class="field"><label>${esc(t('Copy the exterior walls'))}</label><input name="copy" type="checkbox" checked></div>
<div class="buttons"><button class="btn" value="cancel" formnovalidate>${esc(t('Cancel'))}</button><button class="btn primary" value="ok">${esc(t('Add'))}</button></div>`;
    return this.open(html, (fd) => {
      const levels = building.floors.map((f) => f.level);
      const up = fd.get('level') === 'up';
      const f = newFloor(fd.get('name'), up ? Math.max(...levels) + 1 : Math.min(...levels) - 1);
      if (fd.get('copy') === 'on') {
        const ref = building.floors.find((x) => x.level === (up ? Math.max(...levels) : Math.min(...levels)));
        f.walls = ref.walls.filter((w) => w.exterior).map((w) => ({ ...w, id: uid('w'), a: { ...w.a }, b: { ...w.b } }));
      }
      return f;
    });
  }

  askNumber(label, value) {
    const html = `<h2>${esc(label)}</h2><div class="field"><label>${esc(t('Value'))}</label><input name="v" type="number" step="0.01" value="${value}" autofocus></div>
<div class="buttons"><button class="btn" value="cancel" formnovalidate>${esc(t('Cancel'))}</button><button class="btn primary" value="ok">OK</button></div>`;
    return this.open(html, (fd) => parseFloat(fd.get('v')));
  }

  /** The share link to copy by hand, when the browser refuses the clipboard. */
  showLink(url) {
    const html = `<h2>${esc(t('Copy this link'))}</h2><p class="muted">${esc(t('The browser did not allow copying. Select the link and copy it (Ctrl/⌘ + C). The background image, the address and the names are not included.'))}</p>
<div class="field"><input name="link" readonly value="${esc(url)}" style="width:100%"></div>
<div class="buttons"><button class="btn primary" value="ok">${esc(t('Close'))}</button></div>`;
    return this.open(html, null, { onOpen: (form) => { const i = form.querySelector('input'); i.focus(); i.select(); } });
  }

  progress(title) {
    this.form.innerHTML = `<h2>${esc(title)}</h2><p id="progText" class="muted"></p><div class="progress"><div id="progBar"></div></div>`;
    if (!this.dlg.open) this.dlg.showModal();
    return (text, frac) => {
      const p = this.form.querySelector('#progText'), b = this.form.querySelector('#progBar');
      if (p) p.textContent = t(text);
      if (b && frac != null) b.style.width = `${Math.round(frac * 100)}%`;
    };
  }
}

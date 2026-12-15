// Dialogs: new project (templates, example, import), settings, buildings and floors, number prompt, progress.
import { CONSTRUCTION, WIRING, newProject, newFloor, uid } from '../core/model.js';
import { generateHouse, rectBuilding } from '../import/generate.js';
import { t } from './i18n.js';
import { STATUS, nextRevision } from '../output/documents.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export class Dialogs {
  constructor(dlg, form, app) {
    Object.assign(this, { dlg, form, app });
  }

  open(html, onSubmit, { onOpen } = {}) {
    this.form.innerHTML = html;
    // link every field's label to its control (a click on the label focuses it; screen readers read it)
    let n = 0;
    for (const fl of this.form.querySelectorAll('.field')) {
      const lab = fl.querySelector('label:not([for])'), ctl = fl.querySelector('input, select, textarea');
      if (lab && ctl && !lab.contains(ctl)) { ctl.id ||= `dlg-f${++n}`; lab.htmlFor = ctl.id; }
    }
    return new Promise((resolve) => {
      const done = (val) => { this.dlg.close(); this.form.onsubmit = null; this.form.onclick = null; resolve(val); };
      this.form.onsubmit = (e) => {
        e.preventDefault();
        const btn = e.submitter;
        if (btn?.value === 'cancel') return done(null);
        const r = onSubmit?.(new FormData(this.form), btn?.value);
        if (r !== false) done(r ?? true);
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

  /** Help: how to work with the drawing. */
  help() {
    const rows = [
      ['1 · 2 · 3', 'Mode: Floor plan (walls, doors, windows, rooms, furniture) · Points (outlets, lights, switches, panels) · Routes (groups and conduit routes).'],
      ['Click', 'Select what the mode works on. You do not have to hit the line: the nearest symbol or wall counts.'],
      ['Drag', 'Move the selection. Wall points snap to the nearest wall.'],
      ['Drag a wall', 'Floor plan: move it sideways; walls against it, rooms and points on it follow. Drag a corner handle to reshape. Doors and windows slide along their wall.'],
      ['Drag from the toolbar', 'Place a new point, furniture or panel where you drop it.'],
      ['Shift + click', 'Add to or remove from the selection.'],
      ['Ctrl/⌘ + click', 'Link or unlink a switch and a light: select one, then Ctrl/⌘ + click the other.'],
      ['Alt + drag', 'Floor plan: move a room outline on its own.'],
      ['V · W · D · N', 'Select · wall · door · window.'],
      ['Hover', 'Shows what a point is, its group and why it is there.'],
      ['Del', 'Delete the selection.'],
      ['R', 'Rotate furniture 90°.'],
      ['Ctrl/⌘ + Z / Y', 'Undo / redo.'],
      ['F · + · −', 'Fit the drawing · zoom in · zoom out. Scroll to zoom, drag the background or hold Space to pan.'],
      ['Esc', 'Back to Select.'],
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
 <button class="card" data-choice="import"><b>${esc(t('Import a floor plan'))}</b><span class="muted">${esc(t('Image or PDF, with or without dimensions. Walls, doors, windows and rooms are detected; room names are read when possible.'))}</span></button>
 <button class="card" data-choice="example"><b>${esc(t('Open the example'))}</b><span class="muted">${esc(t('A small one-storey house, imported from a floor plan.'))}</span></button>
 <button class="card" data-choice="template"><b>${esc(t('Start from a template'))}</b><span class="muted">${esc(t('A generated house from size, bedrooms and floors; adjust it afterwards.'))}</span></button>
 <button class="card" data-choice="empty"><b>${esc(t('Empty plan'))}</b><span class="muted">${esc(t('Draw walls and rooms yourself.'))}</span></button>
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

  async settings(project) {
    const s = project.settings;
    const sel = (name, map, cur) => `<select name="${name}">${Object.entries(map).map(([k, v]) => `<option value="${k}"${String(cur) === k ? ' selected' : ''}>${esc(t(v.label ?? v))}</option>`).join('')}</select>`;
    const chk = (name, v) => `<input type="checkbox" name="${name}"${v ? ' checked' : ''}>`;
    const stores = Object.entries(this.app.rules.catalog.stores);
    const html = `<h2>${esc(t('Settings'))}</h2>
<fieldset><legend>${esc(t('House and supply'))}</legend>
<div class="field"><label>${esc(t('Construction'))}</label>${sel('construction', CONSTRUCTION, s.construction)}</div>
<div class="field"><label>${esc(t('Wiring method'))}</label>${sel('wiring', WIRING, s.wiring)}</div>
<div class="field"><label>${esc(t('Ceiling height (m)'))}</label><input name="ceilingHeight" type="number" step="0.05" value="${s.ceilingHeight}"></div>
<div class="field"><label>${esc(t('Main fuse (A)'))}</label>${sel('mainFuse', { 16: '16 A', 20: '20 A', 25: '25 A', 35: '35 A', 50: '50 A', 63: '63 A' }, s.mainFuse)}</div>
<div class="field"><label>${esc(t('Phases'))}</label>${sel('phases', { 3: '3 (400 V)', 1: '1 (230 V)' }, s.phases)}</div>
<div class="field"><label>${esc(t('Earthing system'))}</label>${sel('earthing', { 'TN-C-S': 'TN-C-S', 'TN-S': 'TN-S', TT: 'TT' }, s.earthing)}</div>
</fieldset>
<fieldset><legend>${esc(t('Dimensioning (for the electrician)'))}</legend>
<div class="field"><label>${esc(t('Loop impedance at the meter, Zs (Ω)'))}</label><input name="zsSupply" type="number" step="0.01" min="0" placeholder="${esc(t('ask the grid operator'))}" value="${s.zsSupply ?? ''}"></div>
<div class="field"><label>${esc(t('Installation method of the cables'))}</label>${sel('installMethod', { auto: 'From the construction', A1: 'A1: conduit in an insulated wall', B1: 'B1: conduit in or on a wall', C: 'C: cable clipped on a wall' }, s.installMethod ?? 'auto')}</div>
<div class="field"><label>${esc(t('Groups bunched together near the panel'))}</label><input name="bundled" type="number" step="1" min="0" placeholder="${esc(t('0 = estimate'))}" value="${s.bundled || ''}"></div>
</fieldset>
<fieldset><legend>${esc(t('Solar PV and battery'))}</legend>
<div class="field"><label>${esc(t('Solar PV inverter (kW)'))}</label><input name="pvKw" type="number" step="0.1" min="0" placeholder="${esc(t('none'))}" value="${s.pvKw || ''}"></div>
<div class="field"><label>${esc(t('Home battery capacity (kWh)'))}</label><input name="batteryKwh" type="number" step="0.1" min="0" placeholder="${esc(t('none'))}" value="${s.batteryKwh || ''}"></div>
<div class="field"><label>${esc(t('Home battery power (kW)'))}</label><input name="batteryKw" type="number" step="0.1" min="0" placeholder="${esc(t('none'))}" value="${s.batteryKw || ''}"></div>
</fieldset>
<fieldset><legend>${esc(t('Choices'))}</legend>
<div class="field"><label>${esc(t('RCD strategy'))}</label>${sel('rcdStrategy', { grouped: 'Grouped RCDs (at least 2)', rcbo: 'RCBO per group' }, s.rcdStrategy)}</div>
<div class="field"><label>${esc(t('Window outlets'))}</label>${sel('windowControl', { switch: 'Switch at the entrance', timer: 'Timer in the consumer unit', smart: 'Smart relay', none: 'Not switched' }, s.windowControl)}</div>
<div class="field"><label>${esc(t('Outlet below the switch'))}</label>${sel('outletBelowSwitch', { none: 'Nowhere', kitchen_hall: 'Kitchen, hall and entrance', all: 'In every dry room' }, s.outletBelowSwitch)}</div>
<div class="field"><label>${esc(t('Wired smoke alarms (230 V)'))}</label>${chk('smokeWired', s.smokeWired)}</div>
<div class="field"><label>${esc(t('Ethernet (data outlets)'))}</label>${chk('data', s.data)}</div>
<div class="field"><label>${esc(t('Wi-Fi access points (PoE)'))}</label>${chk('accessPoints', s.accessPoints)}</div>
<div class="field"><label>${esc(t('EV charger'))}</label>${chk('ev', s.ev)}</div>
<div class="field"><label>${esc(t('EV load balancing'))}</label>${chk('evLoadBalancing', s.evLoadBalancing)}</div>
<div class="field"><label>${esc(t('Heat pump outdoor unit'))}</label>${sel('heatPump', { air_air: 'Air-to-air heat pump / air conditioner', air_water: 'Air-to-water heat pump', none: 'None' }, s.heatPump ?? 'none')}</div>
</fieldset>
<fieldset><legend>${esc(t('Drawings'))}</legend>
<div class="field"><label>${esc(t('Status'))}</label>${sel('drawingStatus', STATUS, project.drawingStatus ?? 'planning')}</div>
<div class="field"><label>${esc(t('New revision'))} ${esc(nextRevision(project))}</label><input name="revisionNote" placeholder="${esc(t('what changed (empty: no new revision)'))}"></div>
${(project.revisions ?? []).length ? `<p class="muted">${(project.revisions ?? []).map((r) => `${esc(r.rev)} ${esc(r.date)}: ${esc(r.note)}`).join('<br>')}</p>` : ''}
</fieldset>
<fieldset><legend>${esc(t('Stores in the shopping list'))}</legend>
${stores.map(([k, v]) => `<label style="margin-right:12px"><input type="checkbox" name="store_${k}"${s.stores.includes(k) ? ' checked' : ''}> ${esc(v.name)}</label>`).join('')}
</fieldset>
<p class="muted">${esc(t('Changes apply to the next suggestion run (press Suggest); your own edits are kept.'))}</p>
<div class="buttons"><button class="btn" value="cancel" formnovalidate>${esc(t('Cancel'))}</button><button class="btn primary" value="ok">${esc(t('Save'))}</button></div>`;
    return this.open(html, (fd) => {
      const out = {};
      for (const k of ['construction', 'wiring', 'rcdStrategy', 'windowControl', 'outletBelowSwitch', 'heatPump', 'earthing', 'installMethod']) out[k] = fd.get(k);
      out.zsSupply = parseFloat(fd.get('zsSupply')) > 0 ? parseFloat(fd.get('zsSupply')) : null;
      out.bundled = parseInt(fd.get('bundled'), 10) > 0 ? parseInt(fd.get('bundled'), 10) : 0;
      for (const k of ['pvKw', 'batteryKwh', 'batteryKw']) out[k] = parseFloat(fd.get(k)) > 0 ? parseFloat(fd.get(k)) : 0;
      for (const k of ['ceilingHeight', 'mainFuse', 'phases']) out[k] = parseFloat(fd.get(k));
      for (const k of ['smokeWired', 'data', 'accessPoints', 'ev', 'evLoadBalancing']) out[k] = fd.get(k) === 'on';
      out.stores = stores.map(([k]) => k).filter((k) => fd.get(`store_${k}`) === 'on');
      out.drawingStatus = fd.get('drawingStatus');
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
    const html = `<h2>${esc(t('Copy this link'))}</h2><p class="muted">${esc(t('The browser did not allow copying. Select the link and copy it (Ctrl/⌘ + C). The background image is not included.'))}</p>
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

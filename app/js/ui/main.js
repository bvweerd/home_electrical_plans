// Entry point of the editor: loads the rules and catalogue, restores the project and wires the UI.
import { load as parseYaml } from 'js-yaml';
import { Store, encodeShare, decodeShare } from './store.js';
import { Canvas } from './canvas.js';
import { SidePanel } from './panels.js';
import { Dialogs } from './dialogs.js';
import { importPlan } from './importer.js';
import { t, setLanguage, chooseLanguage, LANGUAGES, translateDom, language } from './i18n.js';
import { suggestProject, suggestRoom, suggestGeneration } from '../suggest/index.js';
import { analyse } from '../analysis/index.js';
import { reportHTML, REPORT_CSS } from '../output/report.js';
import { drawingSet, printableSet } from '../output/sheets.js';
import { elevationsSvg } from '../output/elevation.js';
import { pointSymbol } from '../output/symbols.js';
import { normalise, newProject, uid, floorsOf } from '../core/model.js';
import { allowRemoved } from '../core/removed.js';
import { POINT_TYPES } from '../core/types.js';
import { deleteIds } from './edit.js';
import { floorDxf } from '../output/dxf.js';
import { nextRevision } from '../output/documents.js';
import { host, key, dataUrl } from './host.js';
import { Shelf, bare, heal } from './shelf.js';
import { cloudMenu } from './cloudmenu.js';

/** The picture under the example, as its file names it: an address that holds only on the public site. */
const EXAMPLE_PICTURE = '../docs/img/example-floorplan.png';

const $ = (id) => document.getElementById(id);

const ICONS = {
  select: '<path d="M6 3l12 9-6 1 3 7-2 1-3-7-4 4z" fill="currentColor"/>',
  pan: '<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3" fill="none" stroke="currentColor" stroke-width="1.6"/>',
  wall: '<path d="M3 18h18M3 18V8h7v10" fill="none" stroke="currentColor" stroke-width="3"/>',
  door: '<path d="M4 20h4V6M8 20a14 14 0 0 1 12-12" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8 6v14" stroke="currentColor" stroke-width="2.4"/>',
  window: '<path d="M3 9h18M3 12h18M3 15h18" stroke="currentColor" stroke-width="1.4"/><path d="M3 7v10M21 7v10" stroke="currentColor" stroke-width="3"/>',
  room: '<rect x="4" y="5" width="16" height="14" fill="currentColor" opacity=".18" stroke="currentColor" stroke-width="1.6"/>',
  fixture: '<rect x="4" y="9" width="16" height="9" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M6 9V6h12v3" fill="none" stroke="currentColor" stroke-width="1.6"/>',
  panel: '<rect x="4" y="7" width="16" height="10" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M4 7h16v10z" fill="currentColor"/>',
  calibrate: '<path d="M3 16h18M3 13v6M21 13v6M7 16v-2M11 16v-3M15 16v-2" fill="none" stroke="currentColor" stroke-width="1.6"/>',
  building: '<path d="M3 20V10l9-6 9 6v10zM9 20v-6h6v6" fill="none" stroke="currentColor" stroke-width="1.6"/>',
};

/**
 * The three ways of working, as a drafter does them one after the other: draw the plan, place the points, then
 * check the routes. Each has its own tools, layers and side tab; nothing is lost when switching.
 */
const MODE_INFO = {
  plan: { label: 'Floor plan', layers: ['grid', 'background', 'rooms', 'fixtures', 'points', 'labels'], tab: 'props' },
  points: { label: 'Points', layers: ['grid', 'background', 'rooms', 'fixtures', 'points', 'labels'], tab: 'props' },
  routes: { label: 'Routes', layers: ['rooms', 'fixtures', 'points', 'labels', 'links', 'runs', 'data'], tab: 'groups' },
  site: { label: 'Site', layers: ['rooms', 'fixtures', 'points', 'labels'], tab: 'props' },
};

/** Point tools in the palette (the rest via the type list in the properties tab). */
const POINT_TOOLS = ['outlet', 'window_outlet', 'switch', 'switch2', 'ceiling', 'wall_light', 'appliance', 'fixed', 'outdoor_outlet', 'data', 'ap', 'smoke', 'doorbell', 'alarm', 'fibre'];

class App {
  constructor() {
    this.store = new Store(host ? new Shelf() : null);
    this.cloud = null; // in Nextcloud: the plans as files
    this.analysis = null;
    this.toolOpts = { wallThickness: 0.12, exterior: false, doorWidth: 0.9, windowWidth: 1.2 };
    this.dialogs = new Dialogs($('dlg'), $('dlgForm'), this);
    this.canvas = new Canvas($('canvas'), this.store, this);
    window.__canvas = this.canvas;
    this.canvas.layers = new Set(MODE_INFO[this.canvas.mode].layers);
    this.side = new SidePanel($('tabbody'), $('tabs'), this.store, this);
    this.canvas.svg.classList.add(`mode-${this.canvas.mode}`);
    this.store.on((what) => this.changed(what));
  }

  async start() {
    const params = new URLSearchParams(location.search);
    const lang = chooseLanguage(params.get('lang'), localStorage.getItem(key('hep.lang')), [host?.lang, ...(navigator.languages ?? [])].filter(Boolean));
    const [rooms, placement, catalog, why, labour] = await Promise.all(['rules/room_types.yaml', 'rules/placement.yaml', 'catalog/materials_se.yaml', 'rules/why.yaml', 'rules/labour.yaml'].map((u) => fetch(dataUrl(u)).then((r) => { if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.text(); }).then((s) => parseYaml(s))));
    this.rules = { rooms, placement, catalog, why, labour };
    await this.setLanguage(lang);
    this.buildTools();
    this.bindTop();
    // project: share link → autosave → welcome dialog with the example behind it
    window.addEventListener('pagehide', () => this.store.flush());
    if (host) { await this.startCloud(); return; }
    window.addEventListener('hashchange', () => { if (location.hash.startsWith('#p=')) location.reload(); });
    try { const own = Store.restore(); if (own) this.store.load(own); } catch { /* damaged autosave: start again */ }
    if (location.hash.startsWith('#p=')) {
      const clearHash = () => { if (location.hash) history.replaceState(null, '', location.pathname + location.search); };
      try {
        const shared = await decodeShare(location.hash.slice(3));
        const own = !!this.store.project;
        this.store.load(shared, { shared: true });
        this.store.onSaved = clearHash;
        if (own) this.toast(t('Plan loaded from the link. Your own plan is still saved; it is only replaced when you change this one.'), 7000);
        else this.toast(t('Plan loaded from the link.'));
      } catch { clearHash(); this.toast(t('The link could not be read.')); }
    }
    if (this.store.project) this.canvas.fit();
    else {
      await this.loadExample();
      this.newDialog({ first: true });
    }
  }

  /** In Nextcloud a plan carries the picture of the example with it. */
  withPicture(p) {
    if (this.picture) for (const { floor } of floorsOf(p)) if (floor.background?.src === EXAMPLE_PICTURE) floor.background.src = this.picture;
    return p;
  }

  /** In Nextcloud: the plan that was open here, else the latest file, else the example, which is no file until it is changed. */
  async startCloud() {
    const { store } = this, shelf = /** @type {Shelf} */ (store.shelf), last = shelf.last();
    $('btnSave').dataset.key = 'Download'; // plans are saved by themselves: this button makes a copy
    translateDom();
    const png = await (await fetch(new URL('../../examples/example-floorplan.png', import.meta.url))).blob();
    this.picture = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(png); });
    if (last) try { store.load(this.withPicture(shelf.read(last)), { id: last }); } catch { /* damaged: the file is still there */ }
    this.cloud = cloudMenu({
      button: $('cloud'), ext: '.elplan.json', folder: 'Electrical plans', plans: {
        id: () => shelf.id, project: () => store.project, keep: () => store.flush(), clean: (p) => this.withPicture(normalise(p)), bare,
        heal: (p, file) => { heal(p, file); if (p === store.project) this.canvas.render(); },
        list: () => shelf.ids().map((id) => ({ id, name: t(id === shelf.id ? store.project.name : shelf.read(id)?.name ?? 'Project') })),
        read: (id) => { const p = shelf.read(id); return p && normalise(p); },
        open: (id) => { store.load(shelf.read(id), { id }); this.canvas.fit(); },
        add: (p) => { store.load(p, { id: shelf.newId() }); this.canvas.fit(); },
        take: (p) => store.load(p, { same: true }),
        link: (id) => shelf.link(id), setLink: (id, link) => shelf.setLink(id, link),
        busy: () => store.gesture != null || $('dlg').open, fresh: () => this.newDialog(),
      },
    });
    if (!store.project && !await this.cloud.first()) {
      const p = this.withPicture(normalise(await (await fetch(dataUrl('app/examples/example.json'))).json()));
      suggestProject(p, this.rules);
      store.load(p, { shared: true });
      this.newDialog({ first: true });
    }
    this.canvas.fit();
    this.cloud.begin();
  }

  async setLanguage(code) {
    let dict = {};
    if (code !== 'en') { try { dict = await (await fetch(dataUrl(`app/i18n/${code}.json`))).json(); } catch { /* English */ } }
    setLanguage(code, dict);
    localStorage.setItem(key('hep.lang'), code);
    document.documentElement.lang = code;
    translateDom();
    const sel = $('lang');
    sel.innerHTML = Object.entries(LANGUAGES).map(([k, v]) => `<option value="${k}"${k === code ? ' selected' : ''}>${v}</option>`).join('');
    document.title = t('Home electrical plans');
    if (this.store.project) { this.buildTools(); this.recompute(); }
    this.cloud?.relabel();
  }

  // --- tools ---------------------------------------------------------------------------------------------
  buildTools() {
    const el = $('tools');
    const btn = (tool, arg, icon, label) => `<button class="tool" data-tool="${tool}" data-arg="${arg ?? ''}" title="${t(label)}">${icon}<span>${t(label)}</span></button>`;
    const svg = (inner, vb = '0 0 24 24') => `<svg viewBox="${vb}" aria-hidden="true">${inner}</svg>`;
    const sym = (type) => {
      const pt = POINT_TYPES[type];
      const wall = pt.mount === 'wall';
      return `<svg viewBox="-0.45 -0.15 0.9 0.9" aria-hidden="true">${wall ? '<line x1="-0.45" y1="0" x2="0.45" y2="0" stroke="currentColor" stroke-width="0.05" opacity=".4"/>' : ''}${pointSymbol({ x: 0, y: wall ? 0 : 0.3, h: wall ? 1 : null, angle: 90, sockets: pt.sockets }, pt.sym)}</svg>`;
    };
    const mode = this.canvas.mode;
    let h = btn('select', '', svg(ICONS.select), 'Select') + btn('pan', '', svg(ICONS.pan), 'Pan') + '<hr>';
    if (mode === 'plan') {
      h += btn('wall', '', svg(ICONS.wall), 'Wall') + btn('door', '', svg(ICONS.door), 'Door') + btn('window', '', svg(ICONS.window), 'Window') + btn('room', '', svg(ICONS.room), 'Room') + '<hr>';
      h += btn('fixture:', 'bed_double', svg(ICONS.fixture), 'Furniture') + btn('calibrate', '', svg(ICONS.calibrate), 'Scale');
    } else if (mode === 'points') {
      const short = { outlet: 'Outlet', window_outlet: 'Window outlet', switch: 'Switch', switch2: 'Two-way', ceiling: 'Ceiling', wall_light: 'Wall light', appliance: 'Appliance', fixed: 'Fixed', outdoor_outlet: 'Outdoor', data: 'Data', ap: 'Wi-Fi AP', smoke: 'Smoke alarm', doorbell: 'Doorbell', alarm: 'Alarm', fibre: 'Fibre' };
      for (const k of POINT_TOOLS) h += btn('point:', k, sym(k), short[k]);
      h += '<hr>' + btn('panel:', 'main', svg(ICONS.panel), 'Panel') + btn('fixture:', 'bed_double', svg(ICONS.fixture), 'Furniture');
    }
    el.innerHTML = h;
    const keys = { select: 'V', wall: 'W', door: 'D', window: 'N' };
    for (const b of el.querySelectorAll('[data-tool]')) if (keys[b.dataset.tool]) b.title += ` (${keys[b.dataset.tool]})`;
    this.modeBar();
    el.onclick = (e) => {
      const b = e.target.closest('[data-tool]');
      if (!b) return;
      if (this.paletteDragged) { this.paletteDragged = false; return; }
      this.canvas.setTool(b.dataset.tool, b.dataset.arg || null);
    };
    // drag a point, furniture or panel from the palette onto the drawing
    el.onpointerdown = (e) => {
      const b = e.target.closest('[data-tool]');
      if (!b || !['point:', 'fixture:', 'panel:'].includes(b.dataset.tool) || e.button !== 0) return;
      const tool = b.dataset.tool, arg = b.dataset.arg;
      const sx = e.clientX, sy = e.clientY;
      let on = false;
      const move = (ev) => {
        if (!on && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
        if (!on) { on = true; document.body.classList.add('dragging-tool'); }
        this.canvas.dragOver(tool, arg, ev);
      };
      const up = (ev) => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
        if (!on) return;
        if (ev.type === 'pointercancel') { document.body.classList.remove('dragging-tool'); this.canvas.dragOver(tool, arg, null); this.canvas.setTool('select'); return; }
        document.body.classList.remove('dragging-tool');
        this.paletteDragged = true;
        setTimeout(() => { this.paletteDragged = false; }, 0);
        if (this.canvas.dragOver(tool, arg, ev)) this.canvas.drop(tool, arg, ev);
        else this.canvas.setTool('select');
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    };
    this.onTool(this.canvas.tool, this.canvas.toolArg);
  }

  /** The mode switch above the drawing: Floor plan · Points · Routes (keys 1, 2, 3). */
  modeBar() {
    const el = $('modes');
    el.innerHTML = Object.entries(MODE_INFO).map(([k, m], i) => `<button data-mode="${k}" class="${k === this.canvas.mode ? 'on' : ''}" aria-pressed="${k === this.canvas.mode}" title="${t(m.label)} (${i + 1})"><kbd>${i + 1}</kbd>${t(m.label)}</button>`).join('');
    el.onclick = (e) => { const b = e.target.closest('[data-mode]'); if (b) this.setMode(b.dataset.mode); };
  }

  setMode(mode) {
    if (!MODE_INFO[mode] || mode === this.canvas.mode) return;
    const m = MODE_INFO[mode];
    this.canvas.layers = new Set(m.layers);
    for (const box of document.querySelectorAll('#layers [data-layer]')) box.checked = this.canvas.layers.has(box.dataset.layer);
    if (mode !== 'routes' && this.focusRun) this.focusRun = null;
    this.store.select([]);
    this.canvas.setMode(mode);
    this.buildTools();
    this.side.show(m.tab);
  }

  onTool(tool, arg) {
    for (const b of $('tools').querySelectorAll('[data-tool]')) {
      const on = b.dataset.tool === tool && (!b.dataset.arg || b.dataset.arg === arg || tool === 'fixture:' || tool === 'panel:');
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on);
    }
    const hints = {
      select: {
        plan: 'Drag a wall to move it, its corners to reshape; doors and windows slide along their wall. Rooms follow.',
        points: 'Click to select, drag to move. Shift adds to the selection. Ctrl/⌘ + click links a switch to a light.',
        routes: 'Click a point or a route to see its group and lengths. Drag a route line, a switch wire or (with no group shown) a data cable to move it (a corner point is added); double-click a corner point to remove it. A route to another floor has a riser (⇅) on each floor: drag it to move the riser.',
        site: 'Click a point to mark the next step: box and conduit → cable pulled → connected and tested. Click a room for its wall elevations.',
      }[this.canvas.mode],
      pan: 'Drag to pan. Scroll to zoom.',
      wall: 'Click the corners of the wall. Double-click or Enter ends it.',
      door: 'Click on a wall to add a door.', window: 'Click on a wall to add a window.',
      room: 'Click inside closed walls; Shift + drag for a rectangle.',
      calibrate: 'Click both ends of a known length.',
    };
    $('hint').textContent = t(hints[tool] ?? (tool.startsWith('point:') ? 'Click to place; wall points snap to the wall.' : 'Click to place.'));
    if (!this.store.selected.size) this.side.render();
  }

  // --- top bar -------------------------------------------------------------------------------------------
  bindTop() {
    $('btnNew').onclick = () => this.newDialog();
    $('btnOpen').onclick = () => $('fileOpen').click();
    $('fileOpen').onchange = async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try { this.store.load(this.withPicture(normalise(JSON.parse(await f.text())))); this.canvas.fit(); this.toast(t('Opened.')); } catch { this.toast(t('This file is not a plan.')); }
      e.target.value = '';
    };
    $('btnSave').onclick = () => this.download(`${this.fileName(this.store.project.name)}.json`, JSON.stringify(this.store.project, null, 1), 'application/json');
    $('btnShare').onclick = async () => {
      const s = await encodeShare(this.store.project);
      const url = `${host?.share ?? location.origin + location.pathname}#p=${s}`;
      try { await navigator.clipboard.writeText(url); this.toast(t('Link copied (without the background image, the address and the names).')); } catch { this.dialogs.showLink(url); }
    };
    $('btnUndo').onclick = () => this.store.undo();
    $('btnRedo').onclick = () => this.store.redo();
    $('btnSuggest').onclick = () => this.suggest();
    $('btnSettings').onclick = () => this.settings();
    $('btnReport').onclick = () => this.report();
    $('btnDrawings').onclick = () => this.drawings();
    $('btnDxf').onclick = () => {
      const b = this.store.building, f = this.store.floor;
      this.download(`${this.fileName(this.store.project.name, b.name, f.name)}.dxf`, floorDxf(this.store.project, b, f, this.analysis, { t }), 'image/vnd.dxf');
    };
    $('btnHelp').onclick = () => this.dialogs.help();
    window.addEventListener('keydown', (e) => { if (e.key === '?' && !e.target.closest('input, textarea, select, dialog')) this.dialogs.help(); });
    $('lang').onchange = (e) => {
      // the choice wins from ?lang= in the address, also after a reload
      const u = new URL(location.href);
      u.searchParams.delete('lang');
      history.replaceState(null, '', u);
      this.setLanguage(e.target.value);
    };
    $('projectName').onchange = (e) => this.store.commit((p) => { p.name = e.target.value || t('Project'); });
    $('zoomIn').onclick = () => this.canvas.zoom(1.25);
    $('zoomOut').onclick = () => this.canvas.zoom(0.8);
    $('zoomFit').onclick = () => this.canvas.fit();
    $('fileImport').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) this.runImport(f); };
    const L = [['grid', 'Grid'], ['background', 'Background'], ['rooms', 'Rooms'], ['fixtures', 'Furniture'], ['points', 'Points'], ['labels', 'Labels'], ['links', 'Switch links'], ['runs', 'Conduit routes'], ['data', 'Data cables']];
    $('layers').innerHTML = L.map(([k, l]) => `<label><input type="checkbox" data-layer="${k}"${this.canvas.layers.has(k) ? ' checked' : ''}> <span data-t>${l}</span></label>`).join('');
    translateDom($('layers'));
    $('layersToggle').onclick = (e) => { const open = $('layersBox').classList.toggle('open'); e.currentTarget.setAttribute('aria-expanded', open); };
    $('layers').onchange = (e) => {
      const k = e.target.dataset.layer;
      if (e.target.checked) this.canvas.layers.add(k); else this.canvas.layers.delete(k);
      this.canvas.render();
    };
  }

  async settings() {
    const s = await this.dialogs.settings(this.store.project);
    if (s && s !== true) {
      const { drawingStatus, revisionNote, details, north, ...settings } = s;
      this.store.commit((p) => {
        // asked for (again) in the settings: an earlier deletion of its suggestion no longer counts
        const again = [['rule:ev', 'ev'], ['rule:heat_pump', 'heatPump'], ['rule:appliance.fan', 'ventilation'], ['rule:pv_inverter', 'pvKw'], ['rule:battery', 'batteryKwh'], ['rule:battery', 'batteryKw']].filter(([, k]) => settings[k] !== p.settings[k]).map(([rule]) => rule);
        for (const { floor } of floorsOf(p)) allowRemoved(floor, again);
        Object.assign(p.settings, settings);
        p.drawingStatus = drawingStatus;
        if (north == null) delete p.north; else p.north = north;
        if (Object.keys(details).length) p.details = details; else delete p.details;
        if (revisionNote) (p.revisions ??= []).push({ rev: nextRevision(p), date: new Date().toISOString().slice(0, 10), note: revisionNote });
        // the inverter and battery connections follow their settings at once (other suggestions wait for Suggest)
        suggestGeneration(p);
      });
      this.toast(t('Settings saved. Press Suggest to apply them to the suggestions.'));
    }
  }

  async newDialog(opts = {}) {
    const r = await this.dialogs.newProject(opts);
    if (!r) return;
    if (r === 'import') return this.importFile({ fresh: true });
    if (r === 'example') return this.loadExample(true);
    this.store.load(r);
    if (r.buildings[0].floors[0].rooms.length) this.suggest();
    else this.setMode('plan');
    this.canvas.fit();
  }

  async loadExample(suggest = true) {
    const p = this.withPicture(await (await fetch(dataUrl('app/examples/example.json'))).json());
    this.store.load(p);
    if (suggest) this.suggest({ quiet: true });
    this.canvas.fit();
  }

  importFile({ fresh = false } = {}) { this.importFresh = fresh; $('fileImport').click(); }

  async runImport(file) {
    const prog = this.dialogs.progress(t('Importing the floor plan'));
    try {
      const { floor, det } = await importPlan(file, this.rules, { onProgress: prog });
      this.dialogs.close();
      const named = floor.rooms.filter((r) => r.name).length;
      if (this.importFresh || !this.store.project) {
        const p = newProject(file.name.replace(/\.[^.]+$/, ''));
        floor.id = p.buildings[0].floors[0].id;
        p.buildings[0].floors[0] = floor;
        this.store.load(p);
      } else {
        // replace the current floor's content (keeps the building), as one undo step
        this.store.commit(() => {
          const f = this.store.floor;
          Object.assign(f, { background: floor.background, walls: floor.walls, openings: floor.openings, rooms: floor.rooms, fixtures: floor.fixtures, points: [], panels: [], removed: [] });
        });
      }
      this.setMode('plan');
      this.canvas.fit();
      this.toast(t('{w} walls, {o} doors and windows, {r} rooms found ({n} named). Check the scale with the Scale tool, then the room types.', { w: det.walls.length, o: det.openings.length, r: floor.rooms.length, n: named }), 7000);
      this.side.show('props');
    } catch (e) {
      this.dialogs.close();
      console.error(e);
      this.toast(t('The floor plan could not be read: {e}', { e: e.message }), 6000);
    }
  }

  async suggest({ quiet = false } = {}) {
    // rooms without a type: ask instead of guessing
    const open = quiet ? [] : [...floorsOf(this.store.project)].filter((x) => x.floor.rooms.some((r) => !r.type));
    const types = open.length ? await this.dialogs.roomTypes(open) : {};
    if (!types) return;
    // own work = anything the user placed or changed (pinned); only then is "kept" worth saying
    const floors = () => [...floorsOf(this.store.project)].map((x) => x.floor);
    const own = floors().some((f) => [...f.points, ...f.panels].some((o) => o.pinned || o.origin === 'user'));
    this.store.commit((p) => {
      for (const { floor } of floorsOf(p)) for (const r of floor.rooms) r.type ??= types[r.id] ?? null;
      suggestProject(p, this.rules);
    }, 'suggest');
    if (quiet) return;
    const n = floors().reduce((s, f) => s + f.points.length, 0), g = this.analysis?.plan.boards.reduce((s, b) => s + b.circuits.length, 0) ?? 0;
    const unknown = floors().reduce((s, f) => s + f.rooms.filter((r) => !r.type).length, 0);
    if (unknown) { this.toast(t('Suggested: {n} points in {g} groups. {k} rooms without a type stayed empty; choose their type and press Suggest again.', { n, g, k: unknown }), 7000); return; }
    this.toast(own ? t('Suggestions updated. Your own and edited objects were kept.') : t('Suggested: {n} points in {g} groups. Everything can be changed.', { n, g }));
  }

  /** Suggest again for one room; everything outside it stays as it is. */
  suggestRoom(id) {
    const fd = this.store.find(id);
    if (!fd) return;
    if (!fd.obj.type) { this.toast(t('Choose the type of the room first.')); return; }
    const mine = () => this.store.floor.points.filter((p) => p.roomId === id);
    this.store.commit((p) => suggestRoom(p, id, this.rules), 'suggest');
    const linked = new Set([...floorsOf(this.store.project)].flatMap((x) => x.floor.points.flatMap((p) => p.controls ?? [])));
    const loose = this.store.project.settings.windowControl === 'switch' && mine().some((p) => p.type === 'window_outlet' && !linked.has(p.id));
    this.toast(`${t('Suggested for this room: {n} points. The other rooms did not change.', { n: mine().length })}${loose ? ` ${t('Its window outlets are not on the switch for the window outlets yet.')}` : ''}`, loose ? 7000 : 3500);
  }

  /** A file name from names that may be default (translated) names; characters file systems refuse are replaced. */
  fileName(...parts) {
    return parts.filter(Boolean).map((p) => t(p)).join(' - ').replace(/[\\/:*?"<>|]+/g, '_').trim();
  }

  deleteSelected() {
    const ids = [...this.store.selected];
    this.store.commit((p) => deleteIds(p, ids));
    this.store.select([]);
  }

  focusIds(ids, { keepTab = false } = {}) {
    const found = ids.map((id) => this.store.find(id)).filter(Boolean);
    if (!found.length) return;
    const f = found[0];
    if (f.floor !== this.store.floor) this.store.setFloor(f.building.id, f.floor.id);
    this.store.select(found.map((x) => x.obj.id));
    if (!keepTab) this.side.show('props');
  }

  // --- reactions -----------------------------------------------------------------------------------------
  changed(what) {
    const st = this.store;
    $('projectName').value = st.project?.name ?? '';
    $('btnUndo').disabled = !st.undoStack.length;
    $('btnRedo').disabled = !st.redoStack.length;
    if (what !== 'select' && what !== 'floor') this.cloud?.changed();
    if (what === 'select') { this.canvas.render(); if (this.side.tab === 'props') this.side.render(); return; }
    if (what === 'floor' || what === 'load') { this.floorBar(); }
    if (what === 'load') this.canvas.setTool('select');
    this.recompute();
  }

  recompute() {
    try { this.analysis = analyse(this.store.project, this.rules); } catch (e) { console.error(e); this.analysis = null; }
    this.floorBar();
    this.canvas.render();
    this.side.render();
  }

  floorBar() {
    const st = this.store;
    if (!st.project) return;
    let h = '';
    for (const b of st.project.buildings) {
      h += `<span class="bname">${escapeHtml(t(b.name))}</span>`;
      for (const f of b.floors.slice().sort((x, y) => x.level - y.level)) h += `<button class="chip${f === st.floor ? ' on' : ''}" data-b="${b.id}" data-f="${f.id}">${escapeHtml(t(f.name))}</button>`;
    }
    h += `<button class="chip" data-add="floor" title="${t('Add a floor to this building')}">+ ${t('Floor')}</button><button class="chip" data-add="building">+ ${t('Building')}</button>`;
    if (st.floor.points.length || st.floor.walls.length) h += `<button class="chip" data-add="import" title="${t('Replace this floor with an imported plan')}">${t('Import plan')}</button>`;
    else h += `<button class="chip on" data-add="import">${t('Import plan')}</button>`;
    if (st.project.buildings.length > 1 && st.building !== st.project.buildings[0]) h += `<button class="chip" data-add="delbuilding">✕ ${t('Remove building')}</button>`;
    const el = $('floorbar');
    el.innerHTML = h;
    el.onclick = async (e) => {
      const c = e.target.closest('[data-f]');
      if (c) { st.setFloor(c.dataset.b, c.dataset.f); this.canvas.fit(); return; }
      const a = e.target.closest('[data-add]')?.dataset.add;
      if (a === 'floor') {
        const f = await this.dialogs.addFloor(st.building);
        if (f && f !== true) { st.commit(() => st.building.floors.push(f)); st.setFloor(st.building.id, f.id); this.canvas.fit(); }
      } else if (a === 'building') {
        const b = await this.dialogs.addBuilding(st.project);
        if (b && b !== true) {
          st.commit((p) => p.buildings.push(b));
          st.setFloor(b.id, b.floors[0].id);
          this.suggest({ quiet: true });
          this.canvas.fit();
        }
      } else if (a === 'import') this.importFile();
      else if (a === 'delbuilding' && confirm(t('Remove this building and everything in it?'))) {
        const id = st.building.id;
        st.commit((p) => { p.buildings = p.buildings.filter((b) => b.id !== id); });
        st.setFloor(st.project.buildings[0].id);
        this.canvas.fit();
      }
    };
  }

  report() {
    if (!this.analysis) return;
    this.openPrintable(this.fileName(this.store.project.name), reportHTML(this.store.project, this.analysis, this.rules, { t }));
  }

  /** The drawing set on A3 sheets, at a true scale. */
  drawings() {
    if (!this.analysis) return;
    const title = `${t(this.store.project.name)} – ${t('Drawings')}`;
    this.openPrintable(this.fileName(title), printableSet(drawingSet(this.store.project, this.analysis, this.rules, { t }), title, t));
  }

  /** Wall elevations of a room in a new window (to print or take to site). */
  elevations(roomId) {
    const fd = this.store.find(roomId);
    if (!fd || fd.kind !== 'rooms') return;
    const title = `${t(this.store.project.name)} · ${t(fd.floor.name)} · ${fd.obj.name ?? t(fd.obj.type ?? '')}`;
    this.openPrintable(this.fileName(title), `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>${REPORT_CSS}</style></head><body><h2>${escapeHtml(t('Wall elevations'))}</h2>${elevationsSvg(this.store.project, fd.floor, fd.obj, this.rules, { t, title })}</body></html>`);
  }

  /** Show an HTML document in a new window with a print button; a download when the browser blocks the window. */
  openPrintable(name, html) {
    const w = window.open('', '_blank');
    if (!w) { this.download(`${name}.html`, html, 'text/html'); return; }
    // relative URLs resolve against the app; the button is wired from here because the policy blocks inline handlers
    w.document.open();
    // (Nextcloud allows no <base>; the documents hold no addresses of files)
    w.document.write(html.replace('<head>', host ? '<head>' : `<head><base href="${location.href.replace(/[^/]*$/, '')}">`).replace('<body>', `<body><p class="noprint"><button id="print">${t('Print / save as PDF')}</button></p>`));
    w.document.close();
    w.document.getElementById('print').onclick = () => w.print();
  }

  /** Show one group's conduit route on the plan (the others faded), with lengths; null shows all. */
  showRun(key) {
    this.focusRun = key;
    this.side.selGroup = key;
    if (key) this.side.selTest = null;
    if (key) {
      this.canvas.layers.add('runs');
      const box = document.querySelector('#layers [data-layer="runs"]');
      if (box) box.checked = true;
      const c = this.analysis?.plan.boards.flatMap((b) => b.circuits).find((x) => x.key === key);
      if (c?.points.length) this.focusIds(c.points, { keepTab: true });
    }
    this.canvas.render();
    this.side.render();
  }

  // --- helpers -------------------------------------------------------------------------------------------
  download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name.replace(/[\\/:*?"<>|]+/g, '_');
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  toast(msg, ms = 3500) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('on');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => el.classList.remove('on'), ms);
  }
  status(s) { $('status').textContent = s; }
  askNumber(label, v) { return this.dialogs.askNumber(label, v); }
}

const escapeHtml = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const app = new App();
window.__app = app;
app.start().catch((e) => { console.error(e); document.body.insertAdjacentHTML('afterbegin', `<p style="color:#b42318;padding:12px">Could not start: ${escapeHtml(e.message)}</p>`); });

export { uid, normalise, language };

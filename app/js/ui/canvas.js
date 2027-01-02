// The drawing canvas: pan/zoom, rendering of the current floor (output/drawing.js markup) and the tools.
import { renderFloor, textsOf, floorBounds, DRAWING_CSS, PROGRESS, PROGRESS_ORDER } from '../output/drawing.js';
import { marksSvg } from './notes.js';
import { POINT_TYPES, FIXTURE_TYPES, ROOM_TYPES, isSwitch, canSwitch } from '../core/types.js';
import { dist, centroid, closestOnSegment, sub, dot, pointInPoly } from '../core/geom.js';
import { openingCentre } from '../suggest/roomgeo.js';
import { roomAt } from '../import/rooms.js';
import { makePoint, moveObject, snapAt, snapDraw, addWall, addOpening, addFixture, addRoom, addPanel, scaleFloor, pin, jointAt, moveJoint, moveWall, followWalls, snapFloor, restoreFloor, roomAtPoint } from './edit.js';
import { snapObjects, copyObjects, pasteObjects, moveGroup, objectsIn } from './arrange.js';
import { prefs } from './prefs.js';
import { positionOf, nameOf, nudge, roundPosition, resizeOpening, resizeFixture, sidesOf, objectsByRoom } from './position.js';
import { t } from './i18n.js';
import { align, spaces, placeBar } from './common/onplan.js';
import { explain } from '../core/why.js';
import { floorsOf } from '../core/model.js';

const LAYERS = ['grid', 'background', 'rooms', 'fixtures', 'points', 'labels', 'links', 'runs', 'data'];

/** What can be clicked in each mode, and what can be dragged (rooms only with Ctrl/⌘: they follow the walls). */
const MODES = {
  plan: { pick: ['walls', 'openings', 'rooms', 'fixtures'], drag: ['walls', 'openings', 'fixtures'] },
  points: { pick: ['points', 'panels', 'fixtures'], drag: ['points', 'panels', 'fixtures'] }, // rooms and walls only in the floor-plan mode
  routes: { pick: ['points', 'panels'], drag: [] },
  site: { pick: ['points'], drag: [] },
};
/** What a lock in the list of layers holds: it is not picked in the drawing. */
const LOCKS = { walls: 'walls', openings: 'walls', rooms: 'rooms', fixtures: 'fixtures', points: 'points', panels: 'points' };
const SCREEN = 96 / 0.0254; // px per metre at scale 1:1
const RULER = 20; // px
const STEPS = [0.01, 0.02, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 50, 100];
const num = (v) => (Math.abs(v) < 1e-9 ? '0' : String(Math.round(v * 100) / 100));

export class Canvas {
  constructor(svg, store, app) {
    Object.assign(this, { svg, store, app });
    this.view = { x: 0, y: 0, k: 60 }; // screen px = (world − x) × k
    this.layers = new Set(LAYERS);
    this.mode = 'points'; // plan | points | routes: what is clicked and dragged (see MODES)
    this.tool = 'select';
    this.toolArg = null;
    this.draft = null;     // wall polyline / calibration points
    this.hover = null;
    this.drag = null;
    this.locked = new Set(); // names in LOCKS, and 'runs'
    this.touches = new Map(); // the fingers on the drawing
    this.typed = '';       // a length typed while drawing or dragging
    this.measure = null;   // { a, b, done } of the measuring tool
    this.mark = null;      // where a drawing tool snaps to
    this.bind();
  }

  // --- coordinates ---------------------------------------------------------------------------------------
  toWorld(e) {
    const r = this.svg.getBoundingClientRect();
    return { x: (e.clientX - r.left) / this.view.k + this.view.x, y: (e.clientY - r.top) / this.view.k + this.view.y };
  }
  fit() {
    const f = this.store.floor;
    this.fitBox(floorBounds(f, 1.2, { background: !f.walls.length })); // the drawn plan, not the margins of the imported image
    this.home = { ...this.view };
  }
  /** Show what is selected as large as it fits, with some room round it. */
  fitSelection() {
    const b = this.selectionBox();
    this.app.showPlan?.();
    if (!b) { this.fit(); return; }
    const pad = Math.max(1, (b.x1 - b.x0) * 0.15, (b.y1 - b.y0) * 0.15);
    this.fitBox({ x: b.x0 - pad, y: b.y0 - pad, w: b.x1 - b.x0 + 2 * pad, h: b.y1 - b.y0 + 2 * pad });
  }
  fitBox(b) {
    const r = this.svg.getBoundingClientRect();
    if (!r.width || !r.height) return; // behind the large panel of a phone: fit() again when it shows
    const wide = matchMedia('(max-width: 900px)').matches ? r.width : r.width - 44; // the zoom buttons stand beside the plan; on a phone in a row above it
    this.view.k = Math.min(600, wide / b.w, r.height / b.h);
    this.view.x = b.x - (wide / this.view.k - b.w) / 2;
    this.view.y = b.y - (r.height / this.view.k - b.h) / 2;
    this.render();
  }
  /** The scale on the screen: 1:50 gives 50. */
  get scale() { return SCREEN / this.view.k; }
  set scale(n) { this.zoom(SCREEN / n / this.view.k); }
  zoom(f, cx, cy) {
    const r = this.svg.getBoundingClientRect();
    cx ??= r.width / 2; cy ??= r.height / 2;
    const wx = cx / this.view.k + this.view.x, wy = cy / this.view.k + this.view.y;
    this.view.k = Math.max(8, Math.min(600, this.view.k * f));
    this.view.x = wx - cx / this.view.k; this.view.y = wy - cy / this.view.k;
    this.render();
  }

  setMode(mode) {
    this.mode = mode;
    for (const m of Object.keys(MODES)) this.svg.classList.toggle(`mode-${m}`, m === mode);
    this.setTool('select');
  }

  /** The kinds that can be picked now: what the mode works on, is shown and is not locked. */
  picks(what = 'pick') {
    return MODES[this.mode][what].filter((k) => !this.locked.has(LOCKS[k]) && (LOCKS[k] === 'walls' || this.layers.has(LOCKS[k])));
  }
  /** Snapping is on, and the key that frees it (Ctrl/⌘) is not held. */
  snaps(e) { return prefs.snap && !(e && (e.ctrlKey || e.metaKey)); }

  setTool(tool, arg = null) {
    this.tool = tool; this.toolArg = arg; this.draft = null; this.hover = null; this.measure = null; this.mark = null; this.typed = '';
    this.svg.classList.toggle('tool-select', tool === 'select');
    this.svg.classList.toggle('tool-draw', tool !== 'select');
    this.app.onTool?.(tool, arg); if (tool !== 'select') this.app.showPlan?.();
    this.render();
  }

  // --- rendering -----------------------------------------------------------------------------------------
  /** Where the texts stand. Worked out once per change of the plan; while something is dragged the others keep their place. */
  texts(floor, analysis) {
    const { store, layers } = this, busy = this.drag && !this.drag.pan;
    if (busy && this.placed?.id === floor.id) {
      const { points, rooms, fixtures } = this.placed.texts, still = (m) => new Map([...m].filter(([id]) => !store.selected.has(id)));
      return { points: still(points), rooms, fixtures: still(fixtures) };
    }
    const key = JSON.stringify([floor, [...layers], document.documentElement.lang], (k, v) => (k === 'background' ? undefined : v));
    if (this.placed?.key !== key || this.placed.analysis !== analysis) this.placed = { id: floor.id, key, analysis, texts: textsOf(floor, { layers, analysis, t }) };
    return this.placed.texts;
  }
  render() {
    const { store } = this;
    if (!store.project) return;
    const b = store.building, f = store.floor;
    const an = this.app.analysis;
    const scene = renderFloor(store.project, b, f, { analysis: an, layers: this.layers, selected: store.selected, t, focus: this.app.focusRun ?? null, progress: this.mode === 'site', print: true, texts: this.texts(f, an) });
    const v = this.view;
    let overlay = '';
    // one selected object: its distances to the corners and its handles. A wall: its corner handles and the
    // lengths of it and the walls against it
    if (store.selected.size === 1) {
      const id = [...store.selected][0];
      const w = f.walls.find((x) => x.id === id);
      if (w) {
        const near = f.walls.filter((o) => o !== w && [o.a, o.b].some((e) => closestOnSegment(e, w.a, w.b).d < (w.thickness + o.thickness) / 2 + 0.03));
        for (const o of [w, ...near]) overlay += this.dim(o.a, o.b, o.thickness / 2 * v.k + 12, o === w);
        if (this.mode === 'plan') overlay += ['a', 'b'].map((k) => `<circle class="handle" data-handle="${k}" data-wall="${w.id}" cx="${w[k].x}" cy="${w[k].y}" r="${7 / v.k}" stroke-width="${2 / v.k}"/><text class="handle-label" x="${w[k].x + 9 / v.k}" y="${w[k].y - 9 / v.k}" font-size="${11 / v.k}" stroke-width="${3 / v.k}">${k.toUpperCase()}</text>`).join('');
      }
      const fd = !w && store.find(id);
      if (fd?.floor === f && this.picks('drag').includes(fd.kind)) overlay += this.positionOverlay(f, fd.kind, fd.obj);
    }
    if (this.draft?.pts?.length) {
      const pts = [...this.draft.pts, this.draft.cursor].filter(Boolean);
      overlay += `<polyline class="draft" stroke-width="${2 / v.k}" points="${pts.map((p) => `${p.x},${p.y}`).join(' ')}"/>`;
      if (this.draft.cursor && pts.length >= 2) {
        const a = pts[pts.length - 2], c = this.draft.cursor;
        overlay += `<text x="${(a.x + c.x) / 2}" y="${(a.y + c.y) / 2 - 8 / v.k}" font-size="${12 / v.k}" text-anchor="middle" fill="currentColor">${this.typed ? `${this.typed}▏` : dist(a, c).toFixed(2)} m</text>`;
      }
    }
    if (this.drag?.box && this.drag.moved) {
      const { a, c } = this.drag.box;
      overlay += `<rect class="marquee" stroke-width="${1.5 / v.k}" x="${Math.min(a.x, c.x)}" y="${Math.min(a.y, c.y)}" width="${Math.abs(c.x - a.x)}" height="${Math.abs(c.y - a.y)}"/>`;
    }
    if (this.typed && this.drag) { const p = this.pointer ?? this.drag.start; overlay += `<text class="typed" x="${p.x + 14 / v.k}" y="${p.y - 12 / v.k}" font-size="${14 / v.k}" stroke-width="${4 / v.k}">${this.typed}▏ m</text>`; }
    if (this.measure) overlay += `<g class="measure">${this.dim(this.measure.a, this.measure.b, 0.01, true)}</g>` + this.markSvg(this.measure.a) + (this.measure.done ? this.markSvg(this.measure.b) : '');
    if (this.mark) overlay += this.markSvg(this.mark);
    if (this.draft?.rect) {
      const { a, c } = this.draft.rect;
      overlay += `<rect class="draft" stroke-width="${2 / v.k}" x="${Math.min(a.x, c.x)}" y="${Math.min(a.y, c.y)}" width="${Math.abs(c.x - a.x)}" height="${Math.abs(c.y - a.y)}"/>`;
    }
    if (this.hover && this.tool.startsWith('point:')) {
      const p = makePoint(f, this.toolArg, this.hover);
      if (p) overlay += `<g class="ghost">${renderFloor(this.store.project, b, { ...f, walls: [], openings: [], rooms: [], fixtures: [], panels: [], points: [p], background: null }, { layers: new Set(['points']), t })}</g>`;
    }
    if (this.hover && (this.tool === 'door' || this.tool === 'window' || this.tool.startsWith('fixture:'))) overlay += this.buildGhost(f, b);
    overlay += marksSvg(store.project, f, v.k) + this.guidesSvg();
    this.size = this.svg.getBoundingClientRect();
    const grid = this.layers.has('grid') ? this.gridSvg() : '';
    if (this.mode === 'routes') overlay += this.routeOverlay();
    this.svg.innerHTML = `<style>${DRAWING_CSS}</style><g transform="scale(${v.k}) translate(${-v.x} ${-v.y})">${grid}<g id="scene">${scene}</g><g id="overlay">${overlay}</g></g>${this.rulersSvg()}`;
    this.showFaint();
    this.bar();
    this.app.onView?.();
  }

  /** A small mark where a tool snaps to: a square at a wall end or corner, a ring on a line, a cross on the grid. */
  markSvg({ x, y, kind }) {
    const k = this.view.k, r = 5 / k, w = 1.5 / k;
    if (kind === 'end') return `<rect class="mark" stroke-width="${w}" x="${x - r}" y="${y - r}" width="${2 * r}" height="${2 * r}"/>`;
    if (kind === 'line') return `<circle class="mark" stroke-width="${w}" cx="${x}" cy="${y}" r="${r}"/>`;
    return `<path class="mark" stroke-width="${w}" d="M${x - r} ${y}H${x + r}M${x} ${y - r}V${y + r}"/>`;
  }

  /** Routes: the group under the pointer stands out, the others are faint, as long as no group is chosen. */
  hint(key) {
    if (key === (this.hinted ?? null)) return;
    this.hinted = key;
    this.showFaint();
  }
  showFaint() {
    const key = this.mode === 'routes' && !this.app.focusRun ? this.hinted : null;
    if (!key && !this.fainted) return;
    this.fainted = !!key;
    const by = this.app.analysis?.plan.byPoint;
    for (const el of this.svg.querySelectorAll('.runs .bundle')) el.classList.toggle('faint', !!key && !el.dataset.keys.split('\n').includes(key));
    for (const el of this.svg.querySelectorAll('.runs [data-circuit]')) el.classList.toggle('faint', !!key && el.dataset.circuit !== key);
    for (const el of this.svg.querySelectorAll('.sym[data-id]')) { const c = by?.get(el.dataset.id)?.key; el.classList.toggle('faint', !!key && !!c && c !== key); }
  }

  /** What is selected on this floor and can be worked on here: [{ kind, obj }]. */
  selection() {
    const st = this.store, can = this.picks();
    return [...st.selected].map((id) => st.find(id)).filter((x) => x?.floor === st.floor && can.includes(x.kind));
  }
  /** The box round all that is selected on this floor, or null. */
  selectionBox() {
    const st = this.store, boxes = [...st.selected].map((id) => st.find(id)).filter((x) => x?.floor === st.floor).map((x) => this.boxOf(x.floor, x.kind, x.obj)).filter(Boolean);
    return boxes.length ? { x0: Math.min(...boxes.map((b) => b.x0)), x1: Math.max(...boxes.map((b) => b.x1)), y0: Math.min(...boxes.map((b) => b.y0)), y1: Math.max(...boxes.map((b) => b.y1)) } : null;
  }

  /** The bar of buttons at what is selected; not while it is dragged. */
  bar() {
    const bar = this.svg.parentElement?.querySelector('#actbar');
    if (!bar) return;
    const sel = this.tool === 'select' && !this.drag && (this.mode === 'plan' || this.mode === 'points') ? this.selection() : [];
    if (!sel.length) { bar.hidden = true; return; }
    const some = (...kinds) => sel.some((x) => kinds.includes(x.kind));
    const show = (act, on) => { bar.querySelector(`[data-act=${act}]`).hidden = !on; };
    show('duplicate', some('points', 'fixtures', 'openings')); show('rotate', some('fixtures'));
    show('align', sel.filter((x) => !['walls', 'rooms'].includes(x.kind)).length > 1);
    const r = this.size, v = this.view, box = this.selectionBox();
    placeBar(bar, box && { left: r.left + (box.x0 - v.x) * v.k, right: r.left + (box.x1 - v.x) * v.k, top: r.top + (box.y0 - v.y) * v.k, bottom: r.top + (box.y1 - v.y) * v.k }, this.svg, 34);
    if (!bar.hidden) this.clearNames(bar, r, box && { x0: (box.x0 - v.x) * v.k, x1: (box.x1 - v.x) * v.k, y0: (box.y0 - v.y) * v.k, y1: (box.y1 - v.y) * v.k });
  }
  /** Move the bar when it stands on the name of a room and there is a free place at another side. */
  clearNames(bar, r, box) {
    if (!box) return;
    const names = [...this.svg.querySelectorAll('.roomlabel')].map((x) => x.getBoundingClientRect()), w = bar.offsetWidth, h = bar.offsetHeight, gap = 34;
    const covers = (x, y) => names.some((n) => n.right > r.left + x && n.left < r.left + x + w && n.bottom > r.top + y && n.top < r.top + y + h);
    const x = parseFloat(bar.style.left), y = parseFloat(bar.style.top);
    if (!covers(x, y)) return;
    const mid = (box.y0 + box.y1 - h) / 2;
    const free = [[x, box.y1 + gap], [box.x1 + gap, mid], [box.x0 - gap - w, mid]].find(([a, b]) => a >= 26 && b >= 26 && a + w <= r.width - 6 && b + h <= r.height - 6 && !covers(a, b));
    if (free) { bar.style.left = `${free[0]}px`; bar.style.top = `${free[1]}px`; }
  }
  /** The box round an object. */
  boxOf(f, kind, o) {
    if (kind === 'fixtures') { const q = sidesOf(o); return { x0: q.left.x, x1: q.right.x, y0: q.top.y, y1: q.bottom.y }; }
    const w = kind === 'openings' ? f.walls.find((x) => x.id === o.wallId) : null, L = w ? dist(w.a, w.b) || 1 : 1;
    const pts = kind === 'walls' ? [o.a, o.b] : kind === 'rooms' ? o.poly : w ? [-1, 1].map((s) => { const d = (o.t + (s * o.width) / 2) / L; return { x: w.a.x + (w.b.x - w.a.x) * d, y: w.a.y + (w.b.y - w.a.y) * d }; }) : o.x != null ? [o] : null;
    return pts && { x0: Math.min(...pts.map((p) => p.x)), x1: Math.max(...pts.map((p) => p.x)), y0: Math.min(...pts.map((p) => p.y)), y1: Math.max(...pts.map((p) => p.y)) };
  }
  /** Furniture lines up with other furniture and with the room, a ceiling point with other ceiling points and the middle of the room. */
  lineUp(f, kind, o) {
    this.guides = null;
    const ceiling = (x) => POINT_TYPES[x.type]?.mount === 'ceiling';
    if (kind !== 'fixtures' && !(kind === 'points' && ceiling(o))) return;
    const box = this.boxOf(f, kind, o), mine = (kind === 'fixtures' ? f.fixtures : f.points.filter(ceiling)).filter((x) => x !== o).map((x) => this.boxOf(f, kind, x));
    const room = roomAtPoint(f, o), others = room ? [...mine, this.boxOf(f, 'rooms', room)] : mine, a = align(box, others, 7 / this.view.k);
    if (a.dx) o.x = Math.round((o.x + a.dx) * 1000) / 1000; if (a.dy) o.y = Math.round((o.y + a.dy) * 1000) / 1000;
    this.guides = { lines: a.lines, spaces: kind === 'fixtures' ? spaces(this.boxOf(f, kind, o), mine) : [] };
  }
  guidesSvg() {
    const g = this.guides, k = this.view.k;
    if (!g) return '';
    return `<g class="guides" stroke-width="${1.5 / k}">${g.lines.map(([a, b, c, d]) => `<line x1="${a}" y1="${b}" x2="${c}" y2="${d}" stroke-dasharray="${5 / k} ${4 / k}"/>`).join('')}</g>${g.spaces.map(([a, b, c, d]) => this.dim({ x: a, y: b }, { x: c, y: d }, 0)).join('')}`;
  }
  /** A door, window or piece of furniture where it would come, on a copy of the floor. */
  buildGhost(f, b) {
    const copy = { ...f, openings: [], fixtures: [], rooms: this.tool === 'fixture:' ? f.rooms : [], points: [], panels: [], background: null };
    if (this.tool.startsWith('fixture:')) addFixture(copy, this.toolArg, this.hover); else addOpening(copy, this.tool, this.hover, { width: this.tool === 'door' ? this.app.toolOpts.doorWidth : this.app.toolOpts.windowWidth });
    if (!copy.openings.length && !copy.fixtures.length) return '';
    return `<g class="ghost">${renderFloor(this.store.project, b, { ...copy, rooms: [], walls: copy.openings.length ? f.walls.filter((w) => w.id === copy.openings[0].wallId) : [] }, { layers: new Set(['fixtures']), t })}</g>`;
  }

  /** The distances of an object to the corners (the nearest one bold), and handles to change its size. */
  positionOverlay(f, kind, o) {
    const k = this.view.k, ow = kind === 'openings' ? f.walls.find((x) => x.id === o.wallId) : null;
    let s = '';
    for (const x of positionOf(f, kind, o)) {
      const at = (d) => ({ x: x.from.x + x.dir.x * d, y: x.from.y + x.dir.y * d });
      // beside the wall, on the side away from the room; free in a room: through the object
      const out = x.normal ? (x.normal.x * -x.dir.y + x.normal.y * x.dir.x > 0 ? -1 : 1) * ((ow ? ow.thickness / 2 : 0.12) * k + 12) : 0;
      s += this.dim(at(0), at(x.a), out, x.near === 'a') + this.dim(at(x.len - x.b), at(x.len), out, x.near === 'b');
      if (ow) s += this.dim(at(x.a), at(x.len - x.b), out);
    }
    // on something small the handles leave its middle free, to drag it by
    const small = kind === 'fixtures' ? Math.min(o.w ?? FIXTURE_TYPES[o.type]?.w ?? 0.6, o.d ?? FIXTURE_TYPES[o.type]?.d ?? 0.6) : o.width ?? 1, reach = Math.max(5, Math.min(13, (small * k) / 2 - 5));
    const handle = (side, q) => `<g class="handle size" data-size="${side}" data-of="${o.id}"><circle class="hit" cx="${q.x}" cy="${q.y}" r="${reach / k}"/><circle cx="${q.x}" cy="${q.y}" r="${Math.min(6, reach) / k}" stroke-width="${2 / k}"/></g>`;
    // only when the object is large enough on the screen to be dragged between its handles
    if (ow && o.width * k > 44) {
      const L = dist(ow.a, ow.b), at = (d) => ({ x: ow.a.x + (ow.b.x - ow.a.x) * d / L, y: ow.a.y + (ow.b.y - ow.a.y) * d / L });
      s += handle('a', at(o.t - o.width / 2)) + handle('b', at(o.t + o.width / 2));
    }
    if (kind === 'fixtures') {
      const q = sidesOf(o);
      if ((q.right.x - q.left.x) * k > 44) s += handle('left', q.left) + handle('right', q.right);
      if ((q.bottom.y - q.top.y) * k > 44) s += handle('top', q.top) + handle('bottom', q.bottom);
    }
    return s;
  }

  /** A dimension line from a to b, offset px to the left of a→b (screen px), with its length in metres. */
  dim(a, b, px, strong = false) {
    const k = this.view.k, L = dist(a, b);
    if (L < 0.005 || (!strong && L * k < 18)) return '';
    const n = { x: -(b.y - a.y) / L, y: (b.x - a.x) / L }, o = px / k, side = px < 0 ? -1 : 1;
    const A = { x: a.x + n.x * o, y: a.y + n.y * o }, B = { x: b.x + n.x * o, y: b.y + n.y * o };
    let ang = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
    if (ang > 90 || ang <= -90) ang += 180;
    const m = { x: (A.x + B.x) / 2 + n.x * 7 * side / k, y: (A.y + B.y) / 2 + n.y * 7 * side / k };
    const tick = (P) => `<line x1="${P.x - n.x * 4 / k}" y1="${P.y - n.y * 4 / k}" x2="${P.x + n.x * 4 / k}" y2="${P.y + n.y * 4 / k}"/>`;
    return `<g class="dim${strong ? ' strong' : ''}" stroke-width="${1 / k}"><line x1="${A.x}" y1="${A.y}" x2="${B.x}" y2="${B.y}"/>${tick(A)}${tick(B)}`
      + `<text x="${m.x}" y="${m.y}" font-size="${11 / k}" text-anchor="middle" dominant-baseline="central" stroke-width="${3 / k}" transform="rotate(${ang} ${m.x} ${m.y})">${L.toFixed(2)}</text></g>`;
  }

  /** Major ruler/grid step for the zoom: at least ~70 px apart. */
  step() { return STEPS.find((s) => s * this.view.k >= 70) ?? 100; }

  /** Grid lines over the visible area, in metres (world coordinates). */
  gridSvg() {
    const v = this.view, r = this.size, M = this.step(), m = M / 5;
    const x0 = v.x, x1 = v.x + r.width / v.k, y0 = v.y, y1 = v.y + r.height / v.k;
    let minor = '', major = '';
    for (const [step, fine] of [[m, true], [M, false]]) {
      if (step * v.k < 9) continue;
      let d = '';
      for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) if (!fine || Math.abs(x / M - Math.round(x / M)) > 1e-6) d += `M${x} ${y0}V${y1}`;
      for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) if (!fine || Math.abs(y / M - Math.round(y / M)) > 1e-6) d += `M${x0} ${y}H${x1}`;
      if (fine) minor = d; else major = d;
    }
    return `<g class="grid" pointer-events="none"><path class="minor" d="${minor}" stroke-width="${1 / v.k}"/><path class="major" d="${major}" stroke-width="${1 / v.k}"/></g>`;
  }

  /** Rulers along the top and left (metres), cursor markers and a scale bar, in screen pixels. */
  rulersSvg() {
    const v = this.view, { width: W, height: H } = this.size, M = this.step(), m = M / 5;
    let tx = '', ty = '', lx = '', ly = '';
    for (const [step, len] of [[m, 5], [M, 10]]) {
      if (step * v.k < 6) continue;
      for (let x = Math.ceil(v.x / step) * step; x <= v.x + W / v.k; x += step) {
        const sx = (x - v.x) * v.k;
        if (sx < RULER) continue;
        tx += `M${sx} ${RULER}v${-len}`;
        if (len === 10) lx += `<text x="${sx + 3}" y="10">${num(x)}</text>`;
      }
      for (let y = Math.ceil(v.y / step) * step; y <= v.y + H / v.k; y += step) {
        const sy = (y - v.y) * v.k;
        if (sy < RULER) continue;
        ty += `M${RULER} ${sy}h${-len}`;
        if (len === 10) ly += `<text transform="translate(10 ${sy - 3}) rotate(-90)">${num(y)}</text>`;
      }
    }
    // scale bar: one or two major steps
    const n = M * v.k < 90 ? 2 : 1, bw = n * M * v.k, bx = W - bw - 16, by = H - 22;
    const bar = `<g class="scalebar" transform="translate(${bx} ${by})"><rect x="-6" y="-16" width="${bw + 12}" height="26" rx="5"/>`
      + Array.from({ length: n * 2 }, (_, i) => `<rect class="seg${i % 2 ? '' : ' on'}" x="${i * bw / (n * 2)}" y="0" width="${bw / (n * 2)}" height="5"/>`).join('')
      + `<text x="0" y="-4">0</text><text x="${bw}" y="-4" text-anchor="end">${num(n * M)} m</text></g>`;
    return `<g class="rulers" pointer-events="none"><rect class="bg" width="${W}" height="${RULER}"/><rect class="bg" width="${RULER}" height="${H}"/>`
      + `<path d="${tx}${ty}"/>${lx}${ly}<line id="rulerX" x1="-9" x2="-9" y1="0" y2="${RULER}"/><line id="rulerY" y1="-9" y2="-9" x1="0" x2="${RULER}"/>`
      + `<rect class="corner" width="${RULER}" height="${RULER}"/><text class="unit" x="${RULER / 2}" y="13" text-anchor="middle">m</text></g>${bar}`;
  }

  /** Cursor markers on the rulers (cheap: no re-render). */
  rulerCursor(e) {
    const r = this.svg.getBoundingClientRect();
    const X = this.svg.querySelector('#rulerX'), Y = this.svg.querySelector('#rulerY');
    if (!X || !Y) return;
    const sx = e ? e.clientX - r.left : -9, sy = e ? e.clientY - r.top : -9;
    X.setAttribute('x1', sx); X.setAttribute('x2', sx); Y.setAttribute('y1', sy); Y.setAttribute('y2', sy);
  }

  // --- events --------------------------------------------------------------------------------------------
  bind() {
    const s = this.svg;
    s.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = s.getBoundingClientRect();
      const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? r.height : 1, dx = e.deltaX * unit, dy = e.deltaY * unit, x = e.clientX - r.left, y = e.clientY - r.top;
      // two fingers that pinch on a trackpad come as a wheel with Ctrl, in small steps
      if (e.ctrlKey || e.metaKey) { this.zoom(Math.exp(-Math.max(-25, Math.min(25, dy)) * 0.01), x, y); return; }
      if (!prefs.wheelPans && !e.shiftKey && Math.abs(dy) >= Math.abs(dx)) { this.zoom(Math.exp(-dy * 0.0015), x, y); return; }
      this.view.x += (e.shiftKey && !dx ? dy : dx) / this.view.k;
      if (prefs.wheelPans && !e.shiftKey) this.view.y += dy / this.view.k;
      this.render();
    }, { passive: false });
    s.addEventListener('pointerdown', (e) => this.down(e));
    s.addEventListener('pointermove', (e) => { this.move(e); this.card(e); this.rulerCursor(e); });
    s.addEventListener('pointerleave', () => { this.card(null); this.rulerCursor(null); if (!this.drag) { this.pointer = null; if (this.mark) { this.mark = null; this.render(); } } });
    s.addEventListener('pointercancel', (e) => { this.touches.delete(e.pointerId); this.tap = null; if (!this.cancelDrag()) this.drag = null; });
    s.addEventListener('pointerup', (e) => this.up(e));
    s.addEventListener('keyup', (e) => { if (e.key.startsWith('Arrow')) this.endNudge(); });
    s.addEventListener('blur', () => this.endNudge());
    s.addEventListener('dblclick', (e) => this.dbl(e));
    s.addEventListener('contextmenu', (e) => {
      e.preventDefault(); // a mouse opens the menu when the button goes up (see up), as dragging with it moves the view
      if (e.pointerType === 'touch') { this.tap = null; this.cancelDrag(); this.context(e); } // a long press
      else if (e.button === 0 && !e.ctrlKey && !this.drag) { // the menu key
        const b = this.selectionBox(), r = s.getBoundingClientRect(), v = this.view;
        this.app.contextMenu(b ? { x: r.left + (b.x1 - v.x) * v.k, y: r.top + (b.y1 - v.y) * v.k } : { x: r.left + r.width / 2, y: r.top + r.height / 2 }, null);
      }
    });
    window.addEventListener('keydown', (e) => this.key(e));
    // another size: what fitted fits again, else the middle of the view stays the middle
    let was = null;
    new ResizeObserver(() => {
      const r = s.getBoundingClientRect(), v = this.view, h = this.home;
      if (!r.width || !r.height) return;
      if (h && h.k === v.k && h.x === v.x && h.y === v.y) { this.fit(); }
      else { if (was && r.width) { v.x += (was.width - r.width) / 2 / v.k; v.y += (was.height - r.height) / 2 / v.k; } this.render(); }
      was = r;
    }).observe(s);
  }

  targetOf(e) {
    const el = e.target.closest?.('[data-id],[data-handle],[data-size]');
    if (el?.dataset.size) return { size: el.dataset.size, id: el.dataset.of, ...this.store.find(el.dataset.of) };
    if (el?.dataset.handle) return { handle: el.dataset.handle, wallId: el.dataset.wall };
    // symbols and walls are thin lines: what is near the cursor wins over what lies under it (a room), so you
    // do not have to hit the line exactly. Only what the mode works on can be picked.
    const pick = this.picks();
    const ids = [this.nearestPoint(e), this.mode === 'plan' ? this.nearestBuilt(e) : null, el?.dataset.id,
      ...document.elementsFromPoint(e.clientX, e.clientY).map((x) => x.closest('#canvas [data-id]')?.dataset.id)]; // also what lies under a symbol
    for (const id of ids) {
      const found = id && this.store.find(id);
      if (found && pick.includes(found.kind)) return { id, ...found };
    }
    return null;
  }

  /** The door, window or wall near the pointer (within ~8 screen px of the wall face), doors and windows first. */
  nearestBuilt(e) {
    const f = this.store.floor, p = this.toWorld(e), tol = 8 / this.view.k;
    let best = null;
    if (this.locked.has('walls')) return null;
    for (const o of f.openings) {
      const w = f.walls.find((x) => x.id === o.wallId);
      if (!w) continue;
      const L = dist(w.a, w.b) || 1, dir = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L };
      const v = sub(p, w.a), along = dot(v, dir), off = Math.abs(v.x * dir.y - v.y * dir.x);
      if (Math.abs(along - o.t) <= o.width / 2 && off <= w.thickness / 2 + tol) return o.id;
    }
    for (const w of f.walls) {
      const d = closestOnSegment(p, w.a, w.b).d - w.thickness / 2;
      if (d <= tol && (!best || d < best.d)) best = { d, id: w.id };
    }
    return best?.id ?? null;
  }

  /** The point or panel of this floor closest to the pointer, within ~14 screen px (at least 0.2 m). */
  nearestPoint(e) { return this.pointsNear(e)[0] ?? null; }

  /** Ids of the points and panels near the pointer, nearest first (boxes above each other share a spot). */
  pointsNear(e) {
    const f = this.store.floor;
    if (!f || !this.picks().includes('points')) return [];
    const p = this.toWorld(e);
    const r = Math.max((e.pointerType === 'touch' ? 26 : 14) / this.view.k, 0.2); // a finger is wider
    const hits = [];
    for (const o of [...f.points, ...f.panels]) {
      // wall symbols are drawn a little into the room from the box position: test both
      const a = (o.angle ?? 0) * Math.PI / 180;
      const c = { x: o.x + Math.cos(a) * 0.15, y: o.y + Math.sin(a) * 0.15 };
      const d = Math.min(dist(p, o), dist(p, c));
      if (d < r) hits.push({ d, id: o.id, sw: isSwitch(o.type) });
    }
    hits.sort((u, v) => u.d - v.d);
    // boxes on (almost) the same spot, like a switch above an outlet: the switch first
    const k = hits.findIndex((h) => h.sw && h.d <= hits[0].d + 0.12);
    if (k > 0) hits.unshift(hits.splice(k, 1)[0]);
    // a selected symbol in reach stays the target, so the one picked by clicking again can be dragged
    const s = hits.findIndex((h) => this.store.selected.has(h.id));
    if (s > 0) hits.unshift(hits.splice(s, 1)[0]);
    return hits.map((h) => h.id);
  }

  down(e) {
    this.endNudge();
    if (this.cardEl) this.cardEl.hidden = true;
    this.svg.focus();
    if (e.pointerType !== 'touch') { this.press(e); return; }
    // fingers: two of them move and zoom the view, whatever the tool; so what a tap places waits until it is over
    this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.svg.setPointerCapture(e.pointerId);
    if (this.touches.size > 2) return;
    if (this.touches.size === 2) { this.tap = null; this.cancelDrag(); this.startPinch(); return; }
    const places = !['select', 'pan'].includes(this.tool) || (this.mode === 'site' && this.tool === 'select' && this.targetOf(e)?.kind === 'points');
    if (!places) { this.press(e); return; }
    this.tap = e;
    this.drag = { pan: true, sx: e.clientX, sy: e.clientY, vx: this.view.x, vy: this.view.y };
  }

  /** The distance between the first two fingers and the point between them (screen). */
  spread() {
    const [a, b] = [...this.touches.values()], r = this.svg.getBoundingClientRect();
    return { d: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top };
  }
  startPinch() {
    const s = this.spread(), v = this.view;
    this.drag = { pinch: { d: s.d, k: v.k, x: s.x / v.k + v.x, y: s.y / v.k + v.y } };
  }
  pinch() {
    const s = this.spread(), g = this.drag.pinch, v = this.view;
    v.k = Math.max(8, Math.min(600, g.k * s.d / g.d));
    v.x = g.x - s.x / v.k; v.y = g.y - s.y / v.k;
    this.render();
  }

  /** Stop what is being dragged and put everything back. Returns false when nothing was. */
  cancelDrag() {
    const d = this.drag;
    if (!d) return false;
    this.drag = null; this.guides = null; this.typed = '';
    this.svg.classList.remove('panning');
    if (d.pan) { this.view.x = d.vx; this.view.y = d.vy; }
    this.store.cancelGesture();
    if (this.was && !d.pan && !d.pinch) this.store.select([...this.was].filter((id) => this.store.find(id))); // draws it again
    else this.render();
    return true;
  }

  /** A press on the drawing with the mouse, a pen or one finger. */
  press(e) {
    const p = this.toWorld(e);
    this.was = new Set(this.store.selected);
    // pan: middle/right button, or space held, or the pan tool
    if (e.button === 1 || e.button === 2 || this.space || this.tool === 'pan') {
      this.drag = { pan: true, sx: e.clientX, sy: e.clientY, vx: this.view.x, vy: this.view.y, menu: e.button === 2 };
      this.svg.classList.add('panning');
      this.svg.setPointerCapture(e.pointerId);
      return;
    }
    const st = this.store, f = st.floor;
    const tool = this.tool;
    if (tool === 'select') {
      const tg = this.targetOf(e);
      if (tg?.size) {
        st.beginGesture();
        this.drag = { size: tg.size, kind: tg.kind, obj: tg.obj };
        this.svg.setPointerCapture(e.pointerId);
        return;
      }
      if (tg?.handle) {
        // a corner: every wall end there moves along
        const w = f.walls.find((x) => x.id === tg.wallId);
        st.beginGesture();
        this.drag = { joint: jointAt(f, w[tg.handle]), from: { ...w[tg.handle] }, other: { ...w[tg.handle === 'a' ? 'b' : 'a'] }, snap: snapFloor(f) };
        this.svg.setPointerCapture(e.pointerId);
        return;
      }
      if (this.mode === 'routes' && this.routeDown(e, p)) return;
      if (this.mode === 'routes') {
        // routes: a point (or a route line) shows its group; empty space shows all groups
        const key = (tg && this.app.analysis?.plan.byPoint.get(tg.id)?.key) ?? e.target.closest?.('[data-circuit]')?.dataset.circuit ?? null;
        if (key) { this.app.showRun(key); return; }
        if (this.app.focusRun) this.app.showRun(null);
      }
      if (this.mode === 'site' && tg?.kind === 'points') {
        // site: a click moves the point one step on (box and conduit → cable pulled → connected → not started)
        const o = tg.obj, next = PROGRESS_ORDER[(PROGRESS_ORDER.indexOf(o.progress ?? 'none') + 1) % PROGRESS_ORDER.length];
        st.commit(() => { if (next === 'none') delete o.progress; else o.progress = next; pin(o); }); // pinned: a new suggestion run keeps it
        st.select(o.id);
        this.app.toast(`${t(POINT_TYPES[o.type]?.label ?? o.type)}: ${t(PROGRESS[next].label)}`, 1500);
        return;
      }
      const outline = tg?.kind === 'rooms' && (e.ctrlKey || e.metaKey); // Ctrl/⌘ + drag: the outline of a room on its own
      const empty = !tg || (tg.kind === 'rooms' && !outline), editing = this.mode === 'plan' || this.mode === 'points';
      if (empty && editing && e.pointerType !== 'touch') {
        // a box round what you want to select; a click in a room selects the room
        this.drag = { box: { a: p, c: p }, start: p, room: tg?.id ?? null, base: new Set(e.shiftKey ? st.selected : []), add: e.shiftKey, moved: false };
        this.svg.setPointerCapture(e.pointerId);
        return;
      }
      if (empty || !editing) {
        st.select([], false);
        // site: a tap (not a pan) in a room shows that room, with its wall elevations
        const room = this.mode === 'site' ? f.rooms.find((r) => pointInPoly(p, r.poly)) : tg?.kind === 'rooms' ? tg.obj : null;
        this.drag = { pan: true, sx: e.clientX, sy: e.clientY, vx: this.view.x, vy: this.view.y, room: room?.id };
        this.svg.setPointerCapture(e.pointerId);
        return;
      }
      // Ctrl/⌘ + click: link or unlink a switch and a light (one of them selected, the other clicked)
      if ((e.ctrlKey || e.metaKey) && tg.kind === 'points' && st.selected.size === 1 && this.toggleLink([...st.selected][0], tg.id)) return;
      // a second click on a selected point picks the next symbol on the same spot (switch above an outlet)
      const here = tg.kind === 'points' || tg.kind === 'panels' ? this.pointsNear(e) : [];
      const cycle = !e.shiftKey && st.selected.size === 1 && st.selected.has(tg.id) && here.length > 1 && here.includes(tg.id);
      if (!st.selected.has(tg.id)) st.select(tg.id, e.shiftKey);
      else if (e.shiftKey) { st.selected.delete(tg.id); st.emit('select'); return; }
      if (tg.kind === 'walls' && this.picks('drag').includes('walls') && !e.altKey && !e.shiftKey && st.selected.size === 1) {
        // drag a wall sideways: the walls against it, the rooms and the points on it follow
        st.beginGesture();
        this.drag = { wall: tg.obj, start: p, moved: false, snap: snapFloor(f) };
        this.svg.setPointerCapture(e.pointerId);
        return;
      }
      if (outline || this.picks('drag').includes(tg.kind)) {
        st.beginGesture();
        this.drag = { move: true, start: p, primary: tg.id, moved: false, copy: e.altKey, snap: snapObjects(f), cycle: cycle ? here[(here.indexOf(tg.id) + 1) % here.length] : null };
        this.svg.setPointerCapture(e.pointerId);
      }
      return;
    }
    if (tool === 'wall') {
      const typed = this.typedEnd();
      this.wallTo(typed ?? snapDraw(f, p, this.draft?.pts?.at(-1), { on: this.snaps(e) }));
      return;
    }
    if (tool === 'measure') {
      const q = this.measureAt(e);
      if (!this.measure || this.measure.done) this.measure = { a: q, b: q, done: false, press: { x: e.clientX, y: e.clientY } };
      else Object.assign(this.measure, { b: q, done: true });
      this.showMeasure();
      this.render();
      return;
    }
    if (tool === 'door' || tool === 'window') {
      const o = st.commit(() => addOpening(this.store.floor, tool, p, { width: tool === 'door' ? this.app.toolOpts.doorWidth : this.app.toolOpts.windowWidth }));
      if (!o) this.app.toast(t('Click on a wall.'));
      return;
    }
    if (tool === 'room') {
      if (e.shiftKey) { const q = snapDraw(f, p, null, { on: prefs.snap }); this.draft = { rect: { a: q, c: q } }; this.svg.setPointerCapture(e.pointerId); return; }
      const poly = roomAt(f, p);
      if (!poly) { this.app.toast(t('No closed walls around this point: draw walls first, or hold Shift and drag a rectangle.')); return; }
      if (f.rooms.some((r) => dist(centroid(r.poly), centroid(poly)) < 0.1)) { this.app.toast(t('There is already a room here.')); return; }
      const r = st.commit(() => addRoom(this.store.floor, poly));
      st.select(r.id);
      return;
    }
    if (tool.startsWith('point:')) {
      const pt = st.commit(() => { const q = makePoint(this.store.floor, this.toolArg, p); if (q) this.store.floor.points.push(q); return q; });
      if (!pt) this.app.toast(t('Wall points go on a wall face inside a room.'));
      return;
    }
    if (tool.startsWith('fixture:')) {
      st.commit(() => addFixture(this.store.floor, this.toolArg, p));
      return;
    }
    if (tool.startsWith('panel:')) {
      const o = st.commit(() => addPanel(this.store.floor, this.toolArg, p, this.store.building));
      if (!o) this.app.toast(t('Panels go on a wall face inside a room.'));
      return;
    }
    if (tool === 'calibrate') {
      this.draft ??= { pts: [] };
      this.draft.pts.push(p);
      if (this.draft.pts.length === 2) {
        const [a, b] = this.draft.pts;
        const L = dist(a, b);
        this.draft = null;
        this.render();
        this.app.askNumber(t('Real length of the line you clicked (m)'), Math.round(L * 100) / 100).then((real) => {
          if (!real || real <= 0) return;
          st.commit(() => scaleFloor(this.store.floor, real / L));
          this.fit();
          this.setTool('select');
        });
      }
      this.render();
    }
  }

  /** The wall being drawn goes on to q. */
  wallTo(q) {
    this.typed = '';
    if (!this.draft) this.draft = { pts: [q] };
    else {
      const a = this.draft.pts.at(-1);
      if (dist(a, q) > 0.05) {
        const o = this.app.toolOpts;
        this.store.commit(() => addWall(this.store.floor, a, q, { thickness: o.wallThickness, exterior: o.exterior }));
        this.draft.pts.push(q);
        this.draft.cursor = null;
        if (dist(q, this.draft.pts[0]) < 0.01) this.draft = null; // closed
      }
    }
    this.render();
  }

  // --- a length from the keyboard --------------------------------------------------------------------------
  /** What was typed, in metres; null when that is no length (yet). */
  typedLength() { const v = parseFloat(this.typed.replace(',', '.')); return Number.isFinite(v) && v > 0 && v < 1000 ? v : null; }
  /** The end of the wall that is drawn, at the typed length towards the pointer. */
  typedEnd() {
    const L = this.typedLength(), a = this.draft?.pts?.at(-1), c = this.draft?.aim;
    if (L == null || !a) return null;
    const D = c ? dist(a, c) : 0, u = D > 0.001 ? { x: (c.x - a.x) / D, y: (c.y - a.y) / D } : { x: 1, y: 0 };
    return { x: Math.round((a.x + u.x * L) * 1000) / 1000, y: Math.round((a.y + u.y * L) * 1000) / 1000 };
  }
  /** Numbers typed while a wall is drawn or something is dragged. True: the key was for this. */
  typeKey(e) {
    const drawing = this.tool === 'wall' && !!this.draft?.pts?.length, dragging = !!this.drag && !!(this.drag.move || this.drag.wall) && this.drag.moved;
    if ((!drawing && !dragging) || e.ctrlKey || e.metaKey || e.altKey) return false;
    if (/^[0-9]$/.test(e.key)) { if (this.typed.length < 7) this.typed += e.key; }
    else if (e.key === '.' || e.key === ',') { if (!/[.,]/.test(this.typed)) this.typed += this.typed ? '.' : '0.'; }
    else if (e.key === 'Backspace') this.typed = this.typed.slice(0, -1);
    else if (e.key === 'Escape' && this.typed) this.typed = '';
    else if (e.key === 'Enter' && this.typedLength() != null) {
      if (drawing) this.wallTo(this.typedEnd()); else this.up(this.lastMove);
      return true;
    } else return false;
    if (this.lastMove) this.move(this.lastMove); else this.render();
    return true;
  }
  /** How far a drag goes: with Shift along one axis, with a typed length exactly that far. */
  dragBy(p, e) {
    const s = this.drag.start, d = { x: p.x - s.x, y: p.y - s.y }, L = this.typedLength();
    if (e.shiftKey || L != null) { if (Math.abs(d.x) >= Math.abs(d.y)) d.y = 0; else d.x = 0; }
    return L == null ? d : { x: Math.sign(d.x) * L, y: Math.sign(d.y) * L };
  }

  // --- measuring -------------------------------------------------------------------------------------------
  /** Where the measuring tool takes hold: a corner of a room, a point or a corner of furniture, else the nearest wall face. */
  measureAt(e) {
    const f = this.store.floor, p = this.toWorld(e), tol = 10 / this.view.k, a = this.measure && !this.measure.done ? this.measure.a : null;
    const cm = (q) => ({ x: Math.round(q.x * 1000) / 1000, y: Math.round(q.y * 1000) / 1000 });
    let best = null;
    if (this.snaps(e)) {
      const near = (q, kind) => { const d = dist(p, q); if (d < (best?.d ?? tol)) best = { ...cm(q), d, kind }; };
      for (const r of f.rooms) for (const q of r.poly) near(q, 'end');
      for (const o of [...f.points, ...f.panels]) near(o, 'end');
      for (const o of f.fixtures) { const b = this.boxOf(f, 'fixtures', o); for (const x of [b.x0, b.x1]) for (const y of [b.y0, b.y1]) near({ x, y }, 'end'); }
      if (!best) for (const r of f.rooms) r.poly.forEach((q, i) => near(closestOnSegment(p, q, r.poly[(i + 1) % r.poly.length]).point, 'line'));
      if (!best && !f.rooms.length) for (const w of f.walls) for (const q of [w.a, w.b]) near(q, 'end');
    }
    const q = best ?? { ...cm(p), kind: null };
    if (a && e.shiftKey) { if (Math.abs(q.x - a.x) >= Math.abs(q.y - a.y)) q.y = a.y; else q.x = a.x; }
    return { x: q.x, y: q.y, kind: q.kind };
  }
  showMeasure() {
    const { a, b } = this.measure;
    this.app.status(`${t('Distance')} ${dist(a, b).toFixed(2)} m (↔ ${Math.abs(b.x - a.x).toFixed(2)} · ↕ ${Math.abs(b.y - a.y).toFixed(2)})`);
  }

  /** The route line as drawn (floor coordinates): the user's corners, the in-wall path, or straight. */
  segLine(sg, data = false) {
    const o = this.store.building.offset ?? { x: 0, y: 0 };
    const L = (q) => ({ x: q.x - o.x, y: q.y - o.y });
    if (sg.edited || sg.kind === 'wall' || data) return sg.path.map(L);
    return [L(sg.a), L(sg.b)];
  }

  /**
   * An editable line on this floor for a run (sg). key: "from>to" (conduit), "s:from>to" (switch wire), "d:point"
   * (data cable), as in floor.routes of the run's floor (sg.floorId). A run between floors gets side 0 on the
   * floor of its start (the riser is the line's end) and side 1 on the floor of its end (the riser is its start);
   * before it is drawn, the riser is straight below or above the other end.
   */
  lineOf(key, sg, circuit, data = false) {
    const f = this.store.floor, o = this.store.building.offset ?? { x: 0, y: 0 };
    const L = (q) => ({ x: q.x - o.x, y: q.y - o.y });
    const cross = sg.floorA && sg.floorB && sg.floorA !== sg.floorB;
    if (!cross) return sg.floorId === f.id ? { key, sg, pts: this.segLine(sg, data), circuit, store: sg.floorId } : null;
    // a and b of the run: the hub and the point for a data cable
    const A = data ? sg.path[0] : sg.a, B = data ? sg.path.at(-1) : sg.b;
    const side = f.id === sg.floorA ? 0 : f.id === sg.floorB ? 1 : -1;
    if (side < 0) return null;
    const part = sg.parts?.find((q) => q.floorId === f.id);
    const pts = part ? part.path.map(L) : side === 0 ? [L(A), L(B)] : [L(A), L(B)];
    return { key, sg, pts, circuit, store: sg.floorId, side };
  }

  /**
   * The editable route lines of the current floor in the routes mode: the focused group's conduits and switch
   * wires, and the data cables when their layer is shown and no group is.
   */
  routeLines() {
    const an = this.app.analysis, out = [];
    if (!an) return out;
    const r = this.app.focusRun && an.runs.circuits.get(this.app.focusRun);
    const push = (x) => { if (x) out.push(x); };
    if (r) {
      for (const sg of r.segments) push(this.lineOf(`${sg.from}>${sg.to}`, sg, r.key));
      for (const sg of r.switchSegs ?? []) push(this.lineOf(`s:${sg.from}>${sg.to}`, sg, r.key));
    } else if (this.layers.has('data')) {
      for (const d of an.runs.data) if (d.editable) push(this.lineOf(`d:${d.point}`, d, null, true));
    }
    return out;
  }

  /** Routes mode: wide hit lines along the editable routes, handles on corner points and on risers (⇅). */
  routeOverlay() {
    const k = this.view.k;
    let s = '';
    for (const { key, sg, pts, side } of this.routeLines()) {
      s += `<polyline class="seghit" data-seg="${key}" points="${pts.map((q) => `${q.x},${q.y}`).join(' ')}" stroke-width="${14 / k}"/>`;
      if (sg.edited) pts.slice(1, -1).forEach((q, i) => { s += `<circle class="handle via" data-seg="${key}" data-i="${i}" cx="${q.x}" cy="${q.y}" r="${6 / k}" stroke-width="${2 / k}"/>`; });
      if (side != null) { const q = side === 0 ? pts.at(-1) : pts[0]; s += `<rect class="handle riser" data-seg="${key}" data-r="1" x="${q.x - 7 / k}" y="${q.y - 7 / k}" width="${14 / k}" height="${14 / k}" stroke-width="${2 / k}"/>`; }
    }
    const d = this.drag?.route;
    if (d?.moved) { const q = d.riser ? (d.side === 0 ? d.b : d.a) : d.via[d.idx]; s += `<polyline class="draft" stroke-width="${2 / k}" points="${[d.a, ...d.via, d.b].map((u) => `${u.x},${u.y}`).join(' ')}"/><text x="${q.x + 10 / k}" y="${q.y - 10 / k}" font-size="${12 / k}" fill="currentColor">${d.riser ? '⇅' : `${d.len.toFixed(1)} m`}</text>`; }
    return s;
  }

  /** The stored edit of a route (on its own floor) and a setter. */
  routeEdit(line) {
    const fl = floorsOf(this.store.project).find((x) => x.floor.id === line.store)?.floor;
    return { fl, edit: fl?.routes?.[line.key] };
  }

  /** Start dragging a route line (a new corner point), one of its corner points, or its riser. */
  routeDown(e, p) {
    const el = e.target.closest?.('[data-seg]');
    if (!el || this.locked.has('runs')) return false;
    const key = el.dataset.seg;
    // a line in the drawing of a group that is not focused yet: focus it first, then its lines are editable
    const circuit = el.closest('[data-circuit]')?.dataset.circuit;
    if (circuit && this.app.focusRun !== circuit) this.app.showRun(circuit);
    const line = this.routeLines().find((x) => x.key === key);
    if (!line) return false;
    // a second press on the same corner point within 400 ms (a double-click; the drawing is redrawn between the
    // clicks, so the browser's dblclick does not come): remove it. The last one gives the route back.
    const hit = el.dataset.i != null ? { key, i: +el.dataset.i, at: performance.now() } : null;
    const prev = this.routeHit;
    this.routeHit = hit;
    if (hit && prev && prev.key === hit.key && prev.i === hit.i && hit.at - prev.at < 400) {
      this.routeHit = null;
      const { fl } = this.routeEdit(line);
      this.store.commit(() => {
        const ed = fl?.routes?.[key];
        const list = line.side === 1 ? ed?.via2 : ed?.via;
        if (!list) return;
        list.splice(hit.i, 1);
        if (!ed.riser && !list.length) delete fl.routes[key];
      });
      return true;
    }
    const pts = line.pts;
    this.drag = { route: { key, line, side: line.side, riser: !!el.dataset.r, a: { ...pts[0] }, b: { ...pts.at(-1) }, via: pts.slice(1, -1).map((q) => ({ ...q })), idx: hit ? hit.i : null, start: p, moved: false, len: line.sg.length } };
    this.svg.setPointerCapture(e.pointerId);
    return true;
  }

  routeMove(p) {
    const d = this.drag.route;
    if (!d.moved && dist(p, d.start) * this.view.k < 4) return;
    const q = { x: Math.round(p.x * 20) / 20, y: Math.round(p.y * 20) / 20 };
    const tol = prefs.snap ? 8 / this.view.k : 0;
    if (d.riser) {
      // the riser: where the run goes through the floor
      d.moved = true;
      const n = d.side === 0 ? [d.a, ...d.via].at(-1) : [...d.via, d.b][0];
      if (Math.abs(q.x - n.x) < tol) q.x = n.x;
      if (Math.abs(q.y - n.y) < tol) q.y = n.y;
      if (d.side === 0) d.b = q; else d.a = q;
      this.render();
      return;
    }
    if (d.idx == null) {
      // a new corner point on the nearest stretch of the line
      const all = [d.a, ...d.via, d.b];
      let best = 0, bd = Infinity;
      for (let i = 0; i + 1 < all.length; i++) { const c = closestOnSegment(d.start, all[i], all[i + 1]).d; if (c < bd) { bd = c; best = i; } }
      d.via.splice(best, 0, { ...p });
      d.idx = best;
    }
    d.moved = true;
    // snap: 5 cm, and in line with the neighbours when close (straight conduit runs)
    const all = [d.a, ...d.via, d.b], prev = all[d.idx], next = all[d.idx + 2];
    for (const n of [prev, next]) { if (Math.abs(q.x - n.x) < tol) q.x = n.x; if (Math.abs(q.y - n.y) < tol) q.y = n.y; }
    d.via[d.idx] = q;
    const pts = [d.a, ...d.via, d.b];
    d.len = pts.slice(1).reduce((t, x, i) => t + dist(x, pts[i]), 0);
    this.render();
  }

  routeUp(drag) {
    const d = drag.route;
    if (!d.moved) return;
    const r3 = (q) => ({ x: Math.round(q.x * 1000) / 1000, y: Math.round(q.y * 1000) / 1000 });
    const { fl, edit } = this.routeEdit(d.line);
    if (!fl) return;
    this.store.commit(() => {
      const routes = (fl.routes ??= {});
      if (d.side == null) { routes[d.key] = { via: d.via.map(r3) }; return; }
      // between floors: this floor's corners and the riser; the other floor's corners stay
      routes[d.key] = d.side === 0
        ? { riser: r3(d.b), via: d.via.map(r3), via2: edit?.via2 ?? [] }
        : { riser: r3(d.a), via: edit?.via ?? [], via2: d.via.map(r3) };
    });
  }

  move(e) {
    const p = this.toWorld(e);
    const st = this.store;
    if (e.pointerType === 'touch' && this.touches.has(e.pointerId)) this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.drag?.pinch) { if (this.touches.size >= 2) this.pinch(); return; }
    this.lastMove = e; this.pointer = p;
    if (this.drag?.route) { this.routeMove(p); return; }
    if (this.tap && Math.hypot(e.clientX - this.tap.clientX, e.clientY - this.tap.clientY) < 8) return; // still a tap
    this.tap = null;
    if (!this.measure) this.app.status(`${p.x.toFixed(2)}, ${p.y.toFixed(2)} m`);
    if (this.drag?.box) {
      const d = this.drag;
      if (!d.moved && dist(p, d.start) * this.view.k < 4) return;
      d.moved = true; d.box.c = p;
      this.render();
      return;
    }
    if (this.drag?.pan) {
      this.view.x = this.drag.vx - (e.clientX - this.drag.sx) / this.view.k;
      this.view.y = this.drag.vy - (e.clientY - this.drag.sy) / this.view.k;
      this.render();
      return;
    }
    if (this.drag?.size) {
      const d = this.drag;
      if (d.kind === 'openings') resizeOpening(st.floor, d.obj, d.size, p); else resizeFixture(d.obj, d.size, p);
      this.redrawObject();
      return;
    }
    if (this.drag?.joint) {
      const f = st.floor, d = this.drag, mine = new Set(d.joint.map((j) => j.wall));
      restoreFloor(f, d.snap);
      const q = snapDraw({ walls: f.walls.filter((x) => !mine.has(x)) }, p, d.other, { on: this.snaps(e) });
      moveJoint(f, d.joint, d.from, q);
      followWalls(f, d.snap);
      this.app.status(`${t('Corner')} ${q.x.toFixed(2)}, ${q.y.toFixed(2)} m`);
      this.render();
      return;
    }
    if (this.drag?.wall) {
      const f = st.floor, d = this.drag, w = d.wall;
      if (!d.moved && dist(p, d.start) * this.view.k < 3) return;
      d.moved = true;
      restoreFloor(f, d.snap);
      // the offset across the wall, to the centimetre
      const L = dist(w.a, w.b) || 1, n = { x: -(w.b.y - w.a.y) / L, y: (w.b.x - w.a.x) / L };
      let k = Math.round(dot(sub(p, d.start), n) * 100) / 100;
      if (this.typedLength() != null) k = (k < 0 ? -1 : 1) * this.typedLength();
      moveWall(f, w, { x: n.x * k, y: n.y * k });
      followWalls(f, d.snap);
      this.app.status(`${t('Wall moved')} ${Math.abs(k).toFixed(2)} m`);
      this.render();
      return;
    }
    if (this.drag?.move) {
      if (!this.drag.moved && dist(p, this.drag.start) * this.view.k < 3) return;
      if (!this.drag.moved && this.drag.copy) this.dragCopy();
      this.drag.moved = true;
      this.moveSelection(p, e);
      this.redrawObject();
      return;
    }
    if (this.draft?.rect) { this.draft.rect.c = snapDraw(st.floor, p, null, { on: prefs.snap }); this.render(); return; }
    if (this.tool === 'measure') {
      const q = this.measureAt(e);
      this.mark = this.measure?.done ? null : q;
      if (this.measure && !this.measure.done) { this.measure.b = q; this.showMeasure(); }
      this.render();
      return;
    }
    if (this.tool === 'wall' && e.pointerType !== 'touch') {
      const q = snapAt(st.floor, p, this.draft?.pts.at(-1), { on: this.snaps(e) });
      this.mark = q;
      if (this.draft) { this.draft.aim = q; this.draft.cursor = this.typedEnd() ?? q; }
      this.render();
      return;
    }
    if (/^(point|fixture):|^(door|window)$/.test(this.tool) && e.pointerType !== 'touch') { this.hover = p; this.render(); }
  }

  /** Alt + drag: copies of what is selected come along, the originals stay. */
  dragCopy() {
    const st = this.store, d = this.drag, clip = copyObjects(st.floor, [...st.selected]);
    d.copy = false;
    const made = clip && pasteObjects(st.floor, clip);
    if (!made?.ids.length) return; // nothing that can be copied: it moves
    d.loose = true;
    d.primary = made.of.get(d.primary) ?? made.ids[0];
    d.snap = snapObjects(st.floor);
    st.select(made.ids);
  }

  /** Put what is dragged where the pointer is, counted from where it stood when the drag began. */
  moveSelection(p, e) {
    const st = this.store, f = st.floor, d = this.drag, by = this.dragBy(p, e), typed = this.typedLength() != null;
    restoreFloor(f, d.snap);
    const can = this.picks('drag'), ids = [...st.selected].filter((id) => { const x = st.find(id); return x?.floor === f && (can.includes(x.kind) || id === d.primary); });
    const one = ids.length === 1 ? st.find(ids[0]) : null;
    if (!one || one.kind === 'rooms' || one.kind === 'walls') {
      moveGroup(f, ids, typed ? by : { x: Math.round(by.x * 100) / 100, y: Math.round(by.y * 100) / 100 }, { loose: d.loose });
      this.app.status(`↔ ${by.x.toFixed(2)} · ↕ ${by.y.toFixed(2)} m`);
      return;
    }
    const { kind, obj: o } = one, wall = kind === 'panels' || (kind === 'points' && !o.outdoor && POINT_TYPES[o.type]?.mount === 'wall');
    if (wall && typed) moveGroup(f, ids, by);
    // on a wall the pointer says which one; the rest goes as far as the pointer went
    else { const c = kind === 'openings' ? openingCentre(f, o) : o; moveObject(f, kind, o, wall ? { x: d.start.x + by.x, y: d.start.y + by.y } : { x: c.x + by.x, y: c.y + by.y }, by); }
    this.guides = null;
    if (typed) return;
    roundPosition(f, kind, o);
    if (this.snaps(e) && !e.altKey) this.lineUp(f, kind, o);
  }

  /** The menu of the right mouse button or a long press, for what lies there. */
  context(e) {
    const st = this.store, tg = this.tool === 'select' ? this.targetOf(e) : null;
    if (this.mode === 'plan' || this.mode === 'points') { if (tg && !st.selected.has(tg.id)) st.select(tg.id); else if (!tg) st.select([]); }
    this.app.contextMenu({ x: e.clientX, y: e.clientY }, this.toWorld(e), tg);
  }

  /** Hover card: what the point under the cursor is, its group and why it is there. */
  card(e) {
    this.cardEl ??= Object.assign(document.body.appendChild(document.createElement('div')), { className: 'hovercard', hidden: true });
    const el = this.cardEl;
    // no hover card for a finger: a tap has no hover, and the card would cover the drawing
    // the side panel already shows the one that is selected
    const near = e && e.pointerType !== 'touch' && this.tool === 'select' && !this.drag ? this.pointsNear(e) : [];
    this.svg.classList.toggle('over-wall', !near.length && !!e && this.mode === 'plan' && this.tool === 'select' && !this.drag && !!this.nearestBuilt(e));
    const id = near[0] ?? null;
    this.svg.classList.toggle('over-point', !!id);
    if (this.mode === 'routes') this.hint(this.drag || !e || e.pointerType === 'touch' ? null : (id && this.app.analysis?.plan.byPoint.get(id)?.key) ?? e.target.closest?.('[data-circuit]')?.dataset.circuit ?? null);
    if (!id || (this.store.selected.size === 1 && this.store.selected.has(id))) { el.hidden = true; return; }
    const fd = this.store.find(id), o = fd.obj, f = fd.floor;
    const room = f.rooms.find((r) => r.id === o.roomId);
    const label = fd.kind === 'panels' ? t(o.name ?? 'Panel') : t(POINT_TYPES[o.type]?.label ?? o.type);
    const c = this.app.analysis?.plan.byPoint.get(o.id);
    const why = explain(o.origin, this.app.rules?.why);
    const lines = [
      room ? (room.name ?? t(ROOM_TYPES[room.type] ?? '')) : '',
      o.h != null && POINT_TYPES[o.type]?.mount !== 'ceiling' ? `${t('Height')} ${Number(o.h).toFixed(2)} m` : '',
      c ? `${t('Group')} ${c.numberLabel} · ${c.cable} · ${c.curve}${c.prot}` : '',
      isSwitch(o.type) ? `${t('Controls')}: ${(o.controls ?? []).length}` : '',
      this.mode === 'site' && fd.kind === 'points' ? t(PROGRESS[o.progress ?? 'none'].label) : '',
    ].filter(Boolean);
    const h = (s) => String(s).replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[ch]);
    el.innerHTML = `<b>${h(label)}</b><div class="muted">${lines.map(h).join(' · ')}</div>${why ? `<div>${h(t(why.text))}</div>` : ''}${near.length > 1 ? `<div class="muted">${h(t('More symbols here: click again to select the next.'))}</div>` : ''}`;
    el.hidden = false;
    const x = Math.min(e.clientX + 16, innerWidth - el.offsetWidth - 8), y = Math.min(e.clientY + 16, innerHeight - el.offsetHeight - 8);
    el.style.left = `${x}px`; el.style.top = `${y}px`;
  }

  /** Drag from the palette: show the ghost while over the drawing (e: a pointer event, or null to clear). */
  dragOver(tool, arg, e) {
    const r = this.svg.getBoundingClientRect();
    const inside = e && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    if (/^(point|fixture):$/.test(tool) && inside) { this.tool = tool; this.toolArg = arg; this.hover = this.toWorld(e); }
    else this.hover = null;
    this.render();
    return inside;
  }

  /** Drop from the palette: place the object where the pointer is and select it. Returns the object or null. */
  drop(tool, arg, e) {
    const st = this.store, p = this.toWorld(e);
    let o = null;
    if (tool === 'point:') {
      o = st.commit(() => { const q = makePoint(this.store.floor, arg, p); if (q) this.store.floor.points.push(q); return q; });
      if (!o) this.app.toast(t('Wall points go on a wall face inside a room.'));
    } else if (tool === 'fixture:') o = st.commit(() => addFixture(this.store.floor, arg, p));
    else if (tool === 'panel:') {
      o = st.commit(() => addPanel(this.store.floor, arg, p, this.store.building));
      if (!o) this.app.toast(t('Panels go on a wall face inside a room.'));
    }
    this.hover = null;
    this.setTool('select');
    if (o?.id) st.select(o.id);
    return o;
  }

  /** Link a switch to a light (or unlink it). a, b: point ids in any order. Returns false when not a pair. */
  toggleLink(a, b) {
    const st = this.store, A = st.find(a), B = st.find(b);
    if (!A || !B || A.kind !== 'points' || B.kind !== 'points' || a === b) return false;
    let sw, li;
    if (isSwitch(A.obj.type) && canSwitch(A.obj.type, B.obj.type)) [sw, li] = [A.obj, B.obj];
    else if (isSwitch(B.obj.type) && canSwitch(B.obj.type, A.obj.type)) [sw, li] = [B.obj, A.obj];
    else return false; // not a switch and a light: an ordinary click
    const linked = (sw.controls ?? []).includes(li.id);
    st.commit(() => {
      sw.controls = linked ? sw.controls.filter((x) => x !== li.id) : [...(sw.controls ?? []), li.id];
      pin(sw);
    });
    this.app.toast(linked ? t('Unlinked.') : t('Linked: the switch controls this light.'));
    return true;
  }

  up(e) {
    this.touches.delete(e.pointerId);
    if (this.drag?.pinch) { this.drag = null; this.render(); return; } // the finger that is left does nothing until it is lifted
    if (this.tap) { const tap = this.tap; this.tap = null; this.drag = null; this.press(tap); if (this.drag?.pan) this.drag = null; return; }
    const st = this.store, had = this.drag;
    this.guides = null;
    if (had?.box) {
      this.drag = null;
      const { a, c } = had.box;
      if (had.moved) st.select([...had.base, ...objectsIn(st.floor, { x0: Math.min(a.x, c.x), x1: Math.max(a.x, c.x), y0: Math.min(a.y, c.y), y1: Math.max(a.y, c.y) }, this.picks(), (f, kind, o) => this.boxOf(f, kind, o))]);
      else if (had.room && had.add && st.selected.has(had.room)) { st.selected.delete(had.room); st.emit('select'); }
      else if (had.room) st.select(had.room, had.add);
      else if (!had.add) st.select([]);
      return;
    }
    if (this.measure && !this.measure.done && this.measure.press && Math.hypot(e.clientX - this.measure.press.x, e.clientY - this.measure.press.y) > 12) { this.measure.done = true; this.mark = null; } // drawn in one go
    else if (this.measure) this.measure.press = null;
    if (this.drag?.pan) this.svg.classList.remove('panning');
    if (this.drag?.pan && this.drag.room && Math.hypot(e.clientX - this.drag.sx, e.clientY - this.drag.sy) < 6) st.select(this.drag.room);
    if (this.drag?.route) { const d = this.drag; this.drag = null; this.routeUp(d); this.render(); return; }
    if (this.drag?.move || this.drag?.joint || this.drag?.wall || this.drag?.size) st.endGesture();
    if (this.drag?.move && !this.drag.moved && this.drag.cycle) st.select(this.drag.cycle);
    if (this.draft?.rect) {
      const { a, c } = this.draft.rect;
      this.draft = null;
      if (Math.abs(c.x - a.x) > 0.5 && Math.abs(c.y - a.y) > 0.5) {
        const poly = [{ x: a.x, y: a.y }, { x: c.x, y: a.y }, { x: c.x, y: c.y }, { x: a.x, y: c.y }];
        const r = st.commit(() => addRoom(st.floor, poly));
        st.select(r.id);
      }
      this.render();
    }
    this.drag = null; this.typed = '';
    if (had) this.render();
    if (had?.menu && Math.hypot(e.clientX - had.sx, e.clientY - had.sy) < 4) this.context(e);
  }

  /** While an object moves: the drawing and the numbers in the side panel. */
  redrawObject() {
    this.render();
    if (this.app.side.tab === 'props') this.app.side.render();
  }

  /** The objects that can be picked in this mode, in the order of the list in the side panel. */
  objects() {
    const f = this.store.floor, can = this.picks(), kinds = can.filter((k) => k !== 'rooms' && k !== 'walls');
    const list = objectsByRoom(f, kinds).flatMap((g) => g.items.map((i) => i.obj.id));
    return [...list, ...(can.includes('walls') ? f.walls.map((w) => w.id) : []), ...(can.includes('rooms') ? f.rooms.map((r) => r.id) : [])];
  }

  /** Bring an object into view when it is outside the drawing area. */
  reveal(id) {
    const fd = this.store.find(id);
    if (!fd) return;
    const o = fd.obj, w = fd.floor.walls.find((x) => x.id === o.wallId);
    const p = o.poly ? centroid(o.poly) : fd.kind === 'walls' ? { x: (o.a.x + o.b.x) / 2, y: (o.a.y + o.b.y) / 2 } : fd.kind === 'openings' ? positionOf(fd.floor, 'openings', o)[0]?.from ?? w.a : o;
    const v = this.view, r = this.svg.getBoundingClientRect(), x = (p.x - v.x) * v.k, y = (p.y - v.y) * v.k;
    if (!r.width || !r.height) return; // behind the large panel of a phone
    if (x > 40 && x < r.width - 40 && y > 40 && y < r.height - 40) return;
    v.x = p.x - r.width / 2 / v.k; v.y = p.y - r.height / 2 / v.k;
    this.render();
  }

  /** Say the selected object and its place to a screen reader. */
  say() {
    const st = this.store, fd = st.selected.size === 1 ? st.find([...st.selected][0]) : null;
    if (!fd) return;
    const n = nameOf(fd.floor, fd.kind, fd.obj, t);
    const near = positionOf(fd.floor, fd.kind, fd.obj).map((x) => `${this.app.side.fromLabel(x, x.near)} ${x[x.near].toFixed(2)}`);
    document.getElementById('say').textContent = [n.what, n.where, ...near].filter(Boolean).join(', ');
  }

  /**
   * Keys that work while the drawing has the focus: Page Down/Up picks the next or previous object, the arrows
   * move it (1 cm, with Shift 10 cm) or, with nothing selected, the view; Enter goes to its fields.
   */
  drawingKey(e) {
    const st = this.store, step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (e.key === 'PageDown' || e.key === 'PageUp') {
      const list = this.objects(), i = list.indexOf([...st.selected].at(-1)), d = e.key === 'PageDown' ? 1 : -1;
      if (!list.length) return true;
      const id = list[i < 0 ? (d > 0 ? 0 : list.length - 1) : (i + d + list.length) % list.length];
      st.select(id);
      this.reveal(id);
      this.say();
      return true;
    }
    if (e.key === 'Enter' && this.tool === 'select' && st.selected.size) { this.app.side.show('props'); this.app.side.focusFirst(); return true; }
    if (!step || e.ctrlKey || e.metaKey || e.altKey) return false;
    if (!st.selected.size) {
      this.view.x += step[0] * 60 / this.view.k; this.view.y += step[1] * 60 / this.view.k;
      this.render();
      return true;
    }
    if (!this.nudging) { this.nudging = true; st.beginGesture(); }
    const m = e.shiftKey ? 0.1 : 0.01;
    const can = this.picks('drag'), mine = [...st.selected].map((id) => st.find(id)).filter((x) => x?.floor === st.floor && can.includes(x.kind));
    if (mine.length > 1 && mine.some((x) => x.kind === 'walls')) moveGroup(st.floor, mine.map((x) => x.obj.id), { x: step[0] * m, y: step[1] * m });
    else for (const fd of mine) {
      nudge(fd.floor, fd.kind, fd.obj, { x: step[0] * m, y: step[1] * m });
    }
    this.redrawObject();
    return true;
  }

  /** The arrow keys were released: one step in the undo list. */
  endNudge() {
    if (!this.nudging) return;
    this.nudging = false;
    this.store.endGesture();
    this.say();
  }

  dbl(e) {
    if (this.tool === 'wall') { this.draft = null; this.render(); }
  }

  key(e) {
    if (e.target.closest?.('input, textarea, select, dialog, [popover]')) return;
    const st = this.store, app = this.app, k = e.key.toLowerCase();
    if (this.typeKey(e)) { e.preventDefault(); return; }
    if (e.target === this.svg && this.drawingKey(e)) { e.preventDefault(); return; }
    this.endNudge();
    if (e.ctrlKey || e.metaKey) {
      // only what the app knows itself; everything else (Ctrl+R, Ctrl+F, Ctrl and +) belongs to the browser
      const read = !!e.target.closest?.('.side') || !!String(getSelection()); // text in the panel is copied as text
      const run = { z: () => (e.shiftKey ? st.redo() : st.undo()), y: () => st.redo() }[k]
        ?? (e.shiftKey || e.altKey ? null : { d: st.selected.size && (() => app.duplicateSelected()), a: !e.target.closest?.('.side') && (() => app.selection.all()), c: !read && st.selected.size && (() => app.selection.copy()), x: !read && st.selected.size && (() => app.selection.cut()), v: () => app.selection.paste() }[k]);
      if (run) { e.preventDefault(); if (!this.drag) run(); }
      return;
    }
    if (e.altKey) return;
    if (e.key === ' ') { this.space = true; return; }
    if (e.key === 'Escape') {
      if (this.cancelDrag()) return;
      if (this.draft || this.measure) { this.draft = null; this.measure = null; this.typed = ''; this.render(); } else if (this.tool !== 'select') this.setTool('select');
      else if (st.selected.size) st.select([]);
      return;
    }
    if (this.drag) return; // first let go
    if (e.key === 'Enter' && this.tool === 'wall') { this.draft = null; this.render(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && st.selected.size) { e.preventDefault(); app.deleteSelected(); return; }
    if (k === 'r' && st.selected.size) { app.rotateSelected(); return; }
    if (k === 'f') { if (e.shiftKey) this.fitSelection(); else this.fit(); }
    if (['1', '2', '3', '4'].includes(e.key)) app.setMode?.(['plan', 'points', 'routes', 'site'][+e.key - 1]);
    if (k === 'v') this.setTool('select');
    if (k === 'm') this.setTool('measure');
    if (k === 's') app.toggleSnap();
    if (this.mode === 'plan') { const tool = { w: 'wall', d: 'door', n: 'window' }[k]; if (tool) this.setTool(tool); }
    if (e.key === '+' || e.key === '=') this.zoom(1.25);
    if (e.key === '-') this.zoom(0.8);
  }
}

window.addEventListener('keyup', (e) => { if (e.key === ' ' && window.__canvas) window.__canvas.space = false; });

export { LAYERS, MODES, POINT_TYPES, FIXTURE_TYPES, ROOM_TYPES };

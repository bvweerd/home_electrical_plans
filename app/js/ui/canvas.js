// The drawing canvas: pan/zoom, rendering of the current floor (output/drawing.js markup) and the tools.
import { renderFloor, textsOf, floorBounds, DRAWING_CSS, PROGRESS, PROGRESS_ORDER } from '../output/drawing.js';
import { POINT_TYPES, FIXTURE_TYPES, ROOM_TYPES, isSwitch, isLight } from '../core/types.js';
import { dist, centroid, closestOnSegment, sub, dot, pointInPoly } from '../core/geom.js';
import { roomAt } from '../import/rooms.js';
import { makePoint, moveObject, snapDraw, addWall, addOpening, addFixture, addRoom, addPanel, deleteIds, rotateFixture, scaleFloor, pin, jointAt, moveJoint, moveWall, followWalls, snapFloor, restoreFloor, roomAtPoint } from './edit.js';
import { positionOf, nameOf, nudge, roundPosition, resizeOpening, resizeFixture, sidesOf, objectsByRoom } from './position.js';
import { t } from './i18n.js';
import { align, spaces, placeBar } from './common/onplan.js';
import { explain } from '../core/why.js';
import { floorsOf } from '../core/model.js';

const LAYERS = ['grid', 'background', 'rooms', 'fixtures', 'points', 'labels', 'links', 'runs', 'data'];

/** What can be clicked in each mode, and what can be dragged (rooms only with Alt: they follow the walls). */
const MODES = {
  plan: { pick: ['walls', 'openings', 'rooms', 'fixtures'], drag: ['walls', 'openings', 'fixtures'] },
  points: { pick: ['points', 'panels', 'fixtures'], drag: ['points', 'panels', 'fixtures'] }, // rooms and walls only in the floor-plan mode
  routes: { pick: ['points', 'panels'], drag: [] },
  site: { pick: ['points'], drag: [] },
};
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
    this.bind();
  }

  // --- coordinates ---------------------------------------------------------------------------------------
  toWorld(e) {
    const r = this.svg.getBoundingClientRect();
    return { x: (e.clientX - r.left) / this.view.k + this.view.x, y: (e.clientY - r.top) / this.view.k + this.view.y };
  }
  fit() {
    const f = this.store.floor;
    const b = floorBounds(f, 1.2, { background: !f.walls.length }); // the drawn plan, not the margins of the imported image
    const r = this.svg.getBoundingClientRect();
    if (!r.width) return;
    const wide = matchMedia('(max-width: 900px)').matches ? r.width : r.width - 44; // the zoom buttons stand beside the plan; on a phone in a row above it
    this.view.k = Math.min(wide / b.w, r.height / b.h);
    this.view.x = b.x - (wide / this.view.k - b.w) / 2;
    this.view.y = b.y - (r.height / this.view.k - b.h) / 2;
    this.home = { ...this.view };
    this.render();
  }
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

  setTool(tool, arg = null) {
    this.tool = tool; this.toolArg = arg; this.draft = null; this.hover = null;
    this.svg.classList.toggle('tool-select', tool === 'select');
    this.svg.classList.toggle('tool-draw', tool !== 'select');
    this.app.onTool?.(tool, arg);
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
      if (fd?.floor === f && MODES[this.mode].drag.includes(fd.kind)) overlay += this.positionOverlay(f, fd.kind, fd.obj);
    }
    if (this.draft?.pts?.length) {
      const pts = [...this.draft.pts, this.draft.cursor].filter(Boolean);
      overlay += `<polyline class="draft" stroke-width="${2 / v.k}" points="${pts.map((p) => `${p.x},${p.y}`).join(' ')}"/>`;
      if (this.draft.cursor && pts.length >= 2) {
        const a = pts[pts.length - 2], c = this.draft.cursor;
        overlay += `<text x="${(a.x + c.x) / 2}" y="${(a.y + c.y) / 2 - 8 / v.k}" font-size="${12 / v.k}" text-anchor="middle" fill="currentColor">${dist(a, c).toFixed(2)} m</text>`;
      }
    }
    if (this.draft?.rect) {
      const { a, c } = this.draft.rect;
      overlay += `<rect class="draft" stroke-width="${2 / v.k}" x="${Math.min(a.x, c.x)}" y="${Math.min(a.y, c.y)}" width="${Math.abs(c.x - a.x)}" height="${Math.abs(c.y - a.y)}"/>`;
    }
    if (this.hover && this.tool.startsWith('point:')) {
      const p = makePoint(f, this.toolArg, this.hover);
      if (p) overlay += `<g class="ghost">${renderFloor(this.store.project, b, { ...f, walls: [], openings: [], rooms: [], fixtures: [], panels: [], points: [p], background: null }, { layers: new Set(['points']), t })}</g>`;
    }
    if (this.hover && (this.tool === 'door' || this.tool === 'window' || this.tool.startsWith('fixture:'))) overlay += this.buildGhost(f, b);
    overlay += this.guidesSvg();
    this.size = this.svg.getBoundingClientRect();
    const grid = this.layers.has('grid') ? this.gridSvg() : '';
    if (this.mode === 'routes') overlay += this.routeOverlay();
    this.svg.innerHTML = `<style>${DRAWING_CSS}</style><g transform="scale(${v.k}) translate(${-v.x} ${-v.y})">${grid}<g id="scene">${scene}</g><g id="overlay">${overlay}</g></g>${this.rulersSvg()}`;
    this.bar();
  }

  /** The bar of buttons at one selected object; not while it is dragged. */
  bar() {
    const bar = this.svg.parentElement?.querySelector('#actbar'), st = this.store, id = st.selected.size === 1 ? [...st.selected][0] : null, fd = id && st.find(id);
    if (!bar) return;
    const kind = fd?.floor === st.floor && this.tool === 'select' && !this.drag && (this.mode === 'plan' || this.mode === 'points') && MODES[this.mode].pick.includes(fd.kind) ? fd.kind : null;
    if (!kind) { bar.hidden = true; return; }
    bar.querySelector('[data-act=duplicate]').hidden = !['points', 'fixtures', 'openings'].includes(kind); bar.querySelector('[data-act=rotate]').hidden = kind !== 'fixtures';
    const r = this.size, v = this.view, box = this.boxOf(fd.floor, kind, fd.obj);
    placeBar(bar, box && { left: r.left + (box.x0 - v.x) * v.k, right: r.left + (box.x1 - v.x) * v.k, top: r.top + (box.y0 - v.y) * v.k, bottom: r.top + (box.y1 - v.y) * v.k }, this.svg, 34);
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
      if (e.ctrlKey || !e.shiftKey) this.zoom(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
      else { this.view.x += e.deltaY / this.view.k; this.render(); }
    }, { passive: false });
    s.addEventListener('pointerdown', (e) => this.down(e));
    s.addEventListener('pointermove', (e) => { this.move(e); this.card(e); this.rulerCursor(e); });
    s.addEventListener('pointerleave', () => { this.card(null); this.rulerCursor(null); });
    s.addEventListener('pointercancel', (e) => this.up(e));
    s.addEventListener('pointerup', (e) => this.up(e));
    s.addEventListener('keyup', (e) => { if (e.key.startsWith('Arrow')) this.endNudge(); });
    s.addEventListener('blur', () => this.endNudge());
    s.addEventListener('dblclick', (e) => this.dbl(e));
    s.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => this.key(e));
    // another size: what fitted fits again, else the middle of the view stays the middle
    let was = null;
    new ResizeObserver(() => {
      const r = s.getBoundingClientRect(), v = this.view, h = this.home;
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
    const pick = MODES[this.mode].pick;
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
    if (!f || !this.layers.has('points') || !MODES[this.mode].pick.includes('points')) return [];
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
    const p = this.toWorld(e);
    // pan: middle/right button, or space held, or the pan tool
    if (e.button === 1 || e.button === 2 || this.space || this.tool === 'pan') {
      this.drag = { pan: true, sx: e.clientX, sy: e.clientY, vx: this.view.x, vy: this.view.y };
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
      if (!tg || this.mode === 'routes' || this.mode === 'site') {
        st.select([], false);
        // site: a tap (not a pan) in a room shows that room, with its wall elevations
        const room = this.mode === 'site' ? f.rooms.find((r) => pointInPoly(p, r.poly)) : null;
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
      if (tg.kind === 'walls' && this.mode === 'plan' && !e.altKey && !e.shiftKey) {
        // drag a wall sideways: the walls against it, the rooms and the points on it follow
        st.beginGesture();
        this.drag = { wall: tg.obj, start: p, moved: false, snap: snapFloor(f) };
        this.svg.setPointerCapture(e.pointerId);
        return;
      }
      const movable = (k) => MODES[this.mode].drag.includes(k) || (e.altKey && this.mode === 'plan' && k === 'rooms');
      if (movable(tg.kind)) {
        st.beginGesture();
        this.drag = { move: true, last: p, start: p, primary: tg.id, moved: false, cycle: cycle ? here[(here.indexOf(tg.id) + 1) % here.length] : null };
        this.svg.setPointerCapture(e.pointerId);
      }
      return;
    }
    if (tool === 'wall') {
      const q = snapDraw(f, p, this.draft?.pts?.at(-1));
      if (!this.draft) this.draft = { pts: [q] };
      else {
        const a = this.draft.pts.at(-1);
        if (dist(a, q) > 0.05) {
          const o = this.app.toolOpts;
          st.commit((pr) => addWall(this.store.floor, a, q, { thickness: o.wallThickness, exterior: o.exterior }));
          this.draft.pts.push(q);
          if (dist(q, this.draft.pts[0]) < 0.01) this.draft = null; // closed
        }
      }
      this.render();
      return;
    }
    if (tool === 'door' || tool === 'window') {
      const o = st.commit(() => addOpening(this.store.floor, tool, p, { width: tool === 'door' ? this.app.toolOpts.doorWidth : this.app.toolOpts.windowWidth }));
      if (!o) this.app.toast(t('Click on a wall.'));
      return;
    }
    if (tool === 'room') {
      if (e.shiftKey) { this.draft = { rect: { a: snapDraw(f, p), c: snapDraw(f, p) } }; this.svg.setPointerCapture(e.pointerId); return; }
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
    if (!el) return false;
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
    const tol = 8 / this.view.k;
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
    if (this.drag?.route) { this.routeMove(p); return; }
    this.app.status(`${p.x.toFixed(2)}, ${p.y.toFixed(2)} m`);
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
      const q = snapDraw({ walls: f.walls.filter((x) => !mine.has(x)) }, p, d.other);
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
      const k = Math.round(dot(sub(p, d.start), n) * 100) / 100;
      moveWall(f, w, { x: n.x * k, y: n.y * k });
      followWalls(f, d.snap);
      this.app.status(`${t('Wall moved')} ${Math.abs(k).toFixed(2)} m`);
      this.render();
      return;
    }
    if (this.drag?.move) {
      if (!this.drag.moved && dist(p, this.drag.start) * this.view.k < 3) return;
      this.drag.moved = true;
      const delta = { x: p.x - this.drag.last.x, y: p.y - this.drag.last.y };
      this.drag.last = p;
      for (const id of st.selected) {
        const fd = st.find(id);
        if (!fd || fd.floor !== st.floor) continue;
        const pos = id === this.drag.primary ? p : { x: fd.obj.x + delta.x, y: fd.obj.y + delta.y };
        moveObject(fd.floor, fd.kind, fd.obj, pos, delta);
        if (st.selected.size === 1) { roundPosition(fd.floor, fd.kind, fd.obj); if (!e.altKey) this.lineUp(fd.floor, fd.kind, fd.obj); else this.guides = null; }
      }
      this.redrawObject();
      return;
    }
    if (this.draft?.rect) { this.draft.rect.c = snapDraw(st.floor, p); this.render(); return; }
    if (this.tool === 'wall' && this.draft) { this.draft.cursor = snapDraw(st.floor, p, this.draft.pts.at(-1)); this.render(); return; }
    if (/^(point|fixture):|^(door|window)$/.test(this.tool) && e.pointerType !== 'touch') { this.hover = p; this.render(); }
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
    const controllable = (p) => isLight(p.type) || p.type === 'window_outlet';
    let sw, li;
    if (isSwitch(A.obj.type) && controllable(B.obj)) [sw, li] = [A.obj, B.obj];
    else if (isSwitch(B.obj.type) && controllable(A.obj)) [sw, li] = [B.obj, A.obj];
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
    const st = this.store, had = this.drag;
    this.guides = null;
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
    this.drag = null;
    if (had) this.render();
  }

  /** While an object moves: the drawing and the numbers in the side panel. */
  redrawObject() {
    this.render();
    if (this.app.side.tab === 'props') this.app.side.render();
  }

  /** The objects that can be picked in this mode, in the order of the list in the side panel. */
  objects() {
    const f = this.store.floor, kinds = MODES[this.mode].pick.filter((k) => k !== 'rooms' && k !== 'walls');
    const list = objectsByRoom(f, kinds).flatMap((g) => g.items.map((i) => i.obj.id));
    return this.mode === 'plan' ? [...list, ...f.walls.map((w) => w.id), ...f.rooms.map((r) => r.id)] : list;
  }

  /** Bring an object into view when it is outside the drawing area. */
  reveal(id) {
    const fd = this.store.find(id);
    if (!fd) return;
    const o = fd.obj, w = fd.floor.walls.find((x) => x.id === o.wallId);
    const p = o.poly ? centroid(o.poly) : fd.kind === 'walls' ? { x: (o.a.x + o.b.x) / 2, y: (o.a.y + o.b.y) / 2 } : fd.kind === 'openings' ? positionOf(fd.floor, 'openings', o)[0]?.from ?? w.a : o;
    const v = this.view, r = this.svg.getBoundingClientRect(), x = (p.x - v.x) * v.k, y = (p.y - v.y) * v.k;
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
    for (const id of st.selected) {
      const fd = st.find(id);
      if (fd?.floor === st.floor && MODES[this.mode].drag.includes(fd.kind)) nudge(fd.floor, fd.kind, fd.obj, { x: step[0] * m, y: step[1] * m });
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
    if (e.target.closest('input, textarea, select, dialog')) return;
    const st = this.store;
    if (e.target === this.svg && this.drawingKey(e)) { e.preventDefault(); return; }
    this.endNudge();
    if (e.key === ' ') { this.space = e.type === 'keydown'; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? st.redo() : st.undo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); st.redo(); return; }
    if (e.key === 'Escape') { if (this.draft) { this.draft = null; this.render(); } else this.setTool('select'); return; }
    if (e.key === 'Enter' && this.tool === 'wall') { this.draft = null; this.render(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && st.selected.size) { e.preventDefault(); this.app.duplicateSelected(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && st.selected.size) {
      e.preventDefault();
      st.commit((p) => deleteIds(p, [...st.selected]));
      st.select([]);
      return;
    }
    if (e.key.toLowerCase() === 'r' && st.selected.size) {
      st.commit(() => { for (const id of st.selected) { const fd = st.find(id); if (fd?.kind === 'fixtures') rotateFixture(fd.obj); } });
      return;
    }
    if (e.key.toLowerCase() === 'f') this.fit();
    if (!e.ctrlKey && !e.metaKey && !e.altKey && ['1', '2', '3', '4'].includes(e.key)) this.app.setMode?.(['plan', 'points', 'routes', 'site'][+e.key - 1]);
    if (!e.ctrlKey && !e.metaKey && !e.altKey) {
      const k = e.key.toLowerCase(), plan = this.mode === 'plan';
      if (k === 'v') this.setTool('select');
      if (plan && k === 'w') this.setTool('wall');
      if (plan && k === 'd') this.setTool('door');
      if (plan && k === 'n') this.setTool('window');
    }
    if (e.key === '+' || e.key === '=') this.zoom(1.25);
    if (e.key === '-') this.zoom(0.8);
  }
}

window.addEventListener('keyup', (e) => { if (e.key === ' ' && window.__canvas) window.__canvas.space = false; });

export { LAYERS, MODES, POINT_TYPES, FIXTURE_TYPES, ROOM_TYPES };

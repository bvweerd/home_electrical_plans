// The drawing canvas: pan/zoom, rendering of the current floor (output/drawing.js markup) and the tools.
import { renderFloor, floorBounds, DRAWING_CSS } from '../output/drawing.js';
import { POINT_TYPES, FIXTURE_TYPES, ROOM_TYPES, isSwitch, isLight } from '../core/types.js';
import { dist, centroid } from '../core/geom.js';
import { roomAt } from '../import/rooms.js';
import { guessRoomType } from '../suggest/index.js';
import { makePoint, moveObject, snapDraw, addWall, addOpening, addFixture, addRoom, addPanel, deleteIds, rotateFixture, scaleFloor, pin } from './edit.js';
import { t } from './i18n.js';
import { explain } from '../core/why.js';

const LAYERS = ['background', 'rooms', 'fixtures', 'points', 'labels', 'links', 'runs', 'data'];

export class Canvas {
  constructor(svg, store, app) {
    Object.assign(this, { svg, store, app });
    this.view = { x: 0, y: 0, k: 60 }; // screen px = (world − x) × k
    this.layers = new Set(['background', 'rooms', 'fixtures', 'points', 'labels', 'runs']);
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
    const b = floorBounds(f, 1.2);
    const r = this.svg.getBoundingClientRect();
    if (!r.width) return;
    this.view.k = Math.min(r.width / b.w, r.height / b.h);
    this.view.x = b.x - (r.width / this.view.k - b.w) / 2;
    this.view.y = b.y - (r.height / this.view.k - b.h) / 2;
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

  setTool(tool, arg = null) {
    this.tool = tool; this.toolArg = arg; this.draft = null;
    this.svg.classList.toggle('tool-select', tool === 'select');
    this.svg.classList.toggle('tool-draw', tool !== 'select');
    this.app.onTool?.(tool, arg);
    this.render();
  }

  // --- rendering -----------------------------------------------------------------------------------------
  render() {
    const { store } = this;
    if (!store.project) return;
    const b = store.building, f = store.floor;
    const an = this.app.analysis;
    const scene = renderFloor(store.project, b, f, { analysis: an, layers: this.layers, selected: store.selected, t, focus: this.app.focusRun ?? null });
    const v = this.view;
    let overlay = '';
    // handles of a selected wall
    if (store.selected.size === 1) {
      const id = [...store.selected][0];
      const w = f.walls.find((x) => x.id === id);
      if (w) overlay += ['a', 'b'].map((k) => `<circle class="handle" data-handle="${k}" data-wall="${w.id}" cx="${w[k].x}" cy="${w[k].y}" r="${6 / v.k}"/>`).join('');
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
    this.svg.innerHTML = `<style>${DRAWING_CSS}</style><g transform="scale(${v.k}) translate(${-v.x} ${-v.y})"><g id="scene">${scene}</g><g id="overlay">${overlay}</g></g>`;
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
    s.addEventListener('pointermove', (e) => { this.move(e); this.card(e); });
    s.addEventListener('pointerleave', () => this.card(null));
    s.addEventListener('pointerup', (e) => this.up(e));
    s.addEventListener('dblclick', (e) => this.dbl(e));
    s.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => this.key(e));
    new ResizeObserver(() => this.render()).observe(s);
  }

  targetOf(e) {
    const el = e.target.closest?.('[data-id],[data-handle]');
    if (el?.dataset.handle) return { handle: el.dataset.handle, wallId: el.dataset.wall };
    // symbols are thin lines: a point or panel near the cursor wins over what lies under it (room, wall),
    // so you do not have to hit the line exactly
    const id = this.nearestPoint(e) ?? el?.dataset.id;
    if (!id) return null;
    const found = this.store.find(id);
    return found ? { id, ...found } : null;
  }

  /** The point or panel of this floor closest to the pointer, within ~14 screen px (at least 0.2 m). */
  nearestPoint(e) { return this.pointsNear(e)[0] ?? null; }

  /** Ids of the points and panels near the pointer, nearest first (boxes above each other share a spot). */
  pointsNear(e) {
    const f = this.store.floor;
    if (!f || !this.layers.has('points')) return [];
    const p = this.toWorld(e);
    const r = Math.max(14 / this.view.k, 0.2);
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
    return hits.map((h) => h.id);
  }

  down(e) {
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
      if (tg?.handle) {
        st.beginGesture();
        this.drag = { handle: tg.handle, wallId: tg.wallId };
        this.svg.setPointerCapture(e.pointerId);
        return;
      }
      if (!tg) {
        st.select([], false);
        this.drag = { pan: true, sx: e.clientX, sy: e.clientY, vx: this.view.x, vy: this.view.y };
        this.svg.setPointerCapture(e.pointerId);
        return;
      }
      // Ctrl/⌘ + click: link or unlink a switch and a light (one of them selected, the other clicked)
      if ((e.ctrlKey || e.metaKey) && tg.kind === 'points' && st.selected.size === 1 && this.toggleLink([...st.selected][0], tg.id)) return;
      // rooms and walls are selected but only moved with Alt (they are the reference for everything else)
      // a second click on a selected point picks the next symbol on the same spot (switch above an outlet)
      const here = tg.kind === 'points' || tg.kind === 'panels' ? this.pointsNear(e) : [];
      const cycle = !e.shiftKey && st.selected.size === 1 && st.selected.has(tg.id) && here.length > 1 && here.includes(tg.id);
      if (!st.selected.has(tg.id)) st.select(tg.id, e.shiftKey);
      else if (e.shiftKey) { st.selected.delete(tg.id); st.emit('select'); return; }
      const movable = (k) => ['points', 'panels', 'fixtures', 'openings'].includes(k) || e.altKey;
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
      const r = st.commit(() => { const room = addRoom(this.store.floor, poly); room.type = guessRoomType(room); return room; });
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

  move(e) {
    const p = this.toWorld(e);
    const st = this.store;
    this.app.status(`${p.x.toFixed(2)}, ${p.y.toFixed(2)} m`);
    if (this.drag?.pan) {
      this.view.x = this.drag.vx - (e.clientX - this.drag.sx) / this.view.k;
      this.view.y = this.drag.vy - (e.clientY - this.drag.sy) / this.view.k;
      this.render();
      return;
    }
    if (this.drag?.handle) {
      const w = st.floor.walls.find((x) => x.id === this.drag.wallId);
      const other = w[this.drag.handle === 'a' ? 'b' : 'a'];
      const q = snapDraw({ walls: st.floor.walls.filter((x) => x !== w) }, p, other);
      pin(w);
      w[this.drag.handle] = q;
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
      }
      this.render();
      return;
    }
    if (this.draft?.rect) { this.draft.rect.c = snapDraw(st.floor, p); this.render(); return; }
    if (this.tool === 'wall' && this.draft) { this.draft.cursor = snapDraw(st.floor, p, this.draft.pts.at(-1)); this.render(); return; }
    if (this.tool.startsWith('point:')) { this.hover = p; this.render(); }
  }

  /** Hover card: what the point under the cursor is, its group and why it is there. */
  card(e) {
    this.cardEl ??= Object.assign(document.body.appendChild(document.createElement('div')), { className: 'hovercard', hidden: true });
    const el = this.cardEl;
    const near = e && this.tool === 'select' && !this.drag ? this.pointsNear(e) : [];
    const id = near[0] ?? null;
    this.svg.classList.toggle('over-point', !!id);
    if (!id) { el.hidden = true; return; }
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
    if (tool === 'point:' && inside) { this.tool = 'point:'; this.toolArg = arg; this.hover = this.toWorld(e); }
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
    const controllable = (p) => isLight(p.type) || p.type === 'window_outlet' || p.type === 'outlet_switched';
    let sw, li;
    if (isSwitch(A.obj.type) && controllable(B.obj)) [sw, li] = [A.obj, B.obj];
    else if (isSwitch(B.obj.type) && controllable(A.obj)) [sw, li] = [B.obj, A.obj];
    else { this.app.toast(t('Ctrl/⌘ + click links a switch and a light: select one, then click the other.')); return true; }
    const linked = (sw.controls ?? []).includes(li.id);
    st.commit(() => {
      sw.controls = linked ? sw.controls.filter((x) => x !== li.id) : [...(sw.controls ?? []), li.id];
      pin(sw);
    });
    this.app.toast(linked ? t('Unlinked.') : t('Linked: the switch controls this light.'));
    return true;
  }

  up(e) {
    const st = this.store;
    if (this.drag?.pan) this.svg.classList.remove('panning');
    if (this.drag?.move || this.drag?.handle) st.endGesture();
    if (this.drag?.move && !this.drag.moved && this.drag.cycle) st.select(this.drag.cycle);
    if (this.draft?.rect) {
      const { a, c } = this.draft.rect;
      this.draft = null;
      if (Math.abs(c.x - a.x) > 0.5 && Math.abs(c.y - a.y) > 0.5) {
        const poly = [{ x: a.x, y: a.y }, { x: c.x, y: a.y }, { x: c.x, y: c.y }, { x: a.x, y: c.y }];
        const r = st.commit(() => { const room = addRoom(st.floor, poly); room.type = guessRoomType(room); return room; });
        st.select(r.id);
      }
      this.render();
    }
    this.drag = null;
  }

  dbl() {
    if (this.tool === 'wall') { this.draft = null; this.render(); }
  }

  key(e) {
    if (e.target.closest('input, textarea, select, dialog')) return;
    const st = this.store;
    if (e.key === ' ') { this.space = e.type === 'keydown'; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? st.redo() : st.undo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); st.redo(); return; }
    if (e.key === 'Escape') { if (this.draft) { this.draft = null; this.render(); } else this.setTool('select'); return; }
    if (e.key === 'Enter' && this.tool === 'wall') { this.draft = null; this.render(); return; }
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
    if (e.key === '+' || e.key === '=') this.zoom(1.25);
    if (e.key === '-') this.zoom(0.8);
  }
}

window.addEventListener('keyup', (e) => { if (e.key === ' ' && window.__canvas) window.__canvas.space = false; });

export { LAYERS, POINT_TYPES, FIXTURE_TYPES, ROOM_TYPES };

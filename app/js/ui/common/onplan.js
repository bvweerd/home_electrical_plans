// Placing and moving on a plan: guides that line things up while they are dragged, the free space round a thing, a small bar
// of buttons at what is selected, and dragging a tool out of the tool bar onto the plan. Lengths in the unit of the plan.
// This file is the same in all three apps (npm run common).

/** @typedef {{ x0: number, y0: number, x1: number, y1: number }} Box */

const EDGES = /** @type {const} */ ([['x0', 'x1', 'y0', 'y1'], ['y0', 'y1', 'x0', 'x1']]);

/**
 * How far to shift a box so that an edge or its middle lines up with one of the others: the nearest within `tol`, in both
 * directions apart. An edge lines up with an edge and a middle with a middle. @param {Box} box @param {Box[]} others @param {number} tol
 * @returns {{ dx: number | null, dy: number | null, lines: number[][] }} null: nothing near in that direction; lines: [x1, y1, x2, y2] of the shifted box
 */
export function align(box, others, tol) {
  /** @type {(number | null)[]} */ const by = [null, null];
  EDGES.forEach(([a, b], k) => {
    const mine = [box[a], (box[a] + box[b]) / 2, box[b]];
    for (const o of others) {
      const his = [o[a], (o[a] + o[b]) / 2, o[b]];
      for (const [i, j] of [[0, 0], [0, 2], [1, 1], [2, 0], [2, 2]]) { const d = his[j] - mine[i]; if (Math.abs(d) <= tol && Math.abs(d) < Math.abs(by[k] ?? Infinity)) by[k] = d; }
    }
  });
  const [dx, dy] = by, at = { x0: box.x0 + (dx ?? 0), x1: box.x1 + (dx ?? 0), y0: box.y0 + (dy ?? 0), y1: box.y1 + (dy ?? 0) }, lines = [], hair = tol / 1000 + 1e-9;
  EDGES.forEach(([a, b, c, d], k) => {
    if (by[k] == null) return;
    for (const v of [at[a], (at[a] + at[b]) / 2, at[b]]) {
      const same = others.filter((o) => [o[a], (o[a] + o[b]) / 2, o[b]].some((u) => Math.abs(u - v) <= hair));
      if (!same.length) continue;
      const from = Math.min(at[c], ...same.map((o) => o[c])), to = Math.max(at[d], ...same.map((o) => o[d]));
      lines.push(k ? [from, v, to, v] : [v, from, v, to]);
    }
  });
  return { dx, dy, lines };
}

/** The free space between a box and the nearest thing on each side, as lines [x1, y1, x2, y2] to put a length at. @param {Box} box @param {Box[]} others */
export function spaces(box, others) {
  /** @type {number[][]} */ const out = [];
  EDGES.forEach(([a, b, c, d], k) => {
    const beside = others.filter((o) => Math.min(o[d], box[d]) - Math.max(o[c], box[c]) > 1e-6);
    const before = beside.filter((o) => o[b] <= box[a] + 1e-6).sort((p, q) => q[b] - p[b])[0], after = beside.filter((o) => o[a] >= box[b] - 1e-6).sort((p, q) => p[a] - q[a])[0];
    for (const [o, from, to] of /** @type {[Box | undefined, number, number][]} */ ([[before, before?.[b] ?? 0, box[a]], [after, box[b], after?.[a] ?? 0]])) {
      if (!o || to - from < 1e-6) continue;
      const m = (Math.max(o[c], box[c]) + Math.min(o[d], box[d])) / 2;
      out.push(k ? [m, from, m, to] : [from, m, to, m]);
    }
  });
  return out;
}

/** Follow the pointer until it is let go (or the browser takes it). @param {(e: PointerEvent) => void} move @param {(e: PointerEvent) => void} up */
export function whileDown(move, up) {
  const end = (/** @type {PointerEvent} */ e) => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end); up(e); };
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
}

/**
 * Drag a tool from the tool bar onto the plan: `over` while it moves, `drop` where it is let go, `stop` when the browser takes
 * the pointer. A press without a move stays a click on the button. @param {PointerEvent} e the pointerdown
 * @param {{ over: (e: PointerEvent) => void, drop: (e: PointerEvent) => void, stop: () => void }} on
 */
export function dragOut(e, { over, drop, stop }) {
  if (e.button) return;
  let moving = false;
  whileDown((ev) => {
    if (!moving && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 8) return;
    moving = true; over(ev);
  }, (ev) => {
    if (!moving) return;
    const no = (/** @type {Event} */ c) => c.stopPropagation();   // the click that ends a drag is no click
    window.addEventListener('click', no, true); setTimeout(() => window.removeEventListener('click', no, true), 0);
    if (ev.type === 'pointerup') drop(ev); else stop();
  });
}

/**
 * Put the bar of buttons over what is selected, or under it when there is no room, inside the plan.
 * @param {HTMLElement} bar @param {{ left: number, top: number, right: number, bottom: number } | null} at on the screen; null hides it
 * @param {Element} plan @param {number} [gap] px kept free for handles
 */
export function placeBar(bar, at, plan, gap = 40) {
  const r = plan.getBoundingClientRect();
  bar.hidden = !at || at.right < r.left || at.left > r.right || at.bottom < r.top || at.top > r.bottom;
  if (!at || bar.hidden) return;
  const w = bar.offsetWidth, h = bar.offsetHeight, over = at.top - r.top - h - gap, under = at.bottom - r.top + gap;
  const x = Math.max(6, Math.min(r.width - w - 6, (at.left + at.right) / 2 - r.left - w / 2)), y = over >= 6 ? over : under + h <= r.height - 6 ? under : 6;
  bar.style.left = `${x}px`; bar.style.top = `${y}px`;
}

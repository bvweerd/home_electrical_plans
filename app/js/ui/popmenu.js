// A menu that is filled when it opens: the right mouse button, lining up, the scale of the view.
import { icon } from './common/icons.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/**
 * Open the menu at a place on the screen. items: { label, run, key?, icon?, on?, off?, danger? }, null for a line, or
 * { title }. on (true or false) makes it a choice that is on or off; off: greyed out.
 */
export function openMenu(el, items, x, y) {
  const list = items.filter((it, i) => it || (i > 0 && items[i - 1])); // no line at the start or twice
  while (list.length && !list.at(-1)) list.pop();
  el.innerHTML = list.map((it, i) => (!it ? '<hr>' : it.title ? `<p class="muted">${esc(it.title)}</p>`
    : `<button type="button" data-i="${i}"${it.on == null ? '' : ` aria-pressed="${it.on}"`}${it.off ? ' disabled' : ''}${it.danger ? ' class="danger"' : ''}>${it.icon ? icon(it.icon) : `<span class="tickbox">${it.on ? '✓' : ''}</span>`}<span>${esc(it.label)}</span>${it.key ? `<kbd>${esc(it.key)}</kbd>` : ''}</button>`)).join('');
  const back = document.activeElement;
  el.onclick = (e) => {
    const it = list[e.target.closest('[data-i]')?.dataset.i];
    if (!it) return;
    el.hidePopover();
    /** @type {HTMLElement | null} */ (back)?.focus?.({ preventScroll: true });
    it.run();
  };
  el.onkeydown = (e) => {
    const all = [...el.querySelectorAll('button:not(:disabled)')], i = all.indexOf(document.activeElement);
    const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 }[e.key];
    if (to == null) return;
    e.preventDefault();
    all[(to + all.length) % all.length]?.focus();
  };
  el.oncontextmenu = (e) => e.preventDefault();
  // after the press that opens it is over: else the browser takes that press for one beside the menu
  setTimeout(() => {
    if (!el.matches(':popover-open')) el.showPopover();
    el.style.left = `${Math.max(8, Math.min(x, innerWidth - el.offsetWidth - 8))}px`;
    el.style.top = `${Math.max(8, Math.min(y, innerHeight - el.offsetHeight - 8))}px`;
    el.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
  }, 0);
}

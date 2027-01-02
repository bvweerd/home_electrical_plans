// What every app has around its own parts: menus that close after a choice, and a message with a button (Undo).
// This file is the same in every app (npm run common).

/**
 * A menu (an element with `popover`): a choice closes it. A button with data-for presses another button: the one that has
 * no room in the bar of a phone; one inside data-stay leaves the menu open. @param {HTMLElement} pop @param {(b: HTMLElement) => void} [chosen]
 */
export function menu(pop, chosen = () => {}) {
  pop.addEventListener('click', (e) => {
    const b = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('button'));
    if (!b || !pop.contains(b) || b.closest('[data-stay]')) return;
    pop.hidePopover();
    if (b.dataset.for) document.getElementById(b.dataset.for)?.click(); else chosen(b);
  });
  pop.addEventListener('change', () => pop.hidePopover());
}

let timer = 0;
/** A message at the bottom of the page, with an action a button beside it. @param {string} text @param {[string, () => void] | null} [action] @param {number} [ms] */
export function toast(text, action = null, ms = action ? 7000 : 3500) {
  const el = /** @type {HTMLElement} */ (document.getElementById('toast')), [line, b] = /** @type {HTMLElement[]} */ ([...el.children]);
  const off = () => { el.classList.remove('on'); b.hidden = true; };
  line.textContent = text; b.hidden = !action; b.textContent = action?.[0] ?? '';
  b.onclick = () => { off(); action?.[1](); };
  el.classList.add('on'); clearTimeout(timer); timer = window.setTimeout(off, ms);
}

/** What was done, with Undo as long as nothing came after it. @param {string} text @param {string} label @param {{ last: () => any, undo: () => void }} steps @param {number} [ms] */
export function toastUndo(text, label, { last, undo }, ms = 7000) {
  const step = last();
  toast(text, [label, () => { if (last() === step) undo(); }], ms);
}

/** Give the user a file; what the file system refuses in a name is replaced. @param {string} name @param {BlobPart} content @param {string} [type] */
export function download(name, content, type = 'application/json') {
  const a = document.createElement('a'), url = URL.createObjectURL(new Blob([content], { type }));
  a.href = url; a.download = name.replace(/[\\/:*?"<>|]+/g, '_'); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

let tried = false;
/** Ask the browser to keep what is stored here, also when space is short. Firefox puts a question to the user: so only after a change, and at most once a month. @param {string} name where the day of the last time is kept */
export async function persist(name) {
  if (tried) return;
  tried = true;
  try {
    if (await navigator.storage?.persisted?.() || Date.now() - (Number(localStorage.getItem(name)) || 0) < 30 * 864e5) return;
    localStorage.setItem(name, String(Date.now()));
    await navigator.storage?.persist?.();
  } catch { /* not in this browser */ }
}

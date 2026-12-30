// Search and commands (Ctrl/⌘ + K): everything that can be placed, opened or done, by typing a part of its name.
import { t } from './i18n.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const plain = (s) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, ''); // "kok" also finds "Kök"

export class Finder {
  /** list(scope): [{ part, label, more?, key?, pic?, run }] in the order to show them; scope 'place': only what can be placed. */
  constructor(dialog, list) {
    Object.assign(this, { dialog, list, input: dialog.querySelector('input'), box: dialog.querySelector('[role=listbox]'), at: 0, items: [] });
    this.input.oninput = () => { this.at = 0; this.draw(); };
    this.input.onkeydown = (e) => {
      const n = this.found.length, to = { ArrowDown: this.at + 1, ArrowUp: this.at - 1 }[e.key];
      if (to != null && n) { e.preventDefault(); this.at = (to + n) % n; this.mark(); }
      if (e.key === 'Enter') { e.preventDefault(); this.run(this.at); }
    };
    this.box.onclick = (e) => { const o = e.target.closest('[role=option]'); if (o) this.run(+o.dataset.i); };
    dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); }); // beside it
  }

  open(scope = null) {
    this.items = this.list(scope).map((x) => ({ ...x, text: plain(`${x.label} ${x.more ?? ''} ${x.part}`) }));
    this.input.value = ''; this.at = 0;
    this.input.placeholder = scope === 'place' ? t('What do you want to place?') : t('Search a command, a room, a group or something to place');
    if (!this.dialog.open) this.dialog.showModal();
    this.draw();
    this.input.focus();
  }

  draw() {
    const words = plain(this.input.value).split(/\s+/).filter(Boolean), starts = (x) => words.length && plain(x.label).startsWith(words[0]);
    let hits = words.length ? this.items.filter((x) => !x.again && words.every((w) => x.text.includes(w))) : this.items;
    // a name that starts with it before one that only holds it; without a search in parts
    if (words.length) hits = [...hits.filter(starts), ...hits.filter((x) => !starts(x))].slice(0, 40);
    this.found = hits;
    let h = '', part = null;
    hits.forEach((x, i) => {
      if (!words.length && x.part !== part) { part = x.part; h += `<div class="part" role="presentation">${esc(part)}</div>`; }
      h += `<div role="option" id="find${i}" data-i="${i}" aria-selected="false">${x.pic ?? '<span></span>'}<span>${esc(x.label)}${x.more ? ` <small class="muted">${esc(x.more)}</small>` : ''}</span>${x.key ? `<kbd>${esc(x.key)}</kbd>` : words.length ? `<small class="muted">${esc(x.part)}</small>` : ''}</div>`;
    });
    this.box.innerHTML = h || `<div class="part" role="option" aria-disabled="true" aria-selected="false">${esc(t('Nothing found'))}</div>`;
    this.mark();
  }
  mark() {
    for (const o of this.box.querySelectorAll('[data-i]')) o.setAttribute('aria-selected', +o.dataset.i === this.at);
    const on = this.box.querySelector(`#find${this.at}`);
    if (on) { this.input.setAttribute('aria-activedescendant', on.id); if (this.at) on.scrollIntoView({ block: 'nearest' }); else this.box.scrollTop = 0; } else this.input.removeAttribute('aria-activedescendant');
  }
  run(i) {
    const x = this.found[i];
    if (!x) return;
    this.dialog.close();
    x.run();
  }
}

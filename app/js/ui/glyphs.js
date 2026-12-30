// Pictures of the editor that the shared set (common/icons.js) does not have, in the same style.
const GLYPHS = {
  align: '<path d="M4 3v18M7.5 6h12v4h-12zM7.5 14h7v4h-7z"/>',
  cube: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9"/>',
  notes: '<path d="M4 4h16v12h-8l-5 4v-4H4zM8 8.5h8M8 12h5"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5.5 5.5"/>',
  measure: '<path d="M3 16L16 3l5 5L8 21zM7 12l2 2M10 9l3 3M13 6l2 2"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.7"/>',
  eyeOff: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM4 20L20 4"/>',
  lock: '<path d="M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 017 0v3"/>',
  unlock: '<path d="M6 11h12v9H6zM8.5 11V7.5a3.5 3.5 0 016.8-1.2"/>',
};

/** @param {string} k */
export const glyph = (k) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${GLYPHS[k] ?? ''}</svg>`;

/** Fill in the elements with data-glyph. */
export function drawGlyphs(root = document) {
  for (const el of root.querySelectorAll('[data-glyph]')) if (!el.querySelector('.icon')) el.insertAdjacentHTML('afterbegin', glyph(el.dataset.glyph));
}

// Line icons of the interface, in one style (24 × 24, stroke only). data-icon="undo" in index.html is filled by drawIcons().
// This file is the same in all three apps (npm run common).

/** @type {Record<string, string>} */
const ICONS = {
  garden: '<path d="M4 5h16v14H4zM4 12h7M11 5v14M15 9h2M15 13h2"/>',
  crops: '<path d="M12 21V11M12 13c-5 0-7-3-7-7 5 0 7 3 7 7zM12 11c0-4 2-7 7-7 0 4-2 7-7 7z"/>',
  calendar: '<path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4"/>',
  tasks: '<path d="M9 6h11M9 12h11M9 18h11M3.5 6l1.3 1.3L7 5M3.5 12l1.3 1.3L7 11M3.5 18l1.3 1.3L7 17"/>',
  diary: '<path d="M6 3h12v18H6a2 2 0 01-2-2V5a2 2 0 012-2zM8 3v18M11.5 8h3.5M11.5 12h3.5"/>',
  pantry: '<path d="M7 3h10v3H7zM8 6c-2 1-2.5 2-2.5 4v9a2 2 0 002 2h9a2 2 0 002-2v-9c0-2-.5-3-2.5-4M5.5 12h13"/>',
  recipes: '<path d="M4 11h16v4a5 5 0 01-5 5H9a5 5 0 01-5-5zM2 11h20M9 7c0-2 1.5-2 1.5-4M13.5 7c0-2 1.5-2 1.5-4"/>',
  shop: '<path d="M3 4h2.5l2 11h10.5l2-8H6.5"/><circle cx="9" cy="19" r="1.5"/><circle cx="16.5" cy="19" r="1.5"/>',
  self: '<path d="M12 21V8M12 12c-3 0-4-2-4-4 3 0 4 2 4 4zM12 12c3 0 4-2 4-4-3 0-4 2-4 4zM12 17c-3 0-4-2-4-4 3 0 4 2 4 4zM12 17c3 0 4-2 4-4-3 0-4 2-4 4zM12 8c-1.5-1.5-1.5-3.5 0-5 1.5 1.5 1.5 3.5 0 5z"/>',
  more: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  undo: '<path d="M8 5L4 9l4 4M4 9h10a5.5 5.5 0 010 11h-3"/>',
  redo: '<path d="M16 5l4 4-4 4M20 9H10a5.5 5.5 0 000 11h3"/>',
  open: '<path d="M3 6h6l2 2h10v11H3z"/>',
  save: '<path d="M12 4v11M7.5 11l4.5 4.5 4.5-4.5M4 20h16"/>',
  share: '<path d="M10 14a4 4 0 005.7 0l3-3A4 4 0 0013 5.3l-1 1M14 10a4 4 0 00-5.7 0l-3 3A4 4 0 0011 18.7l1-1"/>',
  print: '<path d="M7 9V4h10v5M7 17H4V9h16v8h-3M7 14h10v6H7z"/>',
  place: '<path d="M12 21c-4-5-6.5-8-6.5-11.5a6.5 6.5 0 0113 0C18.5 13 16 16 12 21z"/><circle cx="12" cy="9.5" r="2.3"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 115 0c0 1.7-2.5 2-2.5 3.8M12 16.5v.2"/>',
  draw: '<path d="M4 20l1-4L16.5 4.5l3 3L8 19zM14 7l3 3"/>',
  left: '<path d="M14.5 6l-6 6 6 6"/>',
  right: '<path d="M9.5 6l6 6-6 6"/>',
  down: '<path d="M6 9.5l6 6 6-6"/>',
  suggest: '<path d="M11 4l1.8 5.2L18 11l-5.2 1.8L11 18l-1.8-5.2L4 11l5.2-1.8zM18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>',
  settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  drawings: '<path d="M4 4h16v16H4zM4 15h16M14 15v5M8 11V8h5v3"/>',
  cad: '<path d="M4 20h16M4 20V4M4 14l6-6 4 3 6-7"/>',
  fresh: '<path d="M6 3h8l4 4v14H6zM12 10v7M8.5 13.5h7"/>',
  layers: '<path d="M12 4l9 5-9 5-9-5zM4 13.5l8 4.5 8-4.5"/>',
  add: '<path d="M12 5v14M5 12h14"/>',
  less: '<path d="M5 12h14"/>',
  fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  up: '<path d="M6 14.5l6-6 6 6"/>',
  floor: '<path d="M12 4l9 5-9 5-9-5zM12 17v4M10 19h4"/>',
  building: '<path d="M4 20V10l8-6 8 6v10zM10 20v-6h4v6"/>',
  import: '<path d="M4 5h16v14H4zM4 15l5-4 4 3 3-2 4 3"/><circle cx="15.5" cy="9" r="1.3"/>',
  template: '<path d="M4 5h16v14H4zM4 12h7M11 5v14M15 12h5"/>',
  remove: '<path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13"/>',
  copy: '<path d="M8 8h12v12H8zM16 8V4H4v12h4"/>',
  compare: '<path d="M4 5h6v14H4zM14 5h6v14h-6z"/>',
  drive: '<path d="M8.5 4h7l5.5 10-3 6H6l-3-6zM3 14h17.5M8.5 4l6 10M15.5 4L9.5 14"/>',
  select: '<path d="M6 3l12 9-5.5 1.2L9.5 19z"/>',
  exterior: '<path d="M4 20V4h16M8 20V8h12"/>',
  interior: '<path d="M4 4h16v16H4zM12 4v16"/>',
  door: '<path d="M4 20h4M16 20h4M8 20V6a14 14 0 018 14"/>',
  window: '<path d="M3 9h18v6H3zM3 12h18"/>',
  room: '<path d="M4 4h16v16H4zM8 12h8M12 8v8"/>',
  stairs: '<path d="M4 20v-4h4v-4h4V8h4V4h4"/>',
  centre: '<path d="M3 5v14M21 5v14M9 9h6v6H9zM3 12h4M17 12h4"/>',
  plan: '<path d="M4 5h16v14H4zM4 12h7M11 5v14M15 12h5"/>',
  results: '<path d="M9 6h11M9 12h11M9 18h11M3.5 6l1.3 1.3L7 5M3.5 12l1.3 1.3L7 11M3.5 18l1.3 1.3L7 17"/>',
  rotate: '<path d="M19 12a7 7 0 11-2.1-5M19 4v4h-4"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  number: '<path d="M9 4L7 20M17 4l-2 16M4 9h16M4 15h16"/>',
  mail: '<path d="M4 6h16v12H4zM4 7l8 6 8-6"/>',
  front: '<path d="M9 9h11v11H9zM4 15V4h11"/>',
};

/** @param {string} k */
export const icon = (k) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[k] ?? ''}</svg>`;

/** Fill in the icons of the fixed part of the page. @param {ParentNode} [root] */
export function drawIcons(root = document) {
  for (const el of /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll('[data-icon]'))) if (!el.querySelector('.icon')) el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon ?? ''));
}

// “Install as an app” in the menu. Chrome, Edge and Samsung Internet hand over their own window (beforeinstallprompt); an iPhone
// and the other browsers of a phone do not, so there the button tells where to find it. Hidden inside the installed app and in Nextcloud.
// This file is the same in every app (npm run common).
import { host } from './host.js';
import { t } from './i18n.js';

const nav = /** @type {any} */ (globalThis.navigator), agent = nav?.userAgent ?? '';
const apple = /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && nav.maxTouchPoints > 1); // an iPad says it is a Mac
const phone = apple || /Android/.test(agent);
const esc = (/** @type {any} */ s) => String(s ?? '').replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** A dialog that only tells something. @param {string} title @param {string[]} steps @param {string} [note] @param {string} [list] ol or ul @param {() => void} [closed] */
export function tell(title, steps, note = '', list = 'ol', closed = () => {}) {
  const box = document.createElement('dialog'); box.className = 'cloud-box tell'; box.setAttribute('aria-label', title);
  box.innerHTML = `<form method="dialog"><h2>${esc(title)}</h2><${list} class="steps">${steps.map((s) => `<li>${esc(s)}</li>`).join('')}</${list}>${note ? `<p>${esc(note)}</p>` : ''}<div class="buttons"><button class="btn primary" value="">${esc(t('Close'))}</button></div></form>`;
  box.addEventListener('close', () => { box.remove(); closed(); }); document.body.append(box); box.showModal();
}

/** The window of the browser comes one time, often before the app is ready: kept here until the button asks. @type {any} */
let offer = null, draw = () => {};
globalThis.addEventListener?.('beforeinstallprompt', (e) => { if (host) return; e.preventDefault(); offer = e; draw(); });

/** @param {HTMLElement} button @param {string} [empty] what an iPhone has to do first, for an app where that is not in the menu */
export function offerInstall(button, empty = t('On an iPhone or iPad the app on the home screen starts empty. Save your plan as a file first, and open that file in the app.')) {
  const inApp = matchMedia('(display-mode: standalone)');
  let done = false;
  draw = () => { button.hidden = Boolean(host) || done || inApp.matches || nav.standalone === true || !(offer || phone); };
  draw(); if (host) return;
  window.addEventListener('appinstalled', () => { offer = null; done = true; draw(); });
  inApp.addEventListener('change', draw);
  /** The menu is closed by then: the focus goes to its button. */
  const back = () => { const menu = button.closest('[popover]'); if (menu) /** @type {HTMLElement | null} */ (document.querySelector(`[popovertarget="${menu.id}"]`))?.focus(); };
  button.addEventListener('click', async () => {
    if (offer) {
      const e = offer; offer = null; // the browser takes it only once; after a “no” it may come with a new one
      try { await e.prompt(); await e.userChoice; draw(); return; } catch { draw(); }
    }
    if (apple) tell(t('Install as an app'), [t('Open this page in Safari and tap the share button (a square with an arrow up).'), t('Choose “Add to Home Screen”, and then “Add”.')], empty, 'ol', back);
    else tell(t('Install as an app'), [t('Open the menu of the browser, often ⋮ at the top right.'), t('Choose “Install app” or “Add to Home screen”.')], t('Is it not there? Then the app may be installed already, or this page is open inside another app: open it in Chrome.'), 'ol', back);
  });
}

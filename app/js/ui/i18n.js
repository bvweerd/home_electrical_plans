// UI language: English is the key, Swedish and Dutch are translations in app/i18n/<lang>.json (like gettext).
// Output modules get t() passed in; the engine itself never translates.
//
//   t('Group schedule')                      → 'Gruppförteckning'
//   t('{n} points', { n: 12 })               → '12 punkter'
//
// A missing translation returns the English text and is recorded (missing()) for tools/i18n.mjs.

export const LANGUAGES = { en: 'English', sv: 'Svenska', nl: 'Nederlands' };
let lang = 'en';
let book = {};
const absent = new Set();

export function setLanguage(code, dict = {}) {
  lang = code in LANGUAGES ? code : 'en';
  book = {};
  for (const [k, v] of Object.entries(dict)) if (!k.startsWith('//') && typeof v === 'string' && v) book[k] = v;
  absent.clear();
}
export const language = () => lang;
export const missing = () => [...absent];

/** Pick a language: ?lang=, then the saved choice, then the browser, else English. */
export function chooseLanguage(asked, saved, browser = []) {
  for (const c of [asked, saved, ...browser]) {
    const k = String(c ?? '').toLowerCase().slice(0, 2);
    if (k in LANGUAGES) return k;
  }
  return 'en';
}

export function t(text, vars) {
  if (text == null || text === '') return '';
  let s = String(text);
  if (lang !== 'en' && /\p{L}{2}/u.test(s)) {
    if (book[s]) s = book[s];
    else absent.add(s);
  }
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  return s;
}

/** Translate the static HTML: elements with data-t (text), data-t-title (title or name for screen readers), data-t-placeholder. */
export function translateDom(root = document) {
  for (const el of root.querySelectorAll('[data-t]')) {
    el.dataset.key ??= el.textContent.trim();
    el.textContent = t(el.dataset.key);
  }
  for (const el of root.querySelectorAll('[data-t-title]')) {
    const name = el.hasAttribute('aria-label') && !el.hasAttribute('title') ? 'aria-label' : 'title';
    el.dataset.keyTitle ??= el.getAttribute(name);
    el.setAttribute(name, t(el.dataset.keyTitle));
    // a button with only a sign, or a field without a label, is read by its title
    if (name === 'title' && !/\p{L}/u.test(el.textContent)) el.setAttribute('aria-label', t(el.dataset.keyTitle));
  }
  for (const el of root.querySelectorAll('[data-t-placeholder]')) {
    el.dataset.keyPh ??= el.getAttribute('placeholder');
    el.setAttribute('placeholder', t(el.dataset.keyPh));
  }
}

let fields = 0;
/** Link the label of every .field to its control: a click on the label focuses it and screen readers read it. */
export function linkLabels(root) {
  for (const f of root.querySelectorAll('.field')) {
    const label = f.querySelector('label:not([for])'), control = f.querySelector('input, select, textarea');
    if (label && control && !label.contains(control)) { control.id ||= `f${++fields}`; label.htmlFor = control.id; }
  }
}

/** A button that shows an explanation below the field. */
export const infoButton = (text) => `<details class="info"><summary aria-label="${t('Explanation')}" title="${t('Explanation')}">?</summary><p>${text.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c])}</p></details>`;

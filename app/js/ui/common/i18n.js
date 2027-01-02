// UI language: English is the key; Dutch and Swedish are translations in app/i18n/<lang>.json.
//   t: '{n} points' with { n: 12 }  → '12 punten'
// A text without a translation stays English and is remembered (missing()). Swedish has the language code sv; the button and
// ?lang= also know it as SE. What only one app needs is in its own i18n.js beside this folder.
// This file is the same in every app (npm run common).
/** @type {Record<string, [string, string]>} */
export const LANGUAGES = { nl: ['NL', 'Nederlands'], en: ['EN', 'English'], sv: ['SE', 'Svenska'] };
let lang = 'en';
/** @type {Record<string, string>} */ let book = {};
const absent = new Set();
/** @type {((text: string, vars?: Record<string, any>) => string) | null} */ let other = null;

/** @param {string} code @param {Record<string, string>} [dict] */
export function setLanguage(code, dict = {}) {
  lang = code in LANGUAGES ? code : 'en';
  book = Object.fromEntries(Object.entries(dict).filter(([k, v]) => !k.startsWith('//') && typeof v === 'string' && v));
  absent.clear();
}
export const language = () => lang;
export const missing = () => [...absent];
/** The translations that are in use. */
export const texts = () => book;
/** Another way to translate what is not in the list: gives the text itself when it cannot either. @param {(text: string, vars?: Record<string, any>) => string} fn */
export function otherwise(fn) { other = fn; }

/** Pick a language: ?lang=, then the saved choice, then the browser, else English. @param {string | null | undefined} asked @param {string | null | undefined} saved @param {readonly (string | null | undefined)[]} [browser] */
export function chooseLanguage(asked, saved, browser = []) {
  for (const c of [asked, saved, ...browser]) {
    const k = String(c ?? '').toLowerCase().slice(0, 2).replace('se', 'sv');
    if (k in LANGUAGES) return k;
  }
  return 'en';
}

/** @param {any} text @param {Record<string, any>} [vars] @returns {string} */
export function t(text, vars) {
  let s = String(text ?? '');
  if (lang !== 'en' && /\p{L}{2}/u.test(s)) {
    if (book[s]) s = book[s];
    else {
      const x = other?.(s, vars);
      if (x && x !== s) return x;
      absent.add(s);
    }
  }
  // “okt.” at the end of a sentence: one full stop is enough
  return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)).replace(/([^.])\.\.(?!\.)/g, '$1.') : s;
}

/** Translate the static HTML: elements with data-t (text), data-t-title (title or name for screen readers), data-t-placeholder. @param {ParentNode} root */
export function translateDom(root = document) {
  for (const el of /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll('[data-t]'))) {
    el.dataset.key ??= (el.textContent ?? '').trim();
    el.textContent = t(el.dataset.key);
  }
  for (const el of /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll('[data-t-title]'))) {
    const name = el.hasAttribute('aria-label') && !el.hasAttribute('title') ? 'aria-label' : 'title';
    el.dataset.keyTitle ??= el.getAttribute(name) ?? '';
    el.setAttribute(name, t(el.dataset.keyTitle));
    // a button with only a sign, or a field without a label, is read by its title
    if (name === 'title' && !/\p{L}/u.test(el.textContent ?? '')) el.setAttribute('aria-label', t(el.dataset.keyTitle));
  }
  for (const el of /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll('[data-t-placeholder]'))) {
    el.dataset.keyPh ??= el.getAttribute('placeholder') ?? '';
    el.setAttribute('placeholder', t(el.dataset.keyPh));
  }
}

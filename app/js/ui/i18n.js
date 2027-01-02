// UI language: t() and the rest of common/i18n.js, and what only this app needs: labels of fields and explanations.
// Output modules get t() passed in; the engine itself never translates.
import { t } from './common/i18n.js';
export * from './common/i18n.js';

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

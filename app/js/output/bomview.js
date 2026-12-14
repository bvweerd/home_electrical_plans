// Shopping list views: per store (what to buy, packs, prices), comparison of totals, CSV.
import { toCSV } from './schedule.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const ident = (s) => s;
const kr = (v) => (v == null ? '—' : `${Math.round(v).toLocaleString('sv-SE')} kr`);

const GROUPS = { panel: 'Consumer unit', cable: 'Cable and conduit', boxes: 'Boxes and connectors', devices: 'Outlets, switches and points', data: 'Network', safety: 'Safety', outdoor: 'Outdoor', other: 'Other' };

/** Cheapest store per line (only among priced offers). */
function cheapest(line) {
  let best = null;
  for (const [st, v] of Object.entries(line.per)) if (v?.price != null && (!best || v.price < best.price)) best = { store: st, ...v };
  return best;
}

/**
 * The list. mode: 'store' (one column per store) | 'cheapest' (one store per line, the cheapest priced).
 */
export function bomHTML(bom, catalog, t = ident, { mode = 'store' } = {}) {
  const stores = Object.keys(bom.totals);
  const storeName = (s) => catalog.stores[s]?.name ?? s;
  let html = '';
  if (bom.unknown.length) html += `<p class="error">${esc(t('Not in the catalogue'))}: ${bom.unknown.map(esc).join(', ')}</p>`;
  const groups = {};
  for (const l of bom.lines) (groups[l.group] ??= []).push(l);
  html += `<table class="bom"><thead><tr><th>${esc(t('Item'))}</th><th>${esc(t('Swedish name'))}</th><th>${esc(t('Need'))}</th>`;
  html += mode === 'store' ? stores.map((s) => `<th>${esc(storeName(s))}</th>`).join('') : `<th>${esc(t('Buy at'))}</th><th>${esc(t('Price'))}</th>`;
  html += '</tr></thead><tbody>';
  let cheapSum = 0, cheapMissing = 0;
  for (const [g, lines] of Object.entries(groups)) {
    html += `<tr class="group"><th colspan="${mode === 'store' ? 3 + stores.length : 5}">${esc(t(GROUPS[g] ?? g))}</th></tr>`;
    for (const l of lines) {
      const need = `${l.qty}${l.unit === 'm' || l.unit === 'roll' ? ' m' : l.unit === 'pack' ? ` × ${catalog.items[l.id]?.pack_qty ?? ''}` : ''}`;
      html += `<tr data-item="${esc(l.id)}" title="${esc(l.why.join(', '))}"><td>${esc(t(l.name))}</td><td><i>${esc(l.name_sv ?? '')}</i></td><td class="num">${esc(need)}</td>`;
      if (mode === 'store') {
        for (const s of stores) {
          const v = l.per[s];
          if (!v) { html += '<td class="na">—</td>'; continue; }
          const url = v.offers?.[0]?.url;
          const inner = `${esc(v.text)}<br><b>${kr(v.price)}</b>${v.price == null ? ` <span class="verify">${esc(t('price?'))}</span>` : ''}`;
          html += `<td>${url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${inner}</a>` : inner}</td>`;
        }
      } else {
        const c = cheapest(l);
        if (c) cheapSum += c.price; else cheapMissing++;
        const any = c ?? Object.entries(l.per).find(([, v]) => v)?.[1];
        html += `<td>${c ? esc(storeName(c.store)) : `<span class="verify">${esc(t('price?'))}</span>`}</td><td class="num">${c ? `${esc(c.text)} · <b>${kr(c.price)}</b>` : esc(any?.text ?? '')}</td>`;
      }
      html += '</tr>';
    }
  }
  html += '</tbody><tfoot>';
  if (mode === 'store') {
    html += `<tr><th colspan="3">${esc(t('Total (priced items)'))}</th>${stores.map((s) => `<td class="num"><b>${kr(bom.totals[s].sum)}</b>${bom.totals[s].missing ? `<br><span class="verify">+ ${bom.totals[s].missing} ${esc(t('without price'))}</span>` : ''}</td>`).join('')}</tr>`;
  } else {
    html += `<tr><th colspan="4">${esc(t('Total (priced items)'))}</th><td class="num"><b>${kr(cheapSum)}</b>${cheapMissing ? `<br><span class="verify">+ ${cheapMissing} ${esc(t('without price'))}</span>` : ''}</td></tr>`;
  }
  html += '</tfoot></table>';
  html += `<p class="note">${esc(t('Prices are indicative (incl. moms), with the date they were seen; check the store before buying. Lengths include waste and box reserve.'))}</p>`;
  return html;
}

export function bomCSV(bom, catalog, t = ident) {
  const stores = Object.keys(bom.totals);
  const rows = bom.lines.map((l) => {
    const r = { id: l.id, name: t(l.name), name_sv: l.name_sv, qty: l.qty, unit: l.unit };
    for (const s of stores) { r[`${s}_buy`] = l.per[s]?.text ?? ''; r[`${s}_sek`] = l.per[s]?.price ?? ''; }
    return r;
  });
  const cols = [['id', 'id'], ['name', t('Item')], ['name_sv', t('Swedish name')], ['qty', t('Need')], ['unit', t('Unit')],
    ...stores.flatMap((s) => [[`${s}_buy`, `${catalog.stores[s]?.name ?? s}`], [`${s}_sek`, `${catalog.stores[s]?.name ?? s} SEK`]])];
  return toCSV(rows, cols);
}

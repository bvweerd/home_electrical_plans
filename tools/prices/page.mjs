// Read a price from a shop's product page, and a shop's robots.txt. No network and no files here, so the tests can
// feed it saved pieces of HTML.

const number = (s) => { const n = Number(String(s ?? '').replace(',', '.')); return s != null && s !== '' && Number.isFinite(n) && n > 0 ? n : null; };
const attr = (tag, name) => tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1] ?? null;

/** The content of the first <meta itemprop="name">, the price of the product itself (not of the related products). */
function itemprop(html, name) {
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/g)) if (attr(tag, 'itemprop') === name) return attr(tag, 'content');
  return null;
}

/** Magento marks each price; the old price of the product stands between its own final price and that of the next one. */
function bauhausOld(html) {
  const marks = [...html.matchAll(/data-price-amount="([\d.]+)"\s+data-price-type="(finalPrice|oldPrice)"/g)];
  const first = marks.findIndex((m) => m[2] === 'finalPrice');
  if (first < 0) return null;
  for (const m of marks.slice(first + 1)) {
    if (m[2] === 'finalPrice') return null;
    return number(m[1]);
  }
  return null;
}

/** Byggmax writes the old price into the template of the crossed-out price; without a sale it equals the price. */
const byggmaxOld = (html) => number(html.match(/'Gammalt pris'\s*\+\s*formatIntegerSubPrice\(([\d.]+)/)?.[1]);
/** ... and the unit beside the price: "/m", "/st". */
const byggmaxUnit = (html) => html.match(/class="package-unit[^>]*>\s*\/\s*([^\s<]+)\s*</)?.[1] ?? null;

/**
 * @returns {{price: number, ord: number|null, unit: string|null} | null} null: no price of one product on this page
 * (a category page, or the shop changed its pages). `ord` only when the product is on sale.
 */
export function readPrice(store, html) {
  const price = number(itemprop(html, 'price'));
  if (price == null || itemprop(html, 'priceCurrency') !== 'SEK') return null;
  const old = store === 'byggmax' ? byggmaxOld(html) : bauhausOld(html);
  return { price, ord: old != null && old > price ? old : null, unit: store === 'byggmax' ? byggmaxUnit(html) : null };
}

/** A page of a bot check instead of the product: then the shop does not want us, and the run stops there. */
export const isChallenge = (status, html) => [401, 403, 429, 503].includes(status) || /<title>\s*(Just a moment|Client Challenge)/i.test(html);

/** The rules of robots.txt for every crawler (`User-agent: *`). */
export function parseRobots(text) {
  const rules = [];
  let agents = [], inRules = false;
  for (const raw of text.split(/\r?\n/)) {
    const m = raw.replace(/#.*/, '').match(/^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i);
    if (!m) continue;
    const key = m[1].toLowerCase();
    if (key === 'user-agent') {
      if (inRules) { agents = []; inRules = false; }
      agents.push(m[2]);
    } else if (key === 'allow' || key === 'disallow') {
      inRules = true;
      if (agents.includes('*') && m[2]) rules.push({ allow: key === 'allow', path: m[2] });
    }
  }
  return rules;
}

/** The longest rule that matches decides; between equals Allow wins (RFC 9309). */
export function allowed(rules, url) {
  const { pathname, search } = new URL(url);
  let best = null;
  for (const r of rules) {
    const end = r.path.endsWith('$');
    const re = new RegExp('^' + (end ? r.path.slice(0, -1) : r.path).split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + (end ? '$' : ''));
    if (re.test(pathname + search) && (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow))) best = r;
  }
  return best ? best.allow : true;
}

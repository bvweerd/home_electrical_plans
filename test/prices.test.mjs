import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from 'js-yaml';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../tools/lib.mjs';
import { allowed, isChallenge, parseRobots, readPrice } from '../tools/prices/page.mjs';
import { applyUpdates, findOffers, judge } from '../tools/prices/offers.mjs';

const meta = (p) => `<meta itemprop="price" content="${p}" />\n<meta itemprop="priceCurrency"\n  content="SEK" />`;
const mark = (p, t) => `<span data-price-amount="${p}" data-price-type="${t}">`;
const byggmax = (p, old, unit) => `<span class="package-unit" :class="c()">\n /${unit} </span>${meta(p)}<div aria-label="'Gammalt pris' + formatIntegerSubPrice(${old} + x())">`;

test('Bauhaus: the price of the product, not the sale of a related one', () => {
  assert.deepEqual(readPrice('bauhaus', meta(503.7) + mark(503.7, 'finalPrice') + mark(75, 'finalPrice') + mark(499, 'oldPrice')), { price: 503.7, ord: null, unit: null });
  assert.deepEqual(readPrice('bauhaus', meta(25) + mark(25, 'finalPrice') + mark(69, 'diffPrice') + mark(94, 'oldPrice')), { price: 25, ord: 94, unit: null });
});

test('Byggmax: price, unit and old price', () => {
  assert.deepEqual(readPrice('byggmax', byggmax(30.75, 30.75, 'm')), { price: 30.75, ord: null, unit: 'm' });
  assert.deepEqual(readPrice('byggmax', byggmax(25, 30.75, 'm')), { price: 25, ord: 30.75, unit: 'm' });
});

test('a page without one product has no price; a bot check is recognised', () => {
  assert.equal(readPrice('bauhaus', mark(75, 'finalPrice')), null);
  assert.equal(readPrice('bauhaus', meta('')), null);
  assert.ok(isChallenge(403, ''));
  assert.ok(isChallenge(200, '<title>Client Challenge</title>'));
  assert.ok(!isChallenge(200, '<title>Regel</title>'));
});

test('robots.txt: the group for everyone, the longest rule, wildcards', () => {
  const r = parseRobots('User-agent: Other\nDisallow: /\n\nUser-agent: Googlebot\nUser-agent: *\nDisallow: /catalog/ # x\nDisallow: /*?*\nAllow: /*?p=\nDisallow: /*.php$\n');
  const ok = (p) => allowed(r, `https://shop.example${p}`);
  assert.ok(ok('/regel-45x95'));
  assert.ok(!ok('/catalog/x'));
  assert.ok(!ok('/a?b=1'));
  assert.ok(ok('/a?p=2'));
  assert.ok(!ok('/a.php'));
  assert.ok(ok('/a.php5'));
});

test('small steps may be applied; large ones, new prices and other units are held', () => {
  const o = { store: 'bauhaus', price: 100 }, f = (price, ord = null, unit = null) => ({ price, ord, unit });
  assert.equal(judge(o, f(100)).kind, 'same');
  assert.equal(judge(o, f(110)).kind, 'change');
  assert.equal(judge(o, f(60, 100)).kind, 'change'); // a sale: the ordinary price stays
  assert.equal(judge(o, f(60)).kind, 'review');
  assert.equal(judge({ store: 'bauhaus', price: null }, f(60)).kind, 'review');
  assert.equal(judge({ store: 'byggmax', price: 30, unit: 'm' }, f(30, null, 'st')).kind, 'unit');
  assert.equal(judge({ store: 'byggmax', price: 30 }, f(30, null, 'm')).kind, 'unit');
});

test('writing changes only price, ord and seen', () => {
  const text = 'a: # note\n  offers: [{store: jula, price: 5}, {store: bauhaus, product: "Lamp {x}, price: 9", pack_m: 5, price: 25.00, ord: 109.00, seen: 2026-12-14, url: https://b.example/x, verify: true}] # keep\n'
    + 'b: {offers: [{store: bauhaus, price: null, url: https://b.example/y}]}\n';
  const [, x, y] = findOffers(text);
  assert.equal(x.seen, '2026-12-14');
  assert.equal(applyUpdates(text, [{ offer: x, found: { price: 99.5, ord: null } }, { offer: y, found: { price: 10, ord: 12 } }], '2026-12-24'),
    'a: # note\n  offers: [{store: jula, price: 5}, {store: bauhaus, product: "Lamp {x}, price: 9", pack_m: 5, price: 99.50, seen: 2026-12-24, url: https://b.example/x, verify: true}] # keep\n'
    + 'b: {offers: [{store: bauhaus, price: 10, ord: 12, seen: 2026-12-24, url: https://b.example/y}]}\n');
});

test('every offer of the catalogue is found and can be rewritten', () => {
  for (const name of ['catalog/materials_se.yaml', 'tools/prices/watch.yaml']) {
    const text = fs.readFileSync(path.join(ROOT, name), 'utf8'), data = load(text);
    const listed = Array.isArray(data.offers) ? data.offers : Object.values(data.items).flatMap((i) => i.offers ?? []);
    const offers = findOffers(text);
    assert.equal(offers.length, listed.length, name);
    applyUpdates(text, offers.filter((o) => 'price' in o).map((offer) => ({ offer, found: { price: 1, ord: 2 } })), '2026-12-24');
  }
});

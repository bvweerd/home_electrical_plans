// Compare the catalogue with today's prices on the product pages of Bauhaus and Byggmax (docs/prices.md).
//   npm run prices                                   report only
//   npm run prices -- --apply                        write the small changes into the catalogue
//   npm run prices -- --apply --accept <part of url> ... and this one too, although it was held for review
// Run it by hand, not in CI: it asks the shops one page at a time.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { ROOT } from './lib.mjs';
import { allowed, isChallenge, parseRobots, readPrice } from './prices/page.mjs';
import { applyUpdates, findOffers, judge } from './prices/offers.mjs';

const FILES = ['catalog/materials_se.yaml', 'tools/prices/watch.yaml'];
const STORES = { bauhaus: 'https://www.bauhaus.se', byggmax: 'https://www.byggmax.se' };
const INTERVAL_MS = 2000, TIMEOUT_MS = 30000, OLD_DAYS = 90;
const OUT = path.join(ROOT, 'prices');

const { values: args } = parseArgs({ options: { apply: { type: 'boolean', default: false }, accept: { type: 'string', multiple: true, default: [] } } });
const today = new Date().toISOString().slice(0, 10);
const until = (time) => new Promise((r) => setTimeout(r, Math.max(0, time - Date.now())));

async function get(url) {
  const res = await fetch(url, { headers: { 'user-agent': 'price-check/1.0', 'accept-language': 'sv' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  return { status: res.status, url: res.url, type: res.headers.get('content-type') ?? '', body: await res.text() };
}

/** Every page of one shop, one after another. A refusal ends the shop for this run: it is not worked around. */
async function readStore(base, store, urls) {
  const results = new Map(), rest = (error) => { for (const u of urls) if (!results.has(u)) results.set(u, { error }); return results; };
  let rules, next = Date.now() + INTERVAL_MS;
  try {
    const r = await get(`${base}/robots.txt`);
    if (r.status !== 200 || !r.type.startsWith('text/plain')) return rest('robots.txt cannot be read: shop skipped');
    rules = parseRobots(r.body);
  } catch (e) { return rest(`shop not reached: ${e.message}`); }
  for (const url of urls) {
    if (!allowed(rules, url)) { results.set(url, { error: 'not allowed by robots.txt' }); continue; }
    await until(next); // at most one page per shop every two seconds
    next = Date.now() + INTERVAL_MS;
    try {
      const r = await get(url);
      if (isChallenge(r.status, r.body)) return rest(`the shop refuses automatic reading (${r.status}): stopped`);
      const found = r.status === 200 ? readPrice(store, r.body) : null;
      if (r.status !== 200) results.set(url, { error: `page gone (${r.status})` });
      else if (new URL(r.url).pathname !== new URL(url).pathname) results.set(url, { error: `moved to ${r.url}` });
      else results.set(url, found ? { found } : { error: 'no price of one product on this page' });
    } catch (e) { results.set(url, { error: `not read: ${e.message}` }); }
  }
  return results;
}

const files = FILES.map((name) => { const text = fs.readFileSync(path.join(ROOT, name), 'utf8'); return { name, text, offers: findOffers(text) }; });
const all = files.flatMap((f) => f.offers.map((offer) => ({ file: f, offer })));
const read = Object.fromEntries(await Promise.all(Object.entries(STORES).map(async ([store, base]) => {
  const urls = [...new Set(all.filter(({ offer: o }) => o.store === store && o.url).map(({ offer: o }) => o.url))];
  if (urls.length) console.log(`${store}: ${urls.length} pages …`);
  return [store, urls.length ? await readStore(base, store, urls) : new Map()];
})));

const kr = (o) => (o.price == null ? '–' : o.ord != null ? `${o.ord} (now ${o.price})` : `${o.price}`);
const groups = { change: [], review: [], unit: [], error: [], same: [] };
const history = [], used = new Set();
for (const { file, offer } of all) {
  if (!STORES[offer.store] || !offer.url) continue;
  const { found, error } = read[offer.store].get(offer.url);
  const label = `${offer.product ?? offer.url} · ${file.name}:${offer.line}`;
  if (error) { groups.error.push(`${label}: ${error}\n    ${offer.url}`); continue; }
  const { kind, step, why } = judge(offer, found);
  const accept = kind === 'review' && args.accept.find((a) => offer.url.includes(a));
  if (accept) used.add(accept);
  const percent = step ? ` (${step > 0 ? '+' : ''}${(step * 100).toFixed(1)} %)` : '';
  groups[kind].push(`${label}: ${kr(offer)} → ${kr(found)}${percent}${why ? ` – ${accept ? 'accepted' : why}` : ''}`);
  history.push({ date: today, store: offer.store, url: offer.url, ...found });
  if (kind === 'same' || kind === 'change' || accept) (file.updates ??= []).push({ offer, found });
}

const age = (o) => Math.floor((Date.parse(today) - Date.parse(o.seen)) / 864e5);
const byHand = all.filter(({ offer: o }) => !STORES[o.store] && o.price != null && !(age(o) <= OLD_DAYS))
  .map(({ file, offer: o }) => `${o.store}: ${o.product} · ${file.name}:${o.line}, seen ${o.seen ?? 'never'}`);

const section = (title, list) => (list.length ? `\n## ${title} (${list.length})\n\n${list.map((l) => `- ${l}`).join('\n')}\n` : '');
const report = `# Prices ${today}\n\nSEK incl. moms; the ordinary price, with the sale price as "now".\n`
  + section('Changed', groups.change) + section('To review: not applied without --accept', groups.review)
  + section('Another unit: never applied', groups.unit) + section('Not read', groups.error)
  + section(`Older than ${OLD_DAYS} days, to check by hand`, byHand) + `\nUnchanged: ${groups.same.length}\n`;
console.log(`\n${report}`);

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'report.md'), report);
// One line per page and day: a second run on a day replaces the first.
const log = path.join(OUT, 'history.jsonl'), key = (h) => `${h.date} ${h.url}`;
const lines = new Map((fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []).concat(history).map((h) => [key(h), h]));
fs.writeFileSync(log, [...lines.values()].map((h) => JSON.stringify(h) + '\n').join(''));

for (const a of args.accept) if (!used.has(a)) console.log(`--accept ${a}: nothing to review matches`);
if (args.apply) {
  for (const f of files) if (f.updates) fs.writeFileSync(path.join(ROOT, f.name), applyUpdates(f.text, f.updates, today));
  console.log('Written to the catalogue. Look at the diff, then `npm run snapshot -- --update`.');
} else console.log('Nothing written. Use --apply for the changes.');
if (!history.length) process.exitCode = 1;

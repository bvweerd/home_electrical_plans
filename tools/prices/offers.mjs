// The offers in a catalogue file, what a price read from a shop means for each, and writing it back. An offer is one
// inline map on one line, `{store: …, price: …, seen: …, url: …}`; only its price, ord and seen are ever rewritten, so
// comments and layout stay as they are.
import { load } from 'js-yaml';

/** A larger step than this is held for a person: a page may suddenly show a pack instead of a piece. */
export const BIG_STEP = 0.25;
const OFFER = /\{store:(?:"(?:[^"\\]|\\.)*"|[^{}"])*\}/g;

const day = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ?? null);

export function findOffers(text) {
  return [...text.matchAll(OFFER)].map((m) => {
    const o = load(m[0]);
    return { ...o, seen: day(o.seen), start: m.index, source: m[0], line: text.slice(0, m.index).split('\n').length };
  });
}

/** The price the shopping list counts with: the ordinary one when known. */
const counted = (o) => o.ord ?? o.price ?? null;

/** same | change (may be applied) | review (only with --accept) | unit (never applied) */
export function judge(offer, found) {
  if (offer.store === 'byggmax' && !offer.unit) return { kind: 'unit', why: `the offer has no unit; the page says /${found.unit ?? '?'}` };
  if (offer.unit && offer.unit !== found.unit) return { kind: 'unit', why: `the page says /${found.unit ?? '?'}, the catalogue /${offer.unit}` };
  const before = counted(offer), after = counted(found);
  if (before == null) return { kind: 'review', why: 'no price until now' };
  const step = (after - before) / before;
  if (Math.abs(step) > BIG_STEP) return { kind: 'review', step, why: 'a large step' };
  return { kind: offer.price === found.price && (offer.ord ?? null) === found.ord ? 'same' : 'change', step };
}

const money = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

/** The text of one offer with the price found on `date`. */
export function rewrite(source, found, date) {
  // Quoted texts are set aside, so that a product called "…, price: …" cannot be taken for the field.
  const texts = [];
  let s = source.replace(/"(?:[^"\\]|\\.)*"/g, (q) => `\u0000${texts.push(q) - 1}\u0000`);
  s = s.replace(/, ord: [^,}]+/, '').replace(/, seen: [^,}]+/, '');
  s = s.replace(/, price: [^,}]+/, `, price: ${money(found.price)}${found.ord != null ? `, ord: ${money(found.ord)}` : ''}, seen: ${date}`);
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => texts[i]);
}

/** Write the accepted prices into the text of the file. `updates`: {offer, found}[]. */
export function applyUpdates(text, updates, date) {
  let out = text;
  for (const { offer, found } of [...updates].sort((a, b) => b.offer.start - a.offer.start)) {
    const next = rewrite(offer.source, found, date), o = load(next);
    if (o.price !== found.price || (o.ord ?? null) !== found.ord || o.url !== offer.url || o.product !== offer.product) throw new Error(`Line ${offer.line}: cannot rewrite ${offer.source}`);
    out = out.slice(0, offer.start) + next + out.slice(offer.start + offer.source.length);
  }
  return out;
}

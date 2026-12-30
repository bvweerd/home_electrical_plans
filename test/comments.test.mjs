// Notes, photos and remarks: what a link carries, and how remarks of another copy come back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { project, outlet } from './helpers.mjs';
import { addComment, setDone, mergeComments, samePlan, marked } from '../app/js/core/comments.js';
import { forLink, normalise, clone, pictures } from '../app/js/core/model.js';
import { notesHTML } from '../app/js/output/notes.js';

const PHOTO = `data:image/jpeg;base64,${'A'.repeat(40)}`;
const plan = () => project({ points: [outlet('o', 1, 0, { note: 'Behind the <b>sofa</b>', photos: [{ id: 'i1', src: PHOTO, date: '2026-12-30' }] })] });
const point = (p) => p.buildings[0].floors[0].points[0];

test('a note and a photo survive a file; a link carries the note and the remarks, not the photo', () => {
  const p = plan();
  addComment(p, { text: 'Move it up', by: 'E', object: 'o', now: '2026-12-30T10:00:00Z' });
  const file = normalise(JSON.parse(JSON.stringify(p)));
  assert.deepEqual(file, p);
  const link = normalise(forLink(p));
  assert.equal(point(link).note, point(p).note);
  assert.equal(point(link).photos, undefined);
  assert.deepEqual(link.comments, p.comments);
  assert.equal(pictures(p).length, 1);
});

test('a photo from outside must be an embedded picture', () => {
  const p = plan();
  point(p).photos[0].src = 'https://example.com/x.png';
  assert.equal(point(normalise(p)).photos[0].src, null);
});

test('remarks of the other copy are added once, and the last change of one counts', () => {
  const mine = plan(), theirs = normalise(forLink(mine));
  addComment(mine, { text: 'My own', now: '2026-12-30T09:00:00Z' });
  const c = addComment(theirs, { text: 'Use 2.5 mm²', by: 'Electrician', object: 'o', now: '2026-12-30T10:00:00Z' });
  assert.ok(samePlan(mine, theirs));
  assert.deepEqual(mergeComments(mine, theirs), { added: 1, updated: 0 });
  assert.deepEqual(mergeComments(mine, theirs), { added: 0, updated: 0 });
  assert.equal(marked(mine).get('f1').get('o').comments, 1);
  setDone(mine, c.id, true, '2026-12-30T12:00:00Z');
  assert.deepEqual(mergeComments(mine, theirs), { added: 0, updated: 0 }); // the older copy does not reopen it
  assert.equal(mine.comments.find((x) => x.id === c.id).done, true);
  setDone(theirs, c.id, false, '2026-12-30T13:00:00Z');
  assert.deepEqual(mergeComments(mine, theirs), { added: 0, updated: 1 });
  assert.equal(marked(mine).get('f1').get('o').comments, 1);
});

test('another plan shares no ids', () => {
  const other = clone(plan());
  for (const f of other.buildings[0].floors) { f.id = 'zz'; f.rooms = []; f.points = []; }
  assert.equal(samePlan(plan(), other), false);
});

test('the report shows notes and remarks as text, never as markup', () => {
  const p = plan();
  addComment(p, { text: '<img onerror=x>', now: '2026-12-30T10:00:00Z' });
  const h = notesHTML(p, (s) => s);
  assert.ok(h.includes('Behind the &lt;b&gt;sofa&lt;/b&gt;') && h.includes(PHOTO) && h.includes('&lt;img onerror=x&gt;'));
  assert.equal(notesHTML(project(), (s) => s), '');
});

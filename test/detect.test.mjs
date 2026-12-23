// Text in an imported drawing is not a wall: a plan of two rooms with names in large bold letters.
import test from 'node:test';
import assert from 'node:assert/strict';
import { detectPlan } from '../app/js/import/detect.js';

const GLYPHS = { H: ['1001', '1001', '1111', '1001', '1001'], A: ['1111', '1001', '1111', '1001', '1001'], L: ['1000', '1000', '1000', '1000', '1111'], I: ['1', '1', '1', '1', '1'], E: ['1111', '1000', '1110', '1000', '1111'] };

/** A plan of 700 × 440 px: walls of 20 px, a door between the rooms, a window with a pier beside it, and the text. */
function plan(size) {
  const width = 700, height = 440, data = new Uint8Array(width * height * 4).fill(255);
  const rect = (x0, y0, x1, y1, g = 0) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data.fill(g, (y * width + x) * 4, (y * width + x) * 4 + 3); };
  rect(50, 50, 650, 70); rect(50, 370, 650, 390); rect(50, 50, 70, 390); rect(630, 50, 650, 390); rect(340, 50, 352, 390);
  rect(340, 280, 352, 340, 255);                                             // the door
  for (const x of [100, 220]) { rect(x, 50, x + 70, 70, 255); rect(x, 59, x + 70, 60); } // two windows, 50 px of wall between them
  const u = Math.round(size / 5);
  if (u) for (const [x0, word] of [[90, 'HALL'], [380, 'HAILE']]) {
    let x = x0;
    for (const ch of word) { GLYPHS[ch].forEach((row, j) => [...row].forEach((c, i) => { if (c === '1') rect(x + i * u, 160 + j * u, x + (i + 1) * u, 160 + (j + 1) * u); })); x += (GLYPHS[ch][0].length + 1) * u; }
  }
  return { width, height, data };
}

test('large letters do not become walls, and the wall between two windows stays', () => {
  const count = (d) => ({ rooms: d.rooms.length, walls: d.walls.length, openings: d.openings.length });
  const plain = count(detectPlan(plan(0)));
  assert.deepEqual(plain, { rooms: 2, walls: 5, openings: 3 });
  for (const size of [25, 40, 50]) assert.deepEqual(count(detectPlan(plan(size))), plain, `letters of ${size} px`);
});

test('a noisy scan is still read', () => {
  // loose black dots on 1 of 12 pixels: some 130,000 components, more than a function call takes as arguments
  const small = plan(0), k = 4, width = small.width * k, height = small.height * k, data = new Uint8Array(width * height * 4).fill(255);
  let seed = 1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    seed = (seed * 48271) % 2147483647;
    const v = seed % 12 === 0 ? 0 : small.data[(Math.floor(y / k) * small.width + Math.floor(x / k)) * 4];
    data.fill(v, (y * width + x) * 4, (y * width + x) * 4 + 3);
  }
  const d = detectPlan({ width, height, data });
  assert.equal(d.rooms.length, 2);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commonProblems } from '../tools/common.mjs';
import { align, spaces } from '../app/js/ui/common/onplan.js';

test('the files that belong to three apps are the ones in tools/common.json', () => assert.deepEqual(commonProblems(), []));

const box = (x0, y0, x1, y1) => ({ x0, y0, x1, y1 });
test('a dragged box lines up with edges and middles that are near, in each direction apart', () => {
  const bed = box(2, 1, 3.2, 5);
  const a = align(box(3.7, 1.06, 4.9, 5.06), [bed], 0.1);
  assert.ok(Math.abs(a.dy + 0.06) < 1e-9); assert.equal(a.dx, null);
  assert.ok(a.lines.every(([, y1, , y2]) => y1 === y2) && a.lines.length === 3); // top, middle and bottom
  assert.deepEqual(align(box(3.7, 1.4, 4.9, 3), [bed], 0.1), { dx: null, dy: null, lines: [] });
  // the nearest wins
  assert.ok(Math.abs(align(box(3.15, 6, 4, 7), [bed, box(3.18, 8, 4.5, 9)], 0.1).dx - 0.03) < 1e-9);
});
test('the space beside a box is measured to the nearest thing on each side', () => {
  assert.deepEqual(spaces(box(4, 1, 5, 3), [box(1, 1, 2, 3), box(2, 1, 3.4, 5), box(8, 2, 9, 4), box(4, 6, 5, 7)]), [[3.4, 2, 4, 2], [5, 2.5, 8, 2.5], [4.5, 3, 4.5, 6]]);
  assert.deepEqual(spaces(box(0, 0, 1, 1), [box(1, 1, 2, 2)]), []);
});

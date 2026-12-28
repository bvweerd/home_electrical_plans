// The example home of the pages for search engines (tools/pages.mjs): one storey of 118 m² with a detached garage, drawn here room by room.
// Everything electrical in it is a suggestion of the app itself.
import { newProject, newFloor, normalise, uid } from '../app/js/core/model.js';
import { rectBuilding, segments } from '../app/js/import/generate.js';
import { suggestProject } from '../app/js/suggest/index.js';

const EXT = 0.3, INT = 0.12;
// centre lines of the walls, in metres
const ROOMS = [
  ['bedroom', 0, 0, 4, 3.7], ['bathroom', 4, 0, 2.6, 3.7], ['laundry', 6.6, 0, 2, 3.7], ['kitchen', 8.6, 0, 4.2, 3.7],
  ['hall', 0, 3.7, 8.6, 1.4], ['bedroom', 0, 5.1, 3.4, 4.1], ['office', 3.4, 5.1, 2.8, 4.1], ['entrance', 6.2, 5.1, 2.4, 4.1], ['living', 8.6, 3.7, 4.2, 5.5],
].map(([type, x, y, w, h]) => ({ type, x, y, w, h }));
// [kind, x and y on the centre line of its wall, width, sill, height, side it swings to]
const OPENINGS = [
  ['door', 3.2, 3.7, 0.8, 0, undefined, -1], ['door', 6.0, 3.7, 0.8, 0, undefined, -1], ['door', 7.2, 3.7, 0.8], ['door', 2.7, 5.1, 0.8], ['door', 4.1, 5.1, 0.8], ['door', 7.4, 5.1, 0.9], ['door', 8.6, 4.4, 0.9, 0, undefined, -1], ['door', 9.5, 3.7, 1.0],
  ['door', 7.1, 9.2, 1.0], ['door', 12.8, 5.0, 1.2, 0, undefined, -1],
  ['window', 1.8, 0, 1.4, 0.8, 1.2], ['window', 10.7, 0, 1.4, 1.1, 1.0], ['window', 12.8, 7.3, 1.6, 0.8, 1.2], ['window', 10.7, 9.2, 1.8, 0.8, 1.2],
  ['window', 1.7, 9.2, 1.4, 0.8, 1.2], ['window', 4.8, 9.2, 1.4, 0.8, 1.2],
];
// [type, room, x and y of the centre, rot, w, d]
const FIXTURES = [['shower', 1, 4.51, 0.6, 0, 0.9, 0.9], ['washbasin', 1, 4.285, 2.2, 0, 0.6, 0.45], ['toilet', 1, 4.385, 3.1, 0, 0.4, 0.65]];

/** The home with the suggestions of the app. */
export function exampleHome(rules) {
  const p = newProject('Example home'), f = newFloor(), { shared, exterior } = segments(ROOMS);
  const at = (dir, c, v) => (dir === 'h' ? { x: v, y: c } : { x: c, y: v });
  for (const s of [...shared, ...exterior]) f.walls.push({ id: uid('w'), a: at(s.dir, s.c, s.lo), b: at(s.dir, s.c, s.hi), thickness: shared.includes(s) ? INT : EXT, exterior: !shared.includes(s) });
  ROOMS.forEach((r, i) => {
    const t = (side) => (exterior.some((s) => s.room === i && s.side === side) ? EXT : INT) / 2;
    const x0 = r.x + t('left'), x1 = r.x + r.w - t('right'), y0 = r.y + t('top'), y1 = r.y + r.h - t('bottom');
    f.rooms.push({ id: uid('r'), type: r.type, name: null, poly: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => ({ x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 })) });
  });
  for (const [kind, x, y, width, sill = 0, height, side] of OPENINGS) {
    const w = f.walls.find((q) => (q.a.x === q.b.x ? q.a.x === x && y > q.a.y && y < q.b.y : q.a.y === y && x > q.a.x && x < q.b.x));
    if (!w) throw new Error(`no wall at ${x}, ${y}`);
    f.openings.push({ id: uid('o'), wallId: w.id, kind, t: Math.hypot(x - w.a.x, y - w.a.y), width, sill, ...(height ? { height } : {}), ...(side ? { swing: { side } } : {}), exterior: w.exterior });
  }
  for (const [type, room, x, y, rot, w, d] of FIXTURES) f.fixtures.push({ id: uid('x'), type, x, y, rot, w, d, roomId: f.rooms[room].id });
  p.buildings[0].floors = [f];
  p.buildings.push(rectBuilding({ name: 'Garage', width: 6, depth: 4, offset: { x: 16, y: 4 } }));
  Object.assign(p.settings, { ev: true, heatPump: 'none', mainFuse: 25 });
  return suggestProject(normalise(p), rules);
}

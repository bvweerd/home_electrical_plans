// Small hand-made projects for the unit tests: one room, a panel and the points a test needs.
import { loadData } from '../tools/lib.mjs';
import { normalise } from '../app/js/core/model.js';
import { analyse } from '../app/js/analysis/index.js';

export const rules = loadData();

/** Two buildings when `garage` is given; every room is a rectangle [x0, y0, x1, y1]. */
export function project({ settings = {}, rooms = [], fixtures = [], points = [], panel = {}, garage = null, overrides = {} } = {}) {
  const rect = ([x0, y0, x1, y1]) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
  const floor = (id, rs, fx, ps, panels) => ({
    id, name: 'Ground floor', level: 0, walls: [], openings: [],
    rooms: rs.map((r) => ({ id: r.id, name: r.id, type: r.type, poly: rect(r.rect) })), fixtures: fx, points: ps, panels,
  });
  const all = [{ id: 'hall', type: 'hall', rect: [0, 0, 4, 4] }, ...rooms];
  const buildings = [{ id: 'b1', name: 'House', kind: 'main', floors: [floor('f1', all, fixtures, points, [{ id: 'main', kind: 'main', x: 0, y: 2, h: 1.5, angle: 0, roomId: 'hall', ...panel }])] }];
  if (garage) {
    buildings.push({
      id: 'b2', name: 'Garage', kind: 'garage', offset: { x: garage.distance ?? 20, y: 0 }, feed: garage.feed,
      floors: [floor('f2', [{ id: 'garage', type: 'garage', rect: [0, 0, 6, 6] }], [], garage.points ?? [], garage.panel === false ? [] : [{ id: 'sub', kind: 'sub', x: 0, y: 2, h: 1.5, angle: 0, roomId: 'garage' }])],
    });
  }
  return normalise({ name: 'Test', settings: { data: false, ...settings }, buildings, overrides });
}

export const run = (opts) => analyse(project(opts), rules);
export const circuits = (a) => a.plan.boards.flatMap((b) => b.circuits);
export const codes = (a, level) => a.checks.filter((m) => !level || m.level === level).map((m) => m.code);
export const outlet = (id, x, y, extra = {}) => ({ id, type: 'outlet', x, y, h: 0.25, angle: 0, roomId: 'hall', ...extra });
export const appliance = (id, key, extra = {}) => ({ id, type: 'fixed', appliance: key, x: 1, y: 0, h: 1, angle: 0, roomId: 'hall', ...extra });

// A floor from a floor-plan image: detection (walls, openings, rooms, scale) plus text labels (from OCR or
// typed), which name the rooms and place fixtures (K, DM, TM, VVB...). Used by the browser import and by
// tools/import-example.mjs.
import { detectPlan, applyLabels } from './detect.js';
import { newFloor, uid } from '../core/model.js';
import { pointInPoly } from '../core/geom.js';

/**
 * img: { width, height, data (RGBA) }. labels: [{ text, x, y }] in image pixels. rules: { rooms } (room_types.yaml).
 * Returns { floor, det }.
 */
export function floorFromImage(img, { labels = [], rules, src = null, name = 'Ground floor', level = 0, options = {} } = /** @type {any} */ ({})) {
  const det = detectPlan(img, options);
  const f = newFloor(name, level);
  f.background = src ? { src, x: 0, y: 0, scale: det.scale, w: img.width, h: img.height, opacity: 0.35 } : null;
  f.walls = det.walls;
  f.openings = det.openings;
  f.rooms = det.rooms.map((r) => ({ id: uid('r'), poly: r.poly, type: null, name: null, origin: 'import' }));
  const inM = labels.map((l) => ({ text: l.text, x: l.x / det.scale, y: l.y / det.scale }));
  const fx = applyLabels(f.rooms, inM, rules.rooms, pointInPoly);
  f.fixtures = fx.map((x) => ({ id: uid('x'), type: x.type, x: x.x, y: x.y, roomId: x.roomId, origin: `label:${x.fromLabel}` }));
  return { floor: f, det };
}

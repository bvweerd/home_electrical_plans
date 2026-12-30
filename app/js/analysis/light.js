// Light per room by the lumen method: average illuminance on the floor = lumens × utilisation × maintenance / area. It
// tells whether the lamps are of the right order, not how the light is spread. Values and sources: rules/placement.yaml, `light`.
import { ROOM_TYPES, isLight } from '../core/types.js';
import { area } from '../core/geom.js';

/** Lamps that light the room as a whole: not those under a cabinet or outdoors. */
export const lightsRoom = (type) => isLight(type) && !['under_cabinet', 'outdoor_light'].includes(type);

/**
 * The light of one room, or null when there is no guidance for its type:
 * { m2, lux: [low, high], lumens: [low, high] needed, lamps, known (lamps with lumens), planned (lm), gives (lux) }.
 */
export function lightOf(floor, room, rules) {
  const L = rules.placement.light, lux = L.lux[room.type], m2 = area(room.poly);
  if (!lux || !(m2 > 0)) return null;
  const k = L.utilisation * L.maintenance, lamps = floor.points.filter((p) => p.roomId === room.id && lightsRoom(p.type));
  const known = lamps.filter((p) => p.lumens > 0), planned = known.reduce((s, p) => s + p.lumens, 0);
  return { m2, lux, lumens: lux.map((x) => Math.round((x * m2) / k / 50) * 50), lamps: lamps.length, known: known.length, planned, gives: Math.round((planned * k) / m2) };
}

/** Every room with guidance on light, for the report. */
export function lightRooms(project, rules) {
  const out = [];
  for (const b of project.buildings) for (const f of b.floors) for (const room of f.rooms) {
    const light = lightOf(f, room, rules);
    if (light) out.push({ floor: f, room, name: room.name || ROOM_TYPES[room.type], ...light });
  }
  return out;
}

/** Only rooms where all lamps have their lumens are judged. */
export function lightChecks(project, rules) {
  const out = [], source = rules.placement.light.source;
  const msg = (level, code, text, params, ids) => out.push({ level, code, text, params, ids, source });
  for (const r of lightRooms(project, rules)) {
    if (!r.lamps || r.known < r.lamps) continue;
    const params = { label: r.name, lux: r.gives, low: r.lux[0], high: r.lux[1], lm: r.lumens[0] };
    if (r.gives < r.lux[0]) msg('info', 'light_low', 'Light in "{label}": the lamps give about {lux} lux on average; {low} to {high} is usual. {lm} lumens in total reach the lower value.', params, [r.room.id]);
    else if (r.gives > r.lux[1] * 1.5) msg('info', 'light_high', 'Light in "{label}": the lamps give about {lux} lux on average; {low} to {high} is usual. A dimmer makes it adjustable.', params, [r.room.id]);
  }
  return out;
}

// Suggestions the user deleted. Deleting is an edit too, so a new suggestion run must not bring them back. The run
// makes everything again; what matches a remembered deletion is taken out. Kept per floor in floor.removed:
// { of, origin, type, appliance, roomId, x, y, moved }.
import { dist } from './geom.js';

const NEAR = 1; // m: the walls or the other points may have shifted a little since the deletion
/** One per floor at most: recognised by the rule alone, wherever the run places it now. */
const SINGLE = new Set(['rule:panel.main', 'rule:panel.sub', 'rule:panel.media', 'rule:meter', 'rule:ev', 'rule:heat_pump', 'rule:pv_inverter', 'rule:battery', 'rule:switch.window_outlets']);

export const isSingle = (o) => SINGLE.has(o.origin);

const kindOf = (o) => o.type ?? o.kind ?? null;

/** Remember that the user deletes o (from floor[of]), when it is a suggestion (also one they had edited). */
export function rememberRemoved(floor, of, o) {
  if (!['fixtures', 'points', 'panels'].includes(of) || !o.origin?.startsWith?.('rule:')) return;
  (floor.removed ??= []).push({ of, origin: o.origin, type: kindOf(o), appliance: o.appliance ?? null, roomId: o.roomId ?? null, x: o.x, y: o.y, moved: !!o.pinned });
}

/** Take the deleted suggestions out of new ones (list, for floor[of]): every deletion counts for one object. */
export function withoutRemoved(floor, of, list) {
  const left = new Set(list);
  for (const r of floor.removed ?? []) {
    if (r.of !== of) continue;
    let best = null;
    for (const o of left) {
      if (o.pinned || o.origin !== r.origin || kindOf(o) !== r.type || (o.appliance ?? null) !== r.appliance) continue;
      const single = SINGLE.has(r.origin), d = dist(o, r);
      // an object that was moved before it was deleted: the run puts it back in its first place
      if (!single && ((o.roomId ?? null) !== r.roomId || (d > NEAR && !r.moved))) continue;
      if (!best || d < best.d) best = { o, d };
    }
    if (best) left.delete(best.o);
  }
  return list.filter((o) => left.has(o));
}

/** The same for all objects on a floor. single: only what there is one of, or only the rest (false). */
export function dropRemoved(floor, { single }) {
  if (!floor.removed?.length) return;
  for (const of of ['points', 'panels']) {
    const now = floor[of].filter((o) => SINGLE.has(o.origin) === single), keep = new Set(withoutRemoved(floor, of, now));
    floor[of] = floor[of].filter((o) => !now.includes(o) || keep.has(o));
  }
  const ids = new Set(floor.points.map((p) => p.id));
  for (const p of floor.points) if (p.controls && !p.pinned && SINGLE.has(p.origin) === single) p.controls = p.controls.filter((id) => ids.has(id));
}

/** Forget deletions: the next run suggests them again. rules: only these origins; without it all of them. */
export function allowRemoved(floor, rules = null) {
  if (floor.removed) floor.removed = rules ? floor.removed.filter((r) => !rules.includes(r.origin)) : [];
}

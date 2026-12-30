// Remarks on a plan by whoever reads it (the electrician, a house mate), and how they come back into the plan of the
// owner: a share link or file is a copy, so its remarks are merged by their id. A remark hangs on an object or on the
// whole plan. { id, object, floorId, x, y, by, date, text, done, changed }
import { uid, findById, floorsOf } from './model.js';

/** Add a remark. object: the id of what it is about, or null for the whole plan. now: an ISO time. */
export function addComment(project, { text, by = '', object = null, now }) {
  const at = object ? findById(project, object) : null;
  const c = { id: uid('c'), text: text.trim(), by: by.trim(), date: now, changed: now };
  if (at) Object.assign(c, { object, floorId: at.floor.id });
  if (at && Number.isFinite(at.obj.x)) Object.assign(c, { x: at.obj.x, y: at.obj.y });
  (project.comments ??= []).push(c);
  return c;
}

export function setDone(project, id, done, now) {
  const c = project.comments?.find((x) => x.id === id);
  if (c) Object.assign(c, { done, changed: now });
}

/** Take over the remarks of another copy: new ones are added, of one that both have the last change counts. */
export function mergeComments(project, other) {
  const mine = new Map((project.comments ?? []).map((c) => [c.id, c]));
  let added = 0, updated = 0;
  for (const c of other.comments ?? []) {
    if (!c?.id || !c.text) continue;
    const own = mine.get(c.id);
    if (!own) { (project.comments ??= []).push({ ...c }); mine.set(c.id, c); added++; }
    else if ((c.changed ?? '') > (own.changed ?? '')) { Object.assign(own, c); updated++; }
  }
  return { added, updated };
}

/** Are these two copies of one plan? They then share the ids of their walls, rooms or points. */
export function samePlan(a, b) {
  const ids = (p) => new Set([...floorsOf(p)].flatMap(({ floor }) => [floor.id, ...floor.rooms.map((r) => r.id), ...floor.points.map((o) => o.id)]));
  const mine = ids(a);
  return [...ids(b)].some((id) => mine.has(id));
}

/** Objects with a note, photos or an open remark: { floor id: Map(object id → { notes, photos, comments }) }. */
export function marked(project) {
  const out = new Map();
  const put = (floor, o, k, n) => {
    if (!out.has(floor.id)) out.set(floor.id, new Map());
    const m = out.get(floor.id);
    if (!m.has(o.id)) m.set(o.id, { obj: o, note: 0, photos: 0, comments: 0 });
    m.get(o.id)[k] += n;
  };
  for (const { floor } of floorsOf(project)) for (const k of ['rooms', 'fixtures', 'points', 'panels']) for (const o of floor[k]) {
    if (o.note) put(floor, o, 'note', 1);
    if (o.photos?.length) put(floor, o, 'photos', o.photos.length);
  }
  for (const c of project.comments ?? []) {
    if (c.done || !c.object) continue;
    const f = findById(project, c.object);
    if (f) put(f.floor, f.obj, 'comments', 1);
  }
  return out;
}

export const MAX_PHOTOS = 4; // per object: a plan must stay small enough for the browser and for Undo

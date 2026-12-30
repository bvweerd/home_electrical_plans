// In Nextcloud the browser keeps every plan it has open, each in its own place, as a copy of the file (cloudmenu.js).
// On the public site there is one plan and no shelf (store.js).
import { clone, floorsOf, pictures } from '../core/model.js';
import { key } from './host.js';

const PLAN = key('hep.plan:'), LINK = key('hep.file:'), OPEN = key('hep.open');
const read = (k) => { try { return JSON.parse(localStorage.getItem(k) ?? 'null'); } catch { return null; } };

/** Did a plan lose a picture? (Also a plan from a share link has none: then its file has none either.) */
export const bare = (p) => pictures(p).some((b) => !b.src);
/** Put the pictures of the file back. */
export function heal(p, file) {
  const from = new Map([...floorsOf(file)].map(({ floor }) => [floor.id, floor.background?.src]));
  for (const { floor } of floorsOf(p)) if (floor.background && !floor.background.src) floor.background.src = from.get(floor.id) ?? null;
  const photos = new Map(pictures(file).filter((x) => x.id).map((x) => [x.id, x.src]));
  for (const x of pictures(p)) if (x.id && !x.src) x.src = photos.get(x.id) ?? null;
}

export class Shelf {
  constructor() { this.id = null; }

  /** The ids of the plans in this browser. */
  ids() { return Object.keys(localStorage).filter((k) => k.startsWith(PLAN)).map((k) => k.slice(PLAN.length)).sort(); }
  read(id) { return read(PLAN + id); }
  /** The id of the plan that was open last. */
  last() { const id = localStorage.getItem(OPEN); return id && this.read(id) ? id : null; }
  link(id) { return read(LINK + id); }
  setLink(id, link) { if (link) localStorage.setItem(LINK + id, JSON.stringify(link)); else localStorage.removeItem(LINK + id); }

  /** Another plan is open (null: one that is not kept yet). */
  use(id) { this.id = id; if (id) localStorage.setItem(OPEN, id); }
  newId() { return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`; }

  /**
   * Keep the open plan. The browser has little room and a floor plan as a picture is large: when it is full, first the
   * pictures of plans that have a file go, then those of this plan. They come back from the file. False: it did not fit.
   */
  save(project) {
    if (!this.id) this.use(this.newId());
    const put = (id, p) => { try { localStorage.setItem(PLAN + id, JSON.stringify(p)); return true; } catch { return false; } };
    const strip = (p) => { const c = clone(p); for (const b of pictures(c)) b.src = null; return c; };
    if (put(this.id, project)) return true;
    for (const id of this.ids()) {
      const p = id === this.id || !this.link(id) ? null : this.read(id);
      if (p && !bare(p) && pictures(p).length) { put(id, strip(p)); if (put(this.id, project)) return true; }
    }
    return put(this.id, strip(project));
  }
}

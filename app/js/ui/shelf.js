// The plans in this browser, each in its own place. In Nextcloud they are copies of files (common/cloudmenu.js).
import { clone, floorsOf, pictures } from '../core/model.js';
import { host, key } from './common/host.js';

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

const ONE = 'hep.project.v1';

export class Shelf {
  constructor() { this.id = null; }

  /** The one plan of before there were several gets a place. There may be no room for it twice; what cannot be read stays where it is. */
  before() {
    const text = host ? null : localStorage.getItem(ONE);
    if (!text || !read(ONE)?.buildings) return;
    const id = localStorage.getItem(`${PLAN}0`) === null ? '0' : this.newId(); // a tab with the app of before can write it once more
    localStorage.removeItem(ONE);
    try { localStorage.setItem(PLAN + id, text); localStorage.setItem(OPEN, localStorage.getItem(OPEN) ?? id); } catch { localStorage.removeItem(PLAN + id); localStorage.setItem(ONE, text); }
  }

  /** The ids of the plans in this browser. */
  ids() { return Object.keys(localStorage).filter((k) => k.startsWith(PLAN)).map((k) => k.slice(PLAN.length)).sort(); }
  read(id) { return read(PLAN + id); }
  /** The id of the plan that was open last; when that is gone or damaged the newest one. */
  last() { return [localStorage.getItem(OPEN), ...this.ids().reverse()].find((id) => id && this.read(id)?.buildings) ?? null; }
  link(id) { return read(LINK + id); }
  setLink(id, link) { if (link) localStorage.setItem(LINK + id, JSON.stringify(link)); else localStorage.removeItem(LINK + id); }

  remove(id) { localStorage.removeItem(PLAN + id); localStorage.removeItem(LINK + id); if (localStorage.getItem(OPEN) === id) localStorage.removeItem(OPEN); }
  /** Is this the place of the open plan (a storage event)? */
  mine(k) { return !!this.id && k === PLAN + this.id; }
  /** Put a plan beside the others without opening it. @returns {string | null} its id; null when there is no room */
  add(project) { const id = this.newId(); try { localStorage.setItem(PLAN + id, JSON.stringify(project)); return id; } catch { return null; } }

  /** Another plan is open (null: one that is not kept yet). */
  use(id) { this.id = id; if (id) localStorage.setItem(OPEN, id); }
  newId() { return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`; }

  /**
   * Keep the open plan. The browser has little room and a floor plan as a picture is large: when it is full, first the
   * pictures of plans that have a file go, then those of this plan. They come back from the file.
   * @returns {'all' | 'bare' | 'no'} bare: kept without its pictures; no: not kept
   */
  save(project) {
    if (!this.id) this.use(this.newId());
    const put = (id, p) => { try { localStorage.setItem(PLAN + id, JSON.stringify(p)); return true; } catch { return false; } };
    const strip = (p) => { const c = clone(p); for (const b of pictures(c)) b.src = null; return c; };
    if (put(this.id, project)) return 'all';
    for (const id of this.ids()) {
      const p = id === this.id || !this.link(id) ? null : this.read(id);
      if (p && !bare(p) && pictures(p).length) { put(id, strip(p)); if (put(this.id, project)) return 'all'; }
    }
    return put(this.id, strip(project)) ? 'bare' : 'no';
  }
}

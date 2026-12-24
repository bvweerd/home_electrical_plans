// Keeps the plans of the browser and their files in Nextcloud the same, without a page: what belongs to which file, what was
// changed, and one save that never overwrites the work of somebody else. The menu and the questions are in cloudmenu.js.
//
// The link of a plan: { id, path, rev, name, asked, saved, bare, readonly, gone }. saved: fingerprint of what is in the file
// (bare: of the same plan as this browser keeps it, without its pictures); name: the file name that this app gave, which
// follows the name of the plan until the file is renamed in Files; asked: the name it wanted, which can be taken.
import { fileName, nameOf } from './cloud.js';

/**
 * What the app gives (`plans`): id: of the open plan, null while it is not kept yet (an example, a shared link); project: the
 * open plan; list: all in this browser; read: one of them; keep: write the open plan now; clean: check and complete a plan,
 * throws on something else; open: one of the browser; add: a plan beside the others, open it and keep it; take: a newer version
 * of the open one; link, setLink: see above; busy: the user is in the middle of something; heal: put the pictures of the file
 * back into a plan that lost them in the browser, true when there were any to look for.
 * @typedef {{ id: () => string | null, project: () => any, list: () => { id: string, name: string }[], read: (id: string) => any, keep: () => void,
 *   clean: (p: any) => any, open: (id: string) => void, add: (p: any) => void, take: (p: any) => void, link: (id: string) => any,
 *   setLink: (id: string, link: any) => void, busy: () => boolean, fresh: () => void, bare?: (p: any) => boolean, heal?: (p: any, file: any) => void }} Plans
 */

/** A short fingerprint of a text. @param {string} s */
export function print(s) {
  let a = 5381, b = 52711;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = (a * 33) ^ c; b = (b * 31) ^ c; a |= 0; b |= 0; }
  return `${s.length}.${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`;
}

export class CloudSync {
  /** @param {import('./cloud.js').Cloud} cloud @param {Plans} plans */
  constructor(cloud, plans) {
    this.cloud = cloud; this.plans = plans;
    // Another tab can save the same plan. This tab remembers which version its plan came from, not what the other tab noted
    // since. `mine` holds the fingerprints of the open plan as it was here, so that a file with one of those (written by the
    // tab next door, or by a save of which the answer got lost) is not taken for the work of somebody else.
    /** @type {{ id: string | null, link: any, mine: Set<string> }} */ this.tab = { id: null, link: null, mine: new Set() };
  }

  here() { const id = this.plans.id(); if (this.tab.id !== id) this.tab = { id, link: null, mine: new Set() }; return this.tab; }
  get mine() { return this.here().mine; }
  /** @param {string | null} id */
  link(id) { if (!id) return null; if (id !== this.plans.id()) return this.plans.link(id); const h = this.here(); return (h.link ??= this.plans.link(id)); }
  setLink(id, link) { if (id === this.plans.id()) this.here().link = link; this.plans.setLink(id, link); }

  /** The fingerprint of a plan as it comes back from a file, so that the order of its fields or a filled in default is no change. */
  mark(p) { return print(JSON.stringify(this.plans.clean(structuredClone(p)))); }
  dirty(p, link) { const m = this.mark(p); return !link || (m !== link.saved && m !== link.bare); }
  remember() { if (this.plans.id()) this.mine.add(this.mark(this.plans.project())); }
  heal(p, file) { if (this.plans.bare?.(p)) this.plans.heal?.(p, this.plans.clean(file)); }

  /** A file in the browser: in the place of the plan it belongs to when that has no changes, else beside it. @returns {string} the state */
  put(meta, raw, rev) {
    const { plans } = this, project = plans.clean(raw), known = plans.list().find((p) => this.link(p.id)?.id === meta.id);
    if (known && known.id !== plans.id()) plans.open(known.id);
    const old = known ? this.link(known.id) : null;
    if (old && !this.dirty(plans.project(), old)) plans.take(project);
    else {
      if (known) this.setLink(known.id, null); // mine goes on as a plan, and so as a file, of its own
      plans.add(project);
    }
    plans.keep();
    const id = plans.id(), file = nameOf(meta.path), follows = file === fileName(project.name, this.cloud.ext); // else renamed in Files: that name stays
    if (!id) throw new Error('This browser has no room left.');
    this.remember();
    this.setLink(id, { id: meta.id, path: meta.path, rev, name: follows ? file : old?.name ?? null, asked: follows ? file : old?.asked ?? null, saved: this.mark(plans.project()), readonly: !meta.writable });
    return meta.writable ? 'saved' : 'readonly';
  }

  /** Bring one plan to its file. @param {string} id @returns {Promise<string>} what became of it */
  async save(id) {
    const { plans, cloud } = this, now = id === plans.id(), live = now ? plans.project() : plans.read(id);
    if (!live) return 'saved';
    let l = this.link(id);
    if (l?.gone) return 'gone';
    if (l?.readonly) return 'readonly';
    const name = fileName(live.name, cloud.ext), bare = !!plans.bare?.(live), changed = this.dirty(live, l);
    if (l && !changed && l.asked === name && !(bare && now)) return 'saved';
    const kept = this.mark(live);
    if (l && bare) { this.heal(live, (await cloud.read(l.path)).project); if (now) this.remember(); }
    const p = structuredClone(live), text = this.mark(p);
    if (!l) {
      const m = await cloud.create(name, p);
      if (!m) throw new Error('create');
      l = { id: m.id, path: m.path, rev: m.rev, name: nameOf(m.path), asked: name, saved: text };
    } else if (text !== l.saved) {
      l = await this.replace(l, p, now);
      if (l.state) { const { state, ...link } = l; this.setLink(id, state === 'gone' ? { ...link, gone: true } : link); return state; }
      l = { ...l, saved: text };
    } else if (kept !== text) l = { ...l, bare: kept };
    this.setLink(id, l); // the plan is safe; a new name can wait for the next time
    if (l.asked !== name) {
      if (l.name) { const path = await cloud.rename(l.path, name); l = { ...l, path, name: nameOf(path) }; }
      this.setLink(id, { ...l, asked: name });
    }
    return 'saved';
  }

  /** Write a plan over the version its link knows. Gives the new link, with `state` when that could not be done. */
  async replace(link, p, now) {
    const { cloud } = this, rev = await cloud.write(link.path, p, link.rev);
    if (rev) return { ...link, rev };
    const m = await cloud.find(link);
    if (!m) return { ...link, state: 'gone' };
    let l = { ...link, path: m.path, name: nameOf(m.path) === link.name ? link.name : null }; // renamed in Files: that name stays
    if (m.rev !== l.rev) {
      const x = await cloud.read(m.path), theirs = this.mark(x.project);
      if (!now || !this.mine.has(theirs)) return { ...l, state: 'conflict' };
      l = { ...l, rev: x.rev, saved: theirs };
    }
    const second = await cloud.write(l.path, p, l.rev);
    return second ? { ...l, rev: second } : { ...l, state: 'conflict' };
  }
}

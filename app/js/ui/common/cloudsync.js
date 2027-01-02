// Keeps the plans of the browser and their files in Nextcloud the same, without a page: what belongs to which file, what was
// changed, and one save that never overwrites the work of somebody else. The menu and the questions are in cloudmenu.js.
// This file is the same in every app (npm run common).
//
// The link of a plan: { id, path, rev, name, asked, saved, bare, readonly, gone }. saved: fingerprint of what is in the file
// (bare: of the same plan as this browser keeps it, without its pictures); name: the file name that this app gave, which
// follows the name of the plan until the file is renamed in Files; asked: the name it wanted, which can be taken;
// refused: the version that the server did not let us replace.
import { fileName, nameOf } from './cloud.js';

/**
 * What the app gives (`plans`): id: of the open plan, null while it is not kept yet (an example, a shared link); project: the
 * open plan; list: all in this browser; read: one of them; keep: write the open plan now; clean: check and complete a plan,
 * throws on something else; open: one of the browser; add: a plan beside the others, open it and keep it; take: a newer version
 * of the open one (add and take give true when they changed something in it that has to go to the file); apart: a plan is about to go on as
 * a file of its own; link, setLink: see above; busy: the user is in the middle of something; heal: put the pictures of the file
 * back into a plan that lost them in the browser, true when there were any to look for; about: what the link of a file that was
 * just opened must remember besides; beside: bring along what is not in the file itself (photos), after every save.
 * @typedef {{ id: () => string | null, project: () => any, list: () => { id: string, name: string }[], read: (id: string) => any, keep: () => void,
 *   clean: (p: any) => any, open: (id: string) => void, add: (p: any, meta?: any) => any, take: (p: any, meta?: any) => any, apart?: (id: string, link: any) => any, link: (id: string) => any,
 *   setLink: (id: string, link: any) => void, busy: () => boolean, fresh: () => void, bare?: (p: any) => boolean, heal?: (p: any, file: any) => void,
 *   about?: (p: any) => any, beside?: (p: any, link: any, cloud: import('./cloud.js').Cloud, set: (link: any) => void) => Promise<void> }} Plans
 */

/** A short fingerprint of a text. @param {string} s */
export function print(s) {
  let a = 5381, b = 52711;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = (a * 33) ^ c; b = (b * 31) ^ c; a |= 0; b |= 0; }
  return `${s.length}.${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`;
}

/** The user did not want to leave the plan that is open. */
const stayed = () => Object.assign(new Error('stayed'), { stayed: true });

export class CloudSync {
  /** @param {import('./cloud.js').Cloud} cloud @param {Plans} plans */
  constructor(cloud, plans) {
    this.cloud = cloud; this.plans = plans;
    // Another tab can save the same plan. This tab remembers which version its plan came from, not what the other tab noted
    // since. `mine` holds the fingerprints of the open plan as it was here, so that a file with one of those (written by the
    // tab next door, or by a save of which the answer got lost) is not taken for the work of somebody else.
    /** @type {{ id: string | null, link: any, mine: Set<string> }} */ this.tab = { id: null, link: null, mine: new Set() };
    /** Links for which the browser has no room: without them every try would make one more file. @type {Map<string, any>} */ this.unkept = new Map();
  }

  here() { const id = this.plans.id(); if (this.tab.id !== id) this.tab = { id, link: null, mine: new Set() }; return this.tab; }
  get mine() { return this.here().mine; }
  /** @param {string | null} id */
  link(id) { if (!id) return null; if (id !== this.plans.id()) return this.unkept.get(id) ?? this.plans.link(id); const h = this.here(); return (h.link ??= this.unkept.get(id) ?? this.plans.link(id)); }
  setLink(id, link) {
    if (id === this.plans.id()) this.here().link = link;
    this.unkept.delete(id);
    try { this.plans.setLink(id, link); } catch { this.unkept.set(id, link); }
  }
  /** Can this version of the app read the plan? @param {() => any} get */
  reads(get) { try { const p = get(); return !p || !!this.mark(p); } catch { return false; } }

  /** May this file be written? A server can say so and refuse it all the same (a rule for the folder): then not again for that version. */
  may(l, m) { return m.writable && l.refused !== m.rev; }
  /** Somebody gave or took the right to change the file. @param {string} id @param {import('./cloud.js').Meta} m @param {boolean} [again] the user asks: try it once more */
  allowed(id, m, again) {
    const { refused, ...l } = this.link(id), may = m.writable && (again || refused !== m.rev);
    if (may !== !l.readonly) this.setLink(id, { ...l, readonly: !may, ...(may || !refused ? {} : { refused }) });
  }
  /** The app itself changes a plan: when its file may not be written and the user changed nothing, that is no change to save. @param {string} id @param {() => void} change */
  within(id, change) {
    const l = this.link(id), same = l?.readonly && !this.dirty(this.plans.read(id), l);
    change(); if (same) this.setLink(id, { ...l, saved: this.mark(this.plans.read(id)) });
  }

  /** The fingerprint of a plan as it comes back from a file, so that the order of its fields or a filled in default is no change. */
  mark(p) { return print(JSON.stringify(this.plans.clean(structuredClone(p)))); }
  dirty(p, link) { const m = this.mark(p); return !link || (m !== link.saved && m !== link.bare); }
  remember() { if (this.plans.id()) this.mine.add(this.mark(this.plans.project())); }
  heal(p, file) { if (this.plans.bare?.(p)) this.plans.heal?.(p, this.plans.clean(file)); }

  /** A file in the browser: in the place of the plan it belongs to when that has no changes, else beside it. @returns {string} the state */
  put(meta, raw, rev) {
    const { plans } = this, project = plans.clean(raw), known = plans.list().find((p) => this.link(p.id)?.id === meta.id);
    if (known && known.id !== plans.id()) { plans.open(known.id); if (plans.id() !== known.id) throw stayed(); }
    const old = known ? this.link(known.id) : null;
    let own;
    if (old && !this.dirty(plans.project(), old)) own = plans.take(project, meta);
    else {
      const was = plans.id();
      own = plans.add(project, meta);
      if (was && plans.id() === was) throw stayed(); // and it keeps its own file
      if (known) this.setLink(known.id, null); // mine goes on as a plan, and so as a file, of its own
    }
    plans.keep();
    const id = plans.id(), file = nameOf(meta.path), follows = file === fileName(project.name, this.cloud.ext); // else renamed in Files: that name stays
    if (!id) throw new Error('This browser has no room left.');
    this.remember();
    this.setLink(id, { ...plans.about?.(plans.project()), id: meta.id, path: meta.path, rev, name: follows ? file : old?.name ?? null, asked: follows ? file : old?.asked ?? null, saved: this.mark(own === true && meta.writable ? raw : plans.project()), readonly: !meta.writable });
    return meta.writable ? 'saved' : 'readonly';
  }

  /** Bring one plan to its file. When the server refuses it, that is about this plan and not about the one that is open. @param {string} id @returns {Promise<string>} what became of it */
  async save(id) {
    try {
      const state = await this.file(id), { plans } = this;
      if (state === 'saved' && plans.beside && this.link(id)) {
        try { await plans.beside(id === plans.id() ? plans.project() : plans.read(id), this.link(id), this.cloud, (l) => this.setLink(id, l)); }
        catch (e) { if (e.status !== 403) throw e; } // only the folder is closed: the plan itself is saved
      }
      return state;
    } catch (e) {
      if (e.status !== 403) throw e;
      const l = this.link(id);
      if (l) { this.setLink(id, { ...l, readonly: true, refused: l.rev }); return 'readonly'; }
      if (id === this.plans.id()) throw e;
      return 'offline'; // no file yet, and none may be made: said when that plan is open
    }
  }

  /** @param {string} id @returns {Promise<string>} */
  async file(id) {
    const { plans, cloud } = this, now = id === plans.id(), live = now ? plans.project() : plans.read(id);
    if (!live) return 'saved';
    let l = this.link(id);
    if (l?.gone) return 'gone';
    if (l?.readonly) return 'readonly';
    const name = fileName(live.name, cloud.ext), bare = !!plans.bare?.(live), changed = this.dirty(live, l);
    if (l && !changed && l.asked === name && !(bare && now)) return 'saved';
    const kept = this.mark(live);
    if (l && bare) {
      const m = await cloud.find(l);
      if (!m) { this.setLink(id, { ...l, gone: true }); return 'gone'; }
      l = this.moved(l, m);
      const there = (await cloud.read(l.path)).project;
      if (!there || !this.reads(() => there)) { this.setLink(id, l); return 'conflict'; }
      this.heal(live, there); if (now) this.remember();
    }
    const p = structuredClone(live), text = this.mark(p);
    if (!l) {
      const m = await cloud.create(name, p, async (path) => {
        const there = await cloud.meta(path);
        if (!there?.writable || plans.list().some((x) => this.link(x.id)?.id === there.id)) return false;
        const x = await cloud.read(path); return this.reads(() => x.project) && !!x.project && this.mark(x.project) === text;
      });
      if (!m) throw new Error('create');
      l = { id: m.id, path: m.path, rev: m.rev, name: nameOf(m.path), asked: name, saved: text };
    } else if (text !== l.saved) {
      l = await this.replace(l, p, now);
      if (l.state) { const { state, ...link } = l; this.setLink(id, state === 'gone' ? { ...link, gone: true } : link); return state; }
      l = { ...l, saved: text };
    } else if (kept !== text) l = { ...l, bare: kept };
    this.setLink(id, l); // the plan is safe; a new name can wait for the next time
    if (l.asked !== name) {
      // not allowed (a shared folder): the old name stays, and the plan is saved all the same
      if (l.name) try { const path = await cloud.rename(l.path, name); l = { ...l, path, name: nameOf(path) }; } catch (e) { if (e.status !== 403) throw e; }
      this.setLink(id, { ...l, asked: name });
    }
    return 'saved';
  }

  /** The link of a file that may have another place by now; renamed in Files: that name stays. */
  moved(link, m) { return { ...link, path: m.path, name: nameOf(m.path) === link.name ? link.name : null }; }

  /** Write a plan over the version its link knows. Gives the new link, with `state` when that could not be done. */
  async replace(link, p, now) {
    const { cloud } = this, rev = await cloud.write(link.path, p, link.rev);
    if (rev) return { ...link, rev };
    const m = await cloud.find(link);
    if (!m) return { ...link, state: 'gone' };
    let l = this.moved(link, m);
    if (m.rev !== l.rev) {
      const x = await cloud.read(m.path);
      if (!x.project || !this.reads(() => x.project)) return { ...l, state: 'conflict' };
      const theirs = this.mark(x.project);
      if (!now || !this.mine.has(theirs)) return { ...l, state: 'conflict' };
      l = { ...l, rev: x.rev, saved: theirs };
    }
    const second = await cloud.write(l.path, p, l.rev);
    return second ? { ...l, rev: second } : { ...l, state: 'conflict' };
  }
}

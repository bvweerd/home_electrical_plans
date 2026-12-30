// What can be done with the selection: the clipboard, finding the same, lining up, and the menus for it.
import { copyObjects, pasteObjects, alignObjects, distributeObjects, levelObjects, sameType, inRoom } from './arrange.js';
import { openMenu } from './popmenu.js';
import { roomAtPoint } from './edit.js';
import { POINT_TYPES } from '../core/types.js';
import { t } from './i18n.js';

export class Selection {
  constructor(app, menu) { Object.assign(this, { app, menu, clip: null }); }
  get store() { return this.app.store; }
  get ids() { return [...this.store.selected]; }
  get editing() { return ['plan', 'points'].includes(this.app.canvas.mode); }
  box = (f, kind, o) => this.app.canvas.boxOf(f, kind, o);

  all() {
    if (!this.editing) return;
    const f = this.store.floor;
    this.store.select(this.app.canvas.picks().filter((k) => k !== 'rooms').flatMap((k) => f[k].map((o) => o.id))); // rooms follow their walls
  }
  /** Everything here like what is selected: the same type, or on the same group. */
  type() { this.keep(sameType(this.store.floor, this.ids)); }
  group() {
    const by = this.app.analysis?.plan.byPoint, keys = new Set(this.ids.map((id) => by?.get(id)?.key).filter(Boolean));
    this.keep(this.store.floor.points.filter((p) => keys.has(by?.get(p.id)?.key)).map((p) => p.id));
  }
  room(p) { this.keep(inRoom(this.store.floor, p, this.app.canvas.picks())); }
  keep(ids) { if (ids.length) this.store.select(ids); }

  copy() {
    const clip = copyObjects(this.store.floor, this.ids);
    if (!clip) { this.app.toast(t('This cannot be copied.')); return false; }
    clip.times = 1; // the first copy on this floor stands beside the original
    this.clip = clip;
    this.app.toast(t('Copied: {n}. Paste with Ctrl/⌘ + V, also on another floor.', { n: clip.items.length }));
    return true;
  }
  /** Copy and remove; what cannot be copied (a panel) stays. */
  cut() {
    const clip = copyObjects(this.store.floor, this.ids);
    if (!clip) { this.app.toast(t('This cannot be copied.')); return; }
    this.clip = clip; // times 0: pasted on this floor it comes back at its place
    this.app.deleteSelected(clip.items.map((x) => x.obj.id));
  }
  /** at: a place on the plan; without it beside the original, or at the same place on another floor. */
  paste(at = null) {
    if (!this.clip) return;
    if (!this.editing) { this.app.toast(t('Paste in Floor plan or Points.')); return; }
    const plan = this.clip.items.some((x) => ['walls', 'rooms', 'openings'].includes(x.kind));
    const r = this.store.commit(() => pasteObjects(this.store.floor, this.clip, at));
    if (plan && this.app.canvas.mode !== 'plan') this.app.setMode('plan');
    if (r.ids.length) this.store.select(r.ids);
    if (r.missed) this.app.toast(t('{n} not pasted: there is no wall for it here.', { n: r.missed }));
  }

  arrange(fn) {
    const r = this.store.commit(() => fn(this.store.floor, this.ids));
    if (r.stuck) this.app.toast(t('{n} stayed where they are: their wall does not run that way.', { n: r.stuck }), 5000, r.moved > 0);
  }
  align(side) { this.arrange((f, ids) => alignObjects(f, ids, side, this.box)); }
  distribute(k) { this.arrange((f, ids) => distributeObjects(f, ids, k, this.box)); }
  level() { this.store.commit(() => levelObjects(this.store.floor, this.ids)); }

  alignItems() {
    const sel = this.app.canvas.selection(), n = sel.length, wall = sel.filter((x) => x.kind === 'points' && x.obj.h != null);
    return [
      { label: t('Left sides'), run: () => this.align('left') },
      { label: t('Middles, side to side'), run: () => this.align('centre') },
      { label: t('Right sides'), run: () => this.align('right') },
      null,
      { label: t('Upper sides'), run: () => this.align('top') },
      { label: t('Middles, up and down'), run: () => this.align('middle') },
      { label: t('Lower sides'), run: () => this.align('bottom') },
      null,
      { label: t('Same space side to side'), off: n < 3, run: () => this.distribute('x') },
      { label: t('Same space up and down'), off: n < 3, run: () => this.distribute('y') },
      wall.length > 1 && null,
      wall.length > 1 && { label: t('Same height ({h} m)', { h: wall[0].obj.h }), run: () => this.level() },
    ].filter((x) => x !== false);
  }
  openAlign(x, y) { openMenu(this.menu, this.alignItems(), x, y); }

  /** The menu of the right mouse button. at: on the screen, p: on the plan (null: opened with a key), tg: what lies there. */
  open(at, p, tg = null) {
    const { app, store } = this, c = app.canvas, items = [], sel = c.selection(), some = (...k) => sel.some((x) => k.includes(x.kind)), group = tg && app.analysis?.plan.byPoint.get(tg.id);
    if (this.editing) {
      if (sel.length) {
        const byPoint = app.analysis?.plan.byPoint;
        items.push(
          some('points', 'fixtures', 'openings') && { label: t('Duplicate'), key: 'Ctrl+D', icon: 'copy', run: () => app.duplicateSelected() },
          { label: t('Copy'), key: 'Ctrl+C', run: () => this.copy() },
          { label: t('Cut'), key: 'Ctrl+X', run: () => this.cut() },
        );
        if (this.clip) items.push(this.pasteItem(p));
        items.push(null, some('fixtures') && { label: t('Rotate 90°'), key: 'R', icon: 'rotate', run: () => app.rotateSelected() },
          sel.length > 1 && { label: t('Line up and spread out'), run: () => this.openAlign(at.x, at.y) }, null,
          { label: t('Select the same type'), run: () => this.type() },
          sel.some((x) => byPoint?.get(x.obj.id)) && { label: t('Select the same group'), run: () => this.group() });
      } else if (this.clip) items.push(this.pasteItem(p));
      if (p && roomAtPoint(store.floor, p)) items.push({ label: t('Select all in this room'), run: () => this.room(p) });
      items.push({ label: t('Select all'), key: 'Ctrl+A', run: () => this.all() });
      if (sel.length) items.push(null, { label: t('Delete'), key: 'Del', icon: 'remove', danger: true, run: () => app.deleteSelected() });
      else items.push(null, { label: t('Fit the plan'), key: 'F', icon: 'fit', run: () => c.fit() });
    } else {
      if (group) items.push({ label: `${t('Group')} ${group.numberLabel} · ${t(group.label)}`, run: () => { app.showRun(group.key); app.side.show('groups'); } });
      if (tg?.kind === 'points') items.push({ label: t(POINT_TYPES[tg.obj.type]?.label ?? tg.obj.type), run: () => { store.select(tg.id); app.side.show('props'); } });
      items.push(null, { label: t('Fit the plan'), key: 'F', icon: 'fit', run: () => c.fit() });
    }
    openMenu(this.menu, items.filter((x) => x !== false), at.x, at.y);
  }
  pasteItem(p) { return p ? { label: t('Paste here'), run: () => this.paste(p) } : { label: t('Paste'), key: 'Ctrl+V', run: () => this.paste() }; }
}

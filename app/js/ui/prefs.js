// How this person likes to work: kept in the browser, never in the plan (the plan stays the same for everyone who opens it).
import { key } from './common/host.js';

const KEY = 'hep.view';
const list = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : null);
const perMode = (v) => Object.fromEntries(Object.entries(v && typeof v === 'object' ? v : {}).map(([k, x]) => [k, list(x)]).filter(([, x]) => x));

function load() {
  let v = null;
  try { v = JSON.parse(localStorage.getItem(key(KEY))); } catch { /* damaged or not allowed: the defaults */ }
  v = v && typeof v === 'object' ? v : {};
  return {
    snap: v.snap !== false, // drawing snaps to the grid, wall ends and straight lines; furniture lines up
    wheelPans: v.wheelPans === true, // the wheel moves the plan (a trackpad) in place of zooming
    layers: perMode(v.layers), // per mode the layers that are shown, when they are not the usual ones
    locked: perMode(v.locked),
    recent: list(v.recent) ?? [], // what was placed last from the search ("point:hob")
    side: Number.isFinite(v.side) ? v.side : null, // width of the side panel, px
  };
}

export const prefs = load();

/** Change and keep. @param {Partial<typeof prefs>} change */
export function remember(change) {
  Object.assign(prefs, change);
  try { localStorage.setItem(key(KEY), JSON.stringify(prefs)); } catch { /* no room or not allowed: it holds until the page closes */ }
}

// Projects come from outside: a share link or a file that somebody else made. sanitize() brings such a document
// back to what the app itself writes, so that a value can never become markup or crash the analysis:
//   ids and codes  only letters, digits and a few safe signs
//   numbers        finite; an object that lacks a number it cannot do without is dropped
//   images         embedded (data:image) or shipped with the app, never fetched from another site
//   free text      stays as it is (the output escapes it)
// A project written by the app passes unchanged.

/** The document is not a project at all (for the message "this file is not a plan"). */
export class NotAProject extends Error {}

const OBJECTS = {
  walls: { points: ['a', 'b'], numbers: { thickness: 0.12 } },
  openings: { ids: ['wallId'], numbers: { t: null, width: 0.9 } },
  rooms: {},
  fixtures: { numbers: { x: null, y: null } },
  points: { numbers: { x: null, y: null } },
  panels: { numbers: { x: null, y: null } },
};
export const KINDS = Object.keys(OBJECTS);

// settings and object fields that hold a number (null = not set)
const NUMBERS = new Set(['lumens', 'bow', 'seq', 'x', 'y', 'h', 'w', 'd', 't', 'width', 'thickness', 'sill', 'rot', 'angle', 'level', 'ceiling', 'scale', 'opacity',
  'sockets', 'ports', 'load', 'rcdCount', 'modules', 'side', 'prot', 'phases', 'order', 'version', 'north',
  'rpe', 'riso', 'zs', 't1', 't5']);
// a number a house cannot have would stall the analysis (an RCD count of a thousand million, a wall to the moon)
const MOST = { rcdCount: 24, modules: 288, ports: 48, sockets: 24 }, FAR = 1e5;
const TEXTS = new Set(['name', 'label', 'circuit', 'note', 'rev', 'date', 'origin',
  'address', 'property', 'client', 'designer', 'company', 'person', 'registration', 'by', 'instrument', 'key', 'text']);
const IDS = new Set(['id', 'wallId', 'roomId', 'building', 'object', 'floorId', 'arc']);
const TOKEN = /^[\w.,+:#/() ×-]{0,60}$/;
const IMAGE = /^(data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]*|examples\/[\w-]+\.png)$/;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const cleanId = (v) => String(v).replace(/[^\w.:-]/g, '_').slice(0, 80);
const cleanRouteKey = (v) => v.replace(/[^\w.:>-]/g, '_');
const number = (v) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '') ? Number(v) : NaN);

/** One field of an object; undefined = leave the field out. */
function value(key, v, depth) {
  if (v == null) return v;
  if (IDS.has(key)) return typeof v === 'string' || typeof v === 'number' ? cleanId(v) : undefined;
  if (NUMBERS.has(key)) { const n = number(v); return Math.abs(n) <= (MOST[key] ?? FAR) ? n : undefined; }
  if (TEXTS.has(key)) return typeof v === 'string' ? v : typeof v === 'number' ? String(v) : undefined;
  if (key === 'src') return typeof v === 'string' && IMAGE.test(v) ? v : null;
  if (key === 'controls') return Array.isArray(v) ? v.filter((x) => typeof x === 'string').map(cleanId) : undefined;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v === 'string') return TOKEN.test(v) ? v : undefined;
  if (depth > 6) return undefined;
  if (Array.isArray(v)) return v.map((x) => value('', x, depth + 1)).filter((x) => x != null);
  return fields(v, depth + 1);
}

function fields(o, depth = 0) {
  const out = {};
  for (const [k, v] of Object.entries(o)) {
    if (k === '__proto__') continue;
    const c = value(k, v, depth);
    if (c !== undefined) out[k] = c;
  }
  return out;
}

const isPoint = (p) => isObject(p) && Number.isFinite(p.x) && Number.isFinite(p.y);

function cleanObject(o, spec) {
  if (!isObject(o)) return null;
  const c = fields(o);
  for (const [k, fallback] of Object.entries(spec.numbers ?? {})) {
    if (Number.isFinite(c[k])) continue;
    if (fallback == null) return null;
    c[k] = fallback;
  }
  if ((spec.points ?? []).some((k) => !isPoint(c[k])) || (spec.ids ?? []).some((k) => !c[k])) return null;
  return c;
}

function cleanRoom(r) {
  const c = cleanObject(r, OBJECTS.rooms);
  if (!c) return null;
  c.poly = Array.isArray(c.poly) ? c.poly.filter(isPoint) : [];
  return c.poly.length >= 3 ? c : null;
}

const list = (v) => (Array.isArray(v) ? v : []);
const map = (v, key, item) => Object.fromEntries(Object.entries(isObject(v) ? v : {}).filter(([k, x]) => k !== '__proto__' && isObject(x)).map(([k, x]) => [key(k), item(x)]));

function cleanFloor(f) {
  const { walls, openings, rooms, fixtures, points, panels, background, routes, removed, ...rest } = f;
  /** @type {any} */ const c = { ...fields(rest), background: null };
  const given = { walls, openings, rooms, fixtures, points, panels };
  for (const k of KINDS) c[k] = list(given[k]).map(k === 'rooms' ? cleanRoom : (o) => cleanObject(o, OBJECTS[k])).filter(Boolean);
  if (isObject(background)) {
    const bg = fields(background);
    if (bg.scale > 0 && bg.w > 0 && bg.h > 0) c.background = bg;
  }
  if (Array.isArray(removed)) c.removed = removed.map((o) => cleanObject(o, OBJECTS.points)).filter(Boolean);
  if (isObject(routes)) c.routes = map(routes, cleanRouteKey, (x) => fields(x));
  return c;
}

function cleanBuilding(b) {
  const { floors, offset, ...rest } = b;
  /** @type {any} */ const c = { ...fields(rest), offset: isObject(offset) ? fields(offset) : { x: 0, y: 0 } };
  if (!isPoint(c.offset)) c.offset = { x: 0, y: 0 };
  c.floors = list(floors).filter(isObject).map(cleanFloor);
  return c;
}

/** Settings follow the type of their default; unknown ones are kept when they are plain values. */
function cleanSettings(s, defaults) {
  const out = fields(isObject(s) ? s : {});
  for (const [k, v] of Object.entries(out)) {
    const d = defaults[k];
    if (typeof d === 'number') {
      const n = number(v);
      if (Number.isFinite(n) && n >= 0) out[k] = n; else delete out[k];
    } else if (d === null) {
      const n = number(v);
      out[k] = Number.isFinite(n) ? n : null;
    } else if (d !== undefined && (typeof d !== typeof v || Array.isArray(d) !== Array.isArray(v))) delete out[k];
  }
  return out;
}

const MEASURED = new Set(['rpe', 'riso', 'zs', 't1', 't5']), RECORD = new Set(['of', 'building', 'key', 'sig', 'name', 'by', 'date', 'instrument']);

/** Measured values: a positive number (0 only for a resistance), or a mark: ok | bad. Anything else is not a result and goes. */
function cleanMeasurements({ list: records, ...rest }) {
  const out = fields(rest);
  if (!Array.isArray(records)) return out;
  out.list = records.filter(isObject).map((r) => fields(r)).filter((r) => r.of && r.sig);
  for (const r of out.list) for (const [k, v] of Object.entries(r)) if (!RECORD.has(k) && !(MEASURED.has(k) ? v > 0 || (v === 0 && k.startsWith('r')) : v === 'ok' || v === 'bad')) delete r[k];
  return out;
}

export function sanitize(p, defaults = {}) {
  if (!isObject(p) || (p.buildings !== undefined && !Array.isArray(p.buildings))) throw new NotAProject('not a project');
  const { settings, buildings, overrides, revisions, details, measurements, ...rest } = p;
  /** @type {any} */ const out = { ...fields(rest), settings: cleanSettings(settings, defaults), overrides: map(overrides, (k) => k, (x) => fields(x)) };
  if (buildings) out.buildings = buildings.filter(isObject).map(cleanBuilding);
  if (isObject(details)) out.details = fields(details);
  if (isObject(measurements)) out.measurements = cleanMeasurements(measurements);
  if (revisions) out.revisions = list(revisions).filter(isObject).map((r) => fields(r));
  return out;
}

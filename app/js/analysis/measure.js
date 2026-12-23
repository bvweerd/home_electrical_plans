// The rows of the inspection and test protocol with what was measured (project.measurements). A record belongs to
// the group it was measured on, not to a number: it holds a fingerprint of that group (points, cable, breaker, RCD,
// panel). The group with the same fingerprint gets the values, whatever its number or name is now. A group that
// changed shows them as "measure again", never as a result; what fits no group is kept apart (lost).
import { isSwitch } from '../core/types.js';

/** The items of the visual inspection, by a key that stays the same when a text changes. */
export const VISUAL_KEYS = ['contact', 'cables', 'earthing', 'devices', 'zones', 'outdoor', 'handover'];
/** Marks (ok | bad) instead of a number; a number of 0 is possible only for these: a meter shows 0 Ω or 0 MΩ. */
export const MARKS = new Set(['polarity', 'button', 'ok', ...VISUAL_KEYS]), ZERO = new Set(['rpe', 'riso']);
const GROUP = ['rpe', 'riso', 'zs', 'polarity', 'ok'], RCD = ['t1', 't5', 'button', 'ok'];
/** Who, when and with what: for the whole protocol, and on a record when it differs there. */
export const META = ['by', 'date', 'instrument'];

/** A short fingerprint of a text (cyrb53). */
function hash(s) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** The rows of the protocol: supply, visual inspection, groups and RCDs, each with its fields and limits. */
function protocolRows(project, plan, rules) {
  const s = project.settings, P = rules.placement.protection, M = rules.placement.measurements;
  const at = (o) => `${o.x.toFixed(1)},${o.y.toFixed(1)}`; // by place: a new suggestion run gives new ids
  const objects = new Map(), switches = new Map();
  for (const b of project.buildings) for (const f of b.floors) {
    for (const o of [...f.points, ...f.panels]) objects.set(o.id, `${f.id}:${o.type ?? o.kind}:${o.appliance ?? ''}:${at(o)}`);
    for (const o of f.points) if (isSwitch(o.type)) for (const id of o.controls ?? []) switches.set(id, [...(switches.get(id) ?? []), `${o.type}:${at(o)}`]);
  }
  const rows = [];
  const add = (of, board, key, sig, fields, limits, extra = {}) => {
    const building = board?.building.id ?? '';
    rows.push({ id: `${of}|${building}|${key}`, of, building, key, sig: hash(JSON.stringify([of, building, sig])), fields, limits, board, ...extra });
    return rows.at(-1);
  };
  for (const board of plan.boards) {
    const sigs = new Map(), here = [];
    for (const c of board.circuits) {
      const own = c.points.map((id) => [objects.get(id), ...(switches.get(id) ?? []).sort()].join('+')).sort();
      const sub = c.subBoard ? [c.subBoard.building.id, at(c.subBoard.panel), c.subBoard.building.offset, c.feed.ground, c.feed.rcd] : null;
      const rcd = c.rcd === 'RCBO' || /^none/.test(c.rcd ?? 'none') ? c.rcd : 'RCD';
      const sig = [c.kind, c.appliance ?? '', c.cable, c.curve, c.prot, c.poles, rcd, at(board.panel), own, sub];
      // Zs: in a TT system an RCD disconnects; else the breaker, with room for wires that are cold while measuring
      const ma = c.kind === 'feed' ? { rcd300s: 300, rcd30: 30 }[c.feed.rcd] : rcd && rcd !== 'none' ? rules.placement.rcd.max_ma : null;
      const ia = (P.trip_multiple[c.curve] ?? 10) * c.prot, floor = (v) => Math.floor(v * 100) / 100;
      const zs = s.earthing === 'TT' && ma ? { max: Math.floor(P.rcd_touch_voltage / (ma / 1000)), rcd: true } : { max: floor((M.zs_cold_factor * P.u0) / ia), warm: c.protection?.zsMax ?? floor((P.u0 * P.u_min_factor) / ia) };
      const g = add('group', board, c.key, sig, GROUP, { riso: { min: M.insulation_min_mohm }, zs }, { circuit: c });
      sigs.set(c, g.sig);
      const times = c.feed?.rcd === 'rcd300s' ? M.rcd_ms.S : M.rcd_ms.general;
      const limits = { t1: { max: times.t1 }, t5: { max: times.t5 } };
      if (c.rcd === 'RCBO' || (c.kind === 'feed' && c.feed.rcd !== 'none')) here.push([c.key, [g.sig, c.rcdType], limits, { circuit: c }]);
    }
    for (const r of board.rcds) add('rcd', board, r.id, [r.rating, r.ma, r.type, r.circuits.map((c) => sigs.get(c)).sort()], RCD, { t1: { max: M.rcd_ms.general.t1 }, t5: { max: M.rcd_ms.general.t5 } }, { rcd: r });
    for (const [key, sig, limits, extra] of here) add('rcd', board, key, sig, RCD, limits, extra);
  }
  const all = rows.map((r) => r.sig).sort();
  const used = Number(s.zsSupply) > 0 ? Number(s.zsSupply) : P.zs_supply_ohm;
  add('supply', null, '', [s.phases, s.mainFuse, s.earthing], ['zs'], s.earthing === 'TT' ? {} : { zs: { max: used } });
  add('visual', null, '', [s.phases, s.mainFuse, s.earthing, all], VISUAL_KEYS, {});
  return rows;
}

/** Give every record its row: first by fingerprint, then by key (that group changed). */
function assign(rows, list) {
  const place = (of, building, x) => `${of}|${building ?? ''}|${x}`;
  const bySig = new Map(), byKey = new Map(rows.map((r) => [r.id, r]));
  for (const r of rows) { const k = place(r.of, r.building, r.sig); bySig.set(k, [...(bySig.get(k) ?? []), r]); r.old = []; r.record = null; }
  const changed = [], lost = [];
  for (const m of list) {
    const same = bySig.get(place(m.of, m.building, m.sig)) ?? [];
    const row = same.find((r) => r.key === m.key) ?? (same.length === 1 ? same[0] : null);
    if (row && !row.record) row.record = m; else changed.push(m);
  }
  for (const m of changed) { const row = byKey.get(place(m.of, m.building, m.key)); if (row) row.old.unshift(m); else lost.push(m); }
  return lost;
}

/**
 * One value: state none (not measured) | again (the group changed since; was = the old value) | within | warm (above
 * the limit for cold wires, below the one for warm wires) | out | noted (no limit in the app).
 */
function judge(row, k) {
  const v = row.record?.[k] ?? null, limit = row.limits[k] ?? null;
  if (v == null) { const o = row.old.find((m) => m[k] != null); return o ? { v, limit, state: 'again', was: o[k] } : { v, limit, state: 'none' }; }
  if (typeof v !== 'number') return { v, limit, state: v === 'ok' ? 'noted' : 'out' };
  if (!limit) return { v, limit, state: 'noted' };
  if (limit.min != null) return { v, limit, state: v >= limit.min ? 'within' : 'out' };
  return { v, limit, state: v <= limit.max ? 'within' : limit.warm != null && v <= limit.warm ? 'warm' : 'out' };
}

/** { rows (each with values[field] = { v, state, limit, was }), lost, count, limits, messages for the checks }. */
export function measurements(project, plan, rules) {
  const M = rules.placement.measurements, rows = protocolRows(project, plan, rules);
  const lost = assign(rows, project.measurements?.list ?? []).filter((m) => valuesOf(m).length);
  const count = { all: 0, filled: 0, out: 0, warm: 0, again: 0 }, messages = [];
  const msg = (level, code, text, params, ids, source) => messages.push({ level, code, text, params, ids, source });
  let bad = 0;
  for (const row of rows) {
    row.values = Object.fromEntries(row.fields.map((k) => [k, judge(row, k)]));
    const c = row.circuit, n = c?.numberLabel ?? row.key, ids = row.of === 'group' && c.points.length ? c.points : row.board ? [row.board.panel.id] : [];
    for (const [k, { v, state, limit }] of Object.entries(row.values)) {
      count.all++;
      if (v != null) count.filled++;
      if (state in count) count[state]++;
      if (state === 'warm') msg('warn', 'measured_warm', 'Group {n}: the measured loop impedance of {v} Ω is above {max} Ω, the limit for cold wires. In use the wires are warmer and the value is higher: the electrician judges this one.', { n, v, max: limit.max }, ids, M.source.zs);
      if (state !== 'out') continue;
      if (typeof v !== 'number') bad++;
      else if (k === 'riso') msg('error', 'measured_riso', 'Group {n}: the measured insulation resistance of {v} MΩ is below {min} MΩ.', { n, v, min: limit.min }, ids, M.source.insulation);
      else if (row.of === 'rcd') msg('error', 'measured_rcd', 'RCD {n}: the measured trip time of {v} ms is above {max} ms.', { n, v, max: limit.max }, ids, M.source.rcd);
      else if (row.of === 'supply') msg('warn', 'measured_supply', 'The loop impedance measured at the meter ({v} Ω) is above the {max} Ω in the calculation. Enter it in the settings, so the groups are calculated with it.', { v, max: limit.max }, [], M.source.zs);
      // as with the calculated value: with an RCD an earth fault still disconnects
      else if (limit.rcd) msg('error', 'measured_zs_tt', 'Group {n}: the measured loop impedance of {v} Ω is above {max} Ω, the maximum for its RCD (TT system).', { n, v, max: limit.max }, ids, 'SS 436 40 00 § 411.5.3');
      else if (c.rcd && !/^none/.test(c.rcd)) msg('warn', 'measured_zs', 'Group {n}: the measured loop impedance of {v} Ω is above the maximum of {max} Ω: the breaker may not trip quickly at a short circuit.', { n, v, max: limit.warm }, ids, M.source.zs);
      else msg('error', 'measured_zs', 'Group {n}: the measured loop impedance of {v} Ω is above the maximum of {max} Ω, and there is no RCD.', { n, v, max: limit.warm }, ids, M.source.zs);
    }
  }
  if (bad) msg('error', 'measured_bad', 'Test protocol: {k} items are marked as not in order.', { k: bad }, [], '');
  if (count.again || lost.length) msg('warn', 'measured_again', 'Test protocol: {k} measured values belong to a group that changed or no longer exists. Measure again.', { k: count.again + lost.reduce((n, m) => n + valuesOf(m).length, 0) }, [], '');
  return { rows, lost, count, limits: M, messages };
}

/** The measured values of a record: [field, value]. */
export const valuesOf = (m) => [...new Set([...GROUP, ...RCD, ...VISUAL_KEYS])].filter((k) => m[k] != null).map((k) => [k, m[k]]);

/** Enter a value or who/when/with what (null = empty) in a row. A new value takes the place of one from before a change. */
export function setMeasured(project, row, field, v, name = '') {
  const m = (project.measurements ??= {}), list = (m.list ??= []);
  let rec = list.includes(row.record) ? row.record : null;
  if (!rec) { if (v == null) return; rec = { of: row.of, building: row.building, sig: row.sig }; list.push(rec); }
  Object.assign(rec, { key: row.key, name });
  if (v == null) delete rec[field]; else rec[field] = v;
  if (v != null && !META.includes(field)) for (const o of row.old) delete o[field];
  m.list = list.filter((x) => valuesOf(x).length || (x === rec && META.some((k) => rec[k])));
  tidy(project);
}

/** The heading of the protocol: who measured, when and with what. */
export function setMeta(project, field, v) {
  const m = (project.measurements ??= {});
  if (v) m[field] = v; else delete m[field];
  tidy(project);
}

/** Take records out for good (those of a group that is gone, or the old values of one that changed). */
export function dropMeasured(project, records) {
  if (project.measurements) project.measurements.list = (project.measurements.list ?? []).filter((m) => !records.includes(m));
  tidy(project);
}

function tidy(project) {
  if (!project.measurements.list?.length) delete project.measurements.list;
  if (!Object.keys(project.measurements).length) delete project.measurements;
}

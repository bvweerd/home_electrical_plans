// Installation drawing (installationsritning): walls, openings, rooms, fixtures, points with circuit numbers,
// conduit runs and panels as SVG markup. The editor shows the same markup (objects carry data-id), the print
// view puts it on an A3 sheet with legend and title block. Coordinates are metres, y down.
import { centroid, area, bbox } from '../core/geom.js';
import { POINT_TYPES, FIXTURE_TYPES, ROOM_TYPES, APPLIANCES } from '../core/types.js';
import { pointSymbol, LEGEND, SYMBOLS, dataText } from './symbols.js';
import { placeTexts } from './labels.js';
import { homeArrow, obstacles, arc, HOME_FONT } from './homeruns.js';
import { bundlesOf, bundleMark, BUNDLE_FONT } from './bundles.js';
import { dimensionsSvg, outerBox } from './dimensions.js';
import { sheetSVG, AREA, LEGEND_BOX, PLAN_SCALES } from './sheet.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const f3 = (v) => (Math.round(v * 1000) / 1000).toString();
const ident = (s) => s;

// colours for circuit runs (repeating); readable in print and colour-blind safe enough with dash patterns
const RUN_COLOURS = ['#0072b2', '#d55e00', '#009e73', '#cc79a7', '#e69f00', '#56b4e9', '#7f3c8d', '#3a7d44', '#b8860b', '#a23b72'];
export const runColour = (n) => RUN_COLOURS[(n - 1 + RUN_COLOURS.length) % RUN_COLOURS.length];

// The usual height per symbol (stands in the legend); an appliance outlet or fixed connection has no usual height
const USUAL = new Map();
for (const v of Object.values(POINT_TYPES)) if (v.mount === 'wall' && !USUAL.has(v.sym) && !['outlet_appliance', 'fixed'].includes(v.sym)) USUAL.set(v.sym, v.h);
const mmText = (h) => `h ${Math.round(h * 1000)}`;

/** The height of a wall point in mm where it differs from the legend, else ''. */
export function heightNote(p) {
  const pt = POINT_TYPES[p.type], usual = USUAL.get(pt?.sym);
  return pt?.mount === 'wall' && Number.isFinite(p.h) && !(usual != null && Math.abs(p.h - usual) < 0.005) ? mmText(p.h) : '';
}

const onWall = (p) => p.h != null;
const symbolOf = (p) => (p.kind ? { media: 'panel_media', sub: 'panel_sub' }[p.kind] ?? 'panel_main' : POINT_TYPES[p.type]?.sym);

/** Names and areas of the rooms: in the middle, or on the places found for paper. */
function roomNames(floor, t, paper = null) {
  return floor.rooms.map((r) => {
    const at = paper?.rooms.get(r.id), c = at ?? centroid(r.poly), k = at?.k ?? 1;
    return `<text class="roomlabel" x="${f3(c.x)}" y="${f3(c.y - (at ? 0.03 * k : 0.15))}" font-size="${f3(0.24 * k)}" text-anchor="middle">${esc(roomName(r, t))}</text>\n`
      + `<text class="roomarea" x="${f3(c.x)}" y="${f3(c.y + (at ? 0.24 * k : 0.2))}" font-size="${f3(0.17 * k)}" text-anchor="middle">${roomArea(r)}</text>`;
  }).join('\n');
}

/** Points above each other on a wall (an outlet at 250 and one at 1200) stand behind each other on paper: id → the shift. */
function stacked(floor) {
  const out = new Map(), wall = floor.points.filter(onWall).sort((a, b) => a.h - b.h);
  for (const [i, p] of wall.entries()) {
    const under = wall.slice(0, i).filter((q) => Math.hypot(q.x - p.x, q.y - p.y) < 0.06 && Math.abs((q.angle ?? 0) - (p.angle ?? 0)) < 1).length, a = ((p.angle ?? 0) * Math.PI) / 180;
    if (under) out.set(p.id, { x: p.x + Math.cos(a) * 0.32 * under, y: p.y + Math.sin(a) * 0.32 * under });
  }
  return out;
}

/** What stands at the points and panels of a floor: { label, note, p with what its symbol needs, circuit } per id. */
function pointTexts(floor, L, an, t, paper = false) {
  // group numbers of sub-panels get the panel's short name: "U1:3"
  const prefix = new Map(), out = new Map();
  if (an) for (const bd of an.plan.boards) if (bd.panel.kind !== 'main') for (const c of bd.circuits) prefix.set(c, `${boardShort(an.plan, bd)}:`);
  const shift = paper ? stacked(floor) : new Map();
  for (const p of floor.panels) out.set(p.id, { p: { ...p, h: p.h ?? 1.5 }, label: p.kind === 'media' || !p.name ? '' : panelName(p, t), note: '' });
  for (const p of floor.points) {
    const c = an?.plan.byPoint.get(p.id);
    // on paper the code of an appliance or data outlet stands with its group number, so it finds a free place too
    const code = paper && p.type === 'data' ? dataText(p) : SHORT[p.appliance] ?? '', number = c && L.has('labels') ? `${prefix.get(c) ?? ''}${c.numberLabel}` : '';
    out.set(p.id, {
      p: { ...p, ...shift.get(p.id), bare: paper, applianceShort: paper ? '' : code, phaseMark: c ? (c.poles === 3 ? '3~' : '1~') : undefined }, c,
      label: paper ? [number, code].filter(Boolean).join(' ') : number, note: L.has('heights') ? heightNote(p) : '',
    });
  }
  return out;
}

/** The same places for the screen, to keep while something is dragged: what is moving goes without its texts. */
export const textsOf = (floor, { layers, analysis, t = ident }) => paperTexts(floor, layers, analysis, t);

/** The texts of a floor on paper, each on a place of its own (labels.js). */
function paperTexts(floor, L, an, t) {
  const at = pointTexts(floor, L, an, t, true);
  return placeTexts(floor, {
    points: L.has('points') ? [...floor.panels, ...floor.points].filter(symbolOf).map((o) => ({ id: o.id, key: symbolOf(o), ...at.get(o.id) })) : [],
    rooms: L.has('labels') ? floor.rooms.map((r) => ({ id: r.id, poly: r.poly, name: roomName(r, t), area: roomArea(r) })) : [],
    fixtures: L.has('fixtures') ? floor.fixtures.map((x) => ({ ...x, ...fixtureSize(x) })).filter((x) => x.w * x.d > 0.6).map((x) => ({ ...x, label: t(x.label) })) : [],
  });
}
const roomName = (r, t) => r.name ?? t(ROOM_TYPES[r.type] ?? r.type ?? '');
const roomArea = (r) => `${area(r.poly).toFixed(1)} m²`;
const fixtureSize = (x) => { const ft = FIXTURE_TYPES[x.type] ?? { w: 0.6, d: 0.6, label: x.type }; return { w: x.w ?? ft.w, d: x.d ?? ft.d, label: ft.label }; };

/** A group number with its height on paper, and a thin line to its symbol when it stands further away. */
function paperLabel(at, label, note, colour) {
  const text = (y, font, cls, s) => `<text class="${cls}" x="${f3(at.x)}" y="${f3(y)}" font-size="${font}" text-anchor="middle" dominant-baseline="central">${esc(s)}</text>`;
  const end = { x: Math.min(Math.max(at.home.x, at.box.x0), at.box.x1), y: Math.min(Math.max(at.home.y, at.box.y0), at.box.y1) };
  return `<g class="sym paper"${colour ? ` style="color:${colour}"` : ''}>${at.leader ? `<line class="leader" x1="${f3(at.home.x)}" y1="${f3(at.home.y)}" x2="${f3(end.x)}" y2="${f3(end.y)}"/>` : ''}`
    + `${label ? text(at.y, 0.15, 'lab', label) : ''}${note ? text(label ? at.y + 0.15 : at.y, 0.12, 'lab note', note) : ''}</g>`;
}

/** Bounds of a floor in metres (walls, rooms and points), with a margin. */
export function floorBounds(floor, margin = 1, { background = true } = {}) {
  const pts = [
    ...floor.walls.flatMap((w) => [w.a, w.b]),
    ...floor.rooms.flatMap((r) => r.poly),
    ...floor.points.map((p) => ({ x: p.x, y: p.y })),
    ...floor.panels.map((p) => ({ x: p.x, y: p.y })),
  ];
  if (background && floor.background) pts.push({ x: 0, y: 0 }, { x: floor.background.w / floor.background.scale, y: floor.background.h / floor.background.scale });
  if (!pts.length) return { x: -margin, y: -margin, w: 10 + 2 * margin, h: 8 + 2 * margin };
  const b = bbox(pts);
  return { x: b.x0 - margin, y: b.y0 - margin, w: b.w + 2 * margin, h: b.h + 2 * margin };
}

function wallDir(w) {
  const dx = w.b.x - w.a.x, dy = w.b.y - w.a.y, L = Math.hypot(dx, dy) || 1;
  return { dx: dx / L, dy: dy / L, L };
}

function openingSvg(floor, o, sel) {
  const w = floor.walls.find((x) => x.id === o.wallId);
  if (!w) return '';
  const { dx, dy } = wallDir(w);
  const nx = -dy, ny = dx;
  const c = { x: w.a.x + dx * o.t, y: w.a.y + dy * o.t };
  const h = o.width / 2;
  const a = { x: c.x - dx * h, y: c.y - dy * h }, b = { x: c.x + dx * h, y: c.y + dy * h };
  const T = w.thickness;
  let s = `<line class="gap" x1="${f3(a.x)}" y1="${f3(a.y)}" x2="${f3(b.x)}" y2="${f3(b.y)}" stroke-width="${f3(T + 0.01)}"/>`;
  if (o.kind === 'window') {
    for (const k of [-0.25, 0, 0.25]) {
      const ox = nx * T * k, oy = ny * T * k;
      s += `<line class="win" x1="${f3(a.x + ox)}" y1="${f3(a.y + oy)}" x2="${f3(b.x + ox)}" y2="${f3(b.y + oy)}"/>`;
    }
  } else if (o.width >= 1.6) {
    // wide door (garage/sectional door): no swing, dashed line inside
    const off = { x: nx * (T / 2 + 0.1), y: ny * (T / 2 + 0.1) };
    s += `<line class="leaf" stroke-dasharray="0.15 0.08" x1="${f3(a.x + off.x)}" y1="${f3(a.y + off.y)}" x2="${f3(b.x + off.x)}" y2="${f3(b.y + off.y)}"/>`;
    s += `<line class="leaf" stroke-dasharray="0.15 0.08" x1="${f3(a.x - off.x)}" y1="${f3(a.y - off.y)}" x2="${f3(b.x - off.x)}" y2="${f3(b.y - off.y)}"/>`;
  } else {
    // door leaf and swing (swing: { hinge: 'a'|'b', side: 1|-1 }, default hinge a, side +1)
    const hinge = o.swing?.hinge === 'b' ? b : a, other = hinge === a ? b : a;
    const side = o.swing?.side ?? 1;
    const off = { x: nx * side * (T / 2), y: ny * side * (T / 2) };
    const H = { x: hinge.x + off.x, y: hinge.y + off.y };
    const leaf = { x: H.x + nx * side * o.width, y: H.y + ny * side * o.width };
    const O = { x: other.x + off.x, y: other.y + off.y };
    // the arc is centred on the hinge: convex, the path of the door edge
    const sweep = (hinge === a ? 0 : 1) ^ (side === 1 ? 0 : 1);
    s += `<line class="leaf" x1="${f3(H.x)}" y1="${f3(H.y)}" x2="${f3(leaf.x)}" y2="${f3(leaf.y)}"/>`;
    s += `<path class="swing" d="M ${f3(leaf.x)} ${f3(leaf.y)} A ${f3(o.width)} ${f3(o.width)} 0 0 ${sweep} ${f3(O.x)} ${f3(O.y)}"/>`;
  }
  return `<g class="opening ${o.kind}${sel ? ' selected' : ''}" data-id="${o.id}">${s}</g>`;
}

function fixtureSvg(x, t, sel, at) {
  const ft = FIXTURE_TYPES[x.type] ?? { w: 0.6, d: 0.6, label: x.type };
  const w = x.w ?? ft.w, d = x.d ?? ft.d;
  const rot = (x.rot ?? 90) - 90;
  let inner = `<rect x="${f3(-w / 2)}" y="${f3(-d / 2)}" width="${f3(w)}" height="${f3(d)}"/>`;
  if (x.type === 'hob') inner += [[-0.14, -0.14], [0.14, -0.14], [-0.14, 0.14], [0.14, 0.14]].map(([a, b]) => `<circle cx="${a}" cy="${b}" r="0.09"/>`).join('');
  if (x.type === 'sink') inner += `<rect x="${f3(-w / 2 + 0.08)}" y="${f3(-d / 2 + 0.08)}" width="${f3(w * 0.55)}" height="${f3(d - 0.16)}" rx="0.05"/>`;
  if (x.type === 'shower') inner += `<line x1="${f3(-w / 2)}" y1="${f3(-d / 2)}" x2="${f3(w / 2)}" y2="${f3(d / 2)}"/><line x1="${f3(w / 2)}" y1="${f3(-d / 2)}" x2="${f3(-w / 2)}" y2="${f3(d / 2)}"/>`;
  if (x.type === 'stairs') for (let k = 1; k < 10; k++) inner += `<line x1="${f3(-w / 2)}" y1="${f3(-d / 2 + (d * k) / 10)}" x2="${f3(w / 2)}" y2="${f3(-d / 2 + (d * k) / 10)}"/>`;
  const big = w * d > 0.6;
  const label = big && at === undefined ? `<text x="0" y="0" font-size="0.16" text-anchor="middle" dominant-baseline="central" transform="rotate(${-rot})">${esc(t(ft.label))}</text>` : '';
  return `<g class="fixture${sel ? ' selected' : ''}" data-id="${x.id}" transform="translate(${f3(x.x)} ${f3(x.y)}) rotate(${rot})">${inner}${label}</g>`
    + (at ? `<g class="fixture"><text x="${f3(at.x)}" y="${f3(at.y)}" font-size="${at.font}" text-anchor="middle" dominant-baseline="central">${esc(t(ft.label))}</text></g>` : '');
}

const SHORT = { heat_pump_air_air: 'LLVP', heat_pump_air_water: 'LVVP', washing_machine: 'TM', tumble_dryer: 'TT', dishwasher: 'DM', fridge: 'K', freezer: 'F', fridge_freezer: 'KF', oven: 'U', microwave: 'MV', hood: 'FL', water_heater: 'VVB', heat_pump: 'VP', fan: 'FL', floor_heating: 'GV', sauna: 'B', media: 'IT', pv_inverter: 'SOL', battery: 'BAT' };

/**
 * One floor as an SVG <g>. ctx: { analysis, layers: Set of 'background','rooms','fixtures','points','runs','data',
 * 'labels', selected: Set of ids, t: translate function, print: every text on a free place of its own (labels.js),
 * texts: those places when they are known already (textsOf) }.
 */
export function renderFloor(project, building, floor, ctx = {}) {
  const t = ctx.t ?? ident;
  const L = ctx.layers ?? new Set(['rooms', 'fixtures', 'points', 'runs', 'labels', 'background']);
  const sel = ctx.selected ?? new Set();
  const an = ctx.analysis;
  const ox = building.offset?.x ?? 0, oy = building.offset?.y ?? 0;
  const paper = ctx.print ? ctx.texts ?? paperTexts(floor, L, an, t) : null;
  const out = [];
  if (L.has('background') && floor.background?.src) {
    const bg = floor.background;
    out.push(`<image class="bg" href="${esc(bg.src)}" x="${f3(bg.x ?? 0)}" y="${f3(bg.y ?? 0)}" width="${f3(bg.w / bg.scale)}" height="${f3(bg.h / bg.scale)}" opacity="${bg.opacity ?? 0.35}" preserveAspectRatio="none"/>`);
  }
  if (L.has('rooms')) {
    for (const r of floor.rooms) {
      out.push(`<polygon class="room${sel.has(r.id) ? ' selected' : ''}" data-id="${r.id}" points="${r.poly.map((p) => `${f3(p.x)},${f3(p.y)}`).join(' ')}"/>`);
    }
  }
  out.push('<g class="walls">');
  for (const w of floor.walls) {
    out.push(`<line class="wall${w.exterior ? ' ext' : ''}${sel.has(w.id) ? ' selected' : ''}" data-id="${w.id}" x1="${f3(w.a.x)}" y1="${f3(w.a.y)}" x2="${f3(w.b.x)}" y2="${f3(w.b.y)}" stroke-width="${f3(w.thickness)}"/>`);
  }
  out.push('</g>');
  for (const o of floor.openings) out.push(openingSvg(floor, o, sel.has(o.id)));
  if (L.has('fixtures')) for (const x of floor.fixtures) out.push(fixtureSvg(x, t, sel.has(x.id), paper ? paper.fixtures.get(x.id) ?? null : undefined));
  if (L.has('labels') && !paper) out.push(roomNames(floor, t));
  // runs: the conduit routes (route drawing). In the wall: solid, along the wall; via the ceiling: a dashed arc
  // between the boxes with a dot and an arrow where the conduit goes up into the ceiling; junction boxes as dots.
  if (an && L.has('runs')) out.push(runsSvg(an, floor, ox, oy, { ...ctx, layers: L, texts: paper }));
  // control lines: which switch switches which light (as on Swedish installation drawings)
  if (L.has('points') && (L.has('links') || sel.size)) out.push(linksSvg(floor, L.has('links') ? null : sel, sel));
  const texts = pointTexts(floor, L, an, t, !!paper);
  if (L.has('points')) {
    for (const p of floor.panels) {
      out.push(pointSymbol(texts.get(p.id).p, symbolOf(p), { cls: `panel${sel.has(p.id) ? ' selected' : ''}${p.status ? ` st-${p.status}` : ''}`, attrs: `data-id="${p.id}"${STATUS_COLOUR[p.status] ? ` style="color:${STATUS_COLOUR[p.status]}"` : ''}`, label: paper ? '' : esc(texts.get(p.id).label) }));
      if (p.status === 'remove') out.push(removeMark(p));
    }
    for (const p of floor.points) {
      const pt = POINT_TYPES[p.type];
      if (!pt) continue;
      const { p: q, c, label, note } = texts.get(p.id);
      out.push(pointSymbol(q, pt.sym, {
        label: paper ? '' : esc(label), note: paper ? '' : note,
        cls: `${p.pinned ? 'pinned ' : ''}${p.origin?.startsWith('rule:') ? 'suggested ' : ''}${sel.has(p.id) ? 'selected' : ''} t-${p.type}${p.status ? ` st-${p.status}` : ''}`,
        attrs: `data-id="${p.id}"${ctx.progress ? ` style="color:${PROGRESS[p.progress ?? 'none'].colour}"` : STATUS_COLOUR[p.status] ? ` style="color:${STATUS_COLOUR[p.status]}"` : c ? ` style="color:${runColour(c.number)}"` : ''}`,
      }));
      if (p.status === 'remove') out.push(removeMark(p));
    }
  }
  // on paper the texts come last, over the lines
  if (paper && L.has('labels')) out.push(`<g class="paper">${roomNames(floor, t, paper)}</g>`);
  if (paper) for (const [id, { p, c, label, note }] of texts) { const at = paper.points.get(id); if (at) out.push(paperLabel(at, label, note, STATUS_COLOUR[p.status] ?? (c ? runColour(c.number) : ''))); }
  return out.join('\n');
}

/**
 * Control lines between switches and the lights (or window outlets) they control: a thin dashed arc.
 * only: a set of ids; when given, only lines touching one of them are drawn. sel: highlighted ids.
 */
export function linksSvg(floor, only = null, sel = new Set()) {
  const byId = new Map(floor.points.map((p) => [p.id, p]));
  const out = ['<g class="links">'];
  for (const s of floor.points) {
    if (!s.controls?.length) continue;
    for (const id of s.controls) {
      const l = byId.get(id);
      if (!l) continue;
      if (only && !only.has(s.id) && !only.has(l.id)) continue;
      const mx = (s.x + l.x) / 2, my = (s.y + l.y) / 2, dx = l.x - s.x, dy = l.y - s.y;
      const cx = mx - dy * 0.2, cy = my + dx * 0.2; // bend to one side so it does not hide walls
      const on = sel.has(s.id) || sel.has(l.id);
      out.push(`<path class="ctl${on ? ' on' : ''}" data-link="${s.id} ${l.id}" d="M ${f3(s.x)} ${f3(s.y)} Q ${f3(cx)} ${f3(cy)} ${f3(l.x)} ${f3(l.y)}"/>`);
    }
  }
  out.push('</g>');
  return out.join('');
}

/** The part on this floor of a run the user drew between floors, and the riser (⇅) where it goes through. */
function crossSvg(sg, floor, P, ds, cls) {
  let s = '';
  for (const part of sg.parts.filter((q) => q.floorId === floor.id)) s += `<path class="${cls}"${ds} d="M ${part.path.map(P).join(' L ')}"/>`;
  const [x, y] = P(sg.riser).split(' ');
  return s + `<g class="riser"><circle cx="${x}" cy="${y}" r="0.11"/><text x="${x}" y="${y}" font-size="0.14" text-anchor="middle" dominant-baseline="central">⇅</text></g>`;
}

// marks of the wiring, based on IEC 60617: wiring going upwards (a dot with an arrow to the top of the sheet), junction box
const upMark = (x, y) => `<path class="up" d="M ${f3(x - 0.035)} ${f3(y)} a 0.035 0.035 0 1 0 0.07 0 a 0.035 0.035 0 1 0 -0.07 0 Z M ${f3(x - 0.008)} ${f3(y - 0.008)} L ${f3(x + 0.09)} ${f3(y - 0.106)} L ${f3(x + 0.106)} ${f3(y - 0.09)} L ${f3(x + 0.008)} ${f3(y + 0.008)} Z M ${f3(x + 0.15)} ${f3(y - 0.15)} L ${f3(x + 0.062)} ${f3(y - 0.112)} L ${f3(x + 0.112)} ${f3(y - 0.062)} Z"/>`;
const jboxMark = (x, y) => `<circle class="jbox" cx="${f3(x)}" cy="${f3(y)}" r="0.09"/><circle class="jdot" cx="${f3(x)}" cy="${f3(y)}" r="0.035"/>`;

/** A home run as an arrow (homeruns.js): the start of the line, its head and the number of the group; ⇅: the unit is on another floor. */
function homeSvg({ path, tip, dir: d, at }, label, cls, ds) {
  const back = { x: tip.x - d.x * 0.13, y: tip.y - d.y * 0.13 }, side = (s) => `${f3(back.x - d.y * 0.055 * s)} ${f3(back.y + d.x * 0.055 * s)}`;
  return `<g class="home"${ds}><path class="run ${cls}" d="M ${path.map((q) => `${f3(q.x)} ${f3(q.y)}`).join(' L ')}"/><path class="head" d="M ${f3(tip.x)} ${f3(tip.y)} L ${side(1)} L ${side(-1)} Z"/>`
    + `<text x="${f3(at.x)}" y="${f3(at.y)}" font-size="${HOME_FONT}" text-anchor="middle" dominant-baseline="central">${esc(label)}</text></g>`;
}

/** The conduits that lie together on this floor: not the ways to a consumer unit (arrows) and not what somebody drew. */
function floorBundles(an, floor) {
  const items = [], panels = new Set(an.plan.boards.map((b) => b.panel.id));
  for (const board of an.plan.boards) for (const c of board.circuits) {
    const r = an.runs.circuits.get(c.key);
    if (!r) continue;
    const add = (sg, wall) => { if (sg.floorId === floor.id && !sg.edited && !sg.parts && sg.kind !== 'floor' && !panels.has(sg.from) && !sg.floorId2) items.push({ sg, key: c.key, wall }); };
    for (const sg of r.segments) add(sg, sg.kind === 'wall');
    for (const sg of r.switchSegs ?? []) add(sg, false);
  }
  return bundlesOf(items);
}

/**
 * The run layer of one floor (see renderFloor). Of all groups together the way to the consumer unit is an arrow; ctx.focus: a
 * circuit key to show alone, in full and with lengths.
 */
export function runsSvg(an, floor, ox, oy, ctx = {}) {
  const out = [`<g class="runs${ctx.focus ? ' focus' : ''}">`];
  const P = (p) => `${f3(p.x - ox)} ${f3(p.y - oy)}`;
  const roomOf = new Map(floor.rooms.map((r) => [r.id, r]));
  const pointRoom = new Map(floor.points.map((p) => [p.id, p.roomId]));
  const taken = obstacles(floor, [...floor.panels, ...floor.points].filter(symbolOf).map((p) => ({ p, key: symbolOf(p) })), ctx.texts);
  const bundles = ctx.focus ? new Map() : floorBundles(an, floor), marks = [];
  for (const board of an.plan.boards) for (const c of board.circuits) {
    const r = an.runs.circuits.get(c.key);
    if (!r) continue;
    const on = !ctx.focus || ctx.focus === c.key;
    if (ctx.focus && !on && ctx.print) continue;
    // a run between floors that the user drew: its part on this floor, with the riser
    const crossHere = (x) => x.parts?.some((q) => q.floorId === floor.id);
    const segs = r.segments.filter((x) => (x.parts ? crossHere(x) : x.floorId === floor.id));
    const sws = (r.switchSegs ?? []).filter((x) => (x.parts ? crossHere(x) : x.floorId === floor.id || x.floorId2 === floor.id));
    if (!segs.length && !sws.length) continue;
    const col = runColour(c.number);
    const k = (c.number % 5) - 2; // spread parallel arcs of different groups
    let g = '';
    const ups = new Map();
    // one of several conduits on this way: the first draws the line, with the number at the end
    const bundled = (sg, pts) => {
      const x = bundles.get(sg);
      if (!x) return false;
      if (x.list[0].sg === sg) marks.push({ ...x, pts, wall: x.list[0].wall, col: x.keys.length > 1 ? '#3c4043' : col });
      return true;
    };
    // the way to the consumer unit as an arrow, unless this group is shown alone, somebody drew the way or it is short
    const home = (sg, ways, cls, ds) => {
      if (sg.from !== board.panel.id || ctx.focus === c.key) return false;
      const label = `${board.panel.kind === 'main' ? '' : `${boardShort(an.plan, board)}:`}${c.numberLabel}${sg.kind === 'floor' ? ' ⇅' : ''}`;
      const arrow = homeArrow(ways.map((w) => w.toReversed()), label, taken);
      if (arrow) g += homeSvg(arrow, label, cls, ds);
      return !!arrow;
    };
    for (const sg of segs) {
      const ds = ` data-seg="${esc(sg.from)}>${esc(sg.to)}"`;
      if (sg.parts) { g += crossSvg(sg, floor, P, ds, 'run ceil storey edited'); continue; }
      if (sg.edited) {
        // drawn by the user: their corner points, as a polyline
        g += `<path class="run ${sg.kind === 'wall' ? 'inwall' : 'ceil'} edited"${ds} d="M ${sg.path.map(P).join(' L ')}"/>`;
        const a = { x: sg.a.x - ox, y: sg.a.y - oy }, b = { x: sg.b.x - ox, y: sg.b.y - oy };
        if (sg.fromUp) ups.set(`${f3(a.x)},${f3(a.y)}`, a);
        if (sg.toUp) ups.set(`${f3(b.x)},${f3(b.y)}`, b);
        if (ctx.focus === c.key) { const mid = sg.path[Math.floor(sg.path.length / 2)]; g += `<text class="runlen" x="${f3(mid.x - ox)}" y="${f3(mid.y - oy - 0.18)}" font-size="0.15" text-anchor="middle">${sg.length.toFixed(1)} m</text>`; }
      } else if (sg.kind === 'wall') {
        // a little into the room, so the line runs beside the wall
        const room = roomOf.get(pointRoom.get(sg.to));
        const cc = room ? centroid(room.poly) : null;
        const pts = sg.path.map((p) => {
          const q = { x: p.x - ox, y: p.y - oy };
          if (!cc) return q;
          const dx = cc.x - q.x, dy = cc.y - q.y, d = Math.hypot(dx, dy) || 1;
          return { x: q.x + (dx / d) * 0.1, y: q.y + (dy / d) * 0.1 };
        });
        if (!home(sg, [pts], 'inwall', ds) && !bundled(sg, pts)) g += `<path class="run inwall"${ds} d="M ${pts.map((p) => `${f3(p.x)} ${f3(p.y)}`).join(' L ')}"/>`;
      } else {
        const a = { x: sg.a.x - ox, y: sg.a.y - oy }, b = { x: sg.b.x - ox, y: sg.b.y - oy };
        const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1;
        const bend = Math.min(0.8, 0.12 * L) + 0.06 * k;
        const m = { x: (a.x + b.x) / 2 - (dy / L) * bend, y: (a.y + b.y) / 2 + (dx / L) * bend };
        const arrow = home(sg, [arc(a, b, bend), arc(a, b, 0), arc(a, b, -bend), arc(a, b, 2.5 * bend), arc(a, b, -2.5 * bend)], 'ceil', ds);
        if (!arrow && !bundled(sg, arc(a, b, bend))) g += `<path class="run ceil${sg.kind === 'floor' ? ' storey' : ''}"${ds} d="M ${f3(a.x)} ${f3(a.y)} Q ${f3(m.x)} ${f3(m.y)} ${f3(b.x)} ${f3(b.y)}"/>`;
        if (sg.fromUp && !arrow) ups.set(`${f3(a.x)},${f3(a.y)}`, a);
        if (sg.toUp) ups.set(`${f3(b.x)},${f3(b.y)}`, b);
        if (ctx.focus === c.key && L > 0.6) g += `<text class="runlen" x="${f3(m.x)}" y="${f3(m.y)}" font-size="0.17" text-anchor="middle" dominant-baseline="central">${sg.length.toFixed(1)} m</text>`;
      }
      if (sg.kind === 'wall' && !sg.edited && ctx.focus === c.key) {
        const mid = sg.path[Math.floor(sg.path.length / 2)];
        g += `<text class="runlen" x="${f3(mid.x - ox)}" y="${f3(mid.y - oy - 0.18)}" font-size="0.15" text-anchor="middle">${sg.length.toFixed(1)} m</text>`;
      }
    }
    // switch wiring: light box → switch, light → light on one switch, between the two switches of a two-way
    // pair. Thinner, dash-dot, bent the other way than the circuit run
    for (const sg of sws) {
      const a = { x: sg.a.x - ox, y: sg.a.y - oy }, b = { x: sg.b.x - ox, y: sg.b.y - oy };
      if (sg.parts) { g += crossSvg(sg, floor, P, ` data-seg="s:${esc(sg.from)}>${esc(sg.to)}"`, `run sw ${sg.kind} edited`); continue; }
      if (sg.edited) {
        g += `<path class="run sw ${sg.kind} edited" data-seg="s:${esc(sg.from)}>${esc(sg.to)}" d="M ${sg.path.map(P).join(' L ')}"/>`;
        if (sg.fromUp) ups.set(`${f3(a.x)},${f3(a.y)}`, a);
        if (sg.toUp) ups.set(`${f3(b.x)},${f3(b.y)}`, b);
        continue;
      }
      const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1;
      const bend = -(Math.min(0.5, 0.15 * L) + 0.05);
      const m = { x: (a.x + b.x) / 2 - (dy / L) * bend, y: (a.y + b.y) / 2 + (dx / L) * bend };
      if (!bundled(sg, arc(a, b, bend))) g += `<path class="run sw ${sg.kind}" data-seg="s:${esc(sg.from)}>${esc(sg.to)}" d="M ${f3(a.x)} ${f3(a.y)} Q ${f3(m.x)} ${f3(m.y)} ${f3(b.x)} ${f3(b.y)}"/>`;
      if (sg.fromUp) ups.set(`${f3(a.x)},${f3(a.y)}`, a);
      if (sg.toUp) ups.set(`${f3(b.x)},${f3(b.y)}`, b);
      if (ctx.focus === c.key) g += `<text class="runlen" x="${f3(m.x)}" y="${f3(m.y)}" font-size="0.14" text-anchor="middle" dominant-baseline="central">${sg.length.toFixed(1)} m · ${esc(sg.cable)}</text>`;
    }
    // ↗ with a dot: the conduit goes up from the box into the ceiling (installation layer or attic)
    for (const u of ups.values()) g += upMark(u.x, u.y);
    for (const j of (r.junctions ?? []).filter((x) => x.floorId === floor.id)) g += jboxMark(j.x - ox, j.y - oy);
    out.push(`<g class="run-group${on ? ' on' : ''}" data-circuit="${esc(c.key)}" stroke="${col}" fill="${col}" color="${col}">${g}</g>`);
  }
  for (const m of marks) {
    const s = bundleMark(m.pts, taken), names = m.keys.map((k) => an.plan.boards.flatMap((b) => b.circuits).find((c) => c.key === k)?.numberLabel ?? '');
    out.push(`<g class="bundle" data-keys="${esc(m.keys.join('\n'))}" data-segs="${m.list.map((x) => esc(`${x.sg.from}>${x.sg.to}`)).join(' ')}" stroke="${m.col}" fill="${m.col}"><title>${m.list.length} × (${esc(names.join(', '))})</title><path class="run ${m.wall ? 'inwall' : 'ceil'}" d="M ${m.pts.map((q) => `${f3(q.x)} ${f3(q.y)}`).join(' L ')}"/>`
      + `<path class="stroke" d="M ${f3(s.from.x)} ${f3(s.from.y)} L ${f3(s.to.x)} ${f3(s.to.y)}"/><text x="${f3(s.at.x)}" y="${f3(s.at.y)}" font-size="${BUNDLE_FONT}" text-anchor="middle" dominant-baseline="central">${m.list.length}</text></g>`);
  }
  if (ctx.layers?.has?.('data') && !ctx.focus) {
    for (const x of an.runs.data.filter((q) => q.parts?.some((u) => u.floorId === floor.id))) out.push(crossSvg(x, floor, P, ` data-seg="d:${esc(x.point)}"`, 'run data edited'));
    for (const x of an.runs.data.filter((q) => !q.parts && q.floorId === floor.id)) out.push(`<path class="run data${x.edited ? ' edited' : ''}"${x.editable ? ` data-seg="d:${esc(x.point)}"` : ''} d="M ${x.path.map(P).join(' L ')}"/>`);
  }
  out.push('</g>');
  return out.join('');
}

/** Short name of a board: C for the main consumer unit, U1, U2… for sub-panels. */
/** The rooms of a group: a room without a name goes by its type. */
export const roomText = (name, t) => t(ROOM_TYPES[name] ?? name);

/** The RCD of a group: its id, or the reason why there is none. */
export const rcdText = (rcd, t) => (/^none/.test(rcd ?? '') ? t(rcd) : rcd ?? '');

/** The name of a panel; the default name of a sub-panel holds the name of its building. */
export function panelName(panel, t) {
  const sub = /^Sub-panel (.+)$/.exec(panel.name ?? '');
  return sub ? `${t('Sub-panel')} ${t(sub[1])}` : t(panel.name ?? 'Consumer unit');
}

export function boardShort(plan, board) {
  if (board.panel.kind === 'main') return 'C';
  return `U${plan.boards.filter((b) => b.panel.kind !== 'main').indexOf(board) + 1}`;
}

/** CSS for the drawing (used inline in the print sheet and by the editor). */
export const DRAWING_CSS = `
.room{fill:#f6f7f9;stroke:none}
.removex line{stroke:#c00;stroke-width:0.035}
.st-existing{opacity:0.75}
.room.selected{fill:#dbe9ff}
.wall{stroke:#222;stroke-linecap:square}
.wall.ext{stroke:#111}
.wall.selected{stroke:#1a73e8}
.gap{stroke:#fff;stroke-linecap:butt}
.win{stroke:#222;stroke-width:0.015}
.leaf,.swing{stroke:#555;stroke-width:0.015;fill:none}
.opening.selected .leaf,.opening.selected .win{stroke:#1a73e8}
.fixture rect,.fixture circle,.fixture line{fill:none;stroke:#9aa0a6;stroke-width:0.015}
.fixture text{fill:#9aa0a6;stroke:none}
.fixture.selected rect{stroke:#1a73e8}
.roomlabel{fill:#333;font-weight:600}
.roomarea{fill:#777}
.ctl{fill:none;stroke:#5f6368;stroke-width:0.018;stroke-dasharray:0.08 0.05;pointer-events:none}
.ctl.on{stroke:#e8710a;stroke-width:0.04;stroke-dasharray:none}
.run{fill:none;stroke-width:0.035;opacity:0.9}
.run.inwall{stroke-linejoin:round}
.run.ceil{stroke-dasharray:0.14 0.07}
.run.storey{stroke-dasharray:0.04 0.06}
.riser circle{fill:#fff;stroke-width:0.02}.riser text{stroke:none}
.run.sw{stroke-width:0.022;stroke-dasharray:0.12 0.04 0.02 0.04}
.run.sw.two_way{stroke-width:0.03;stroke-dasharray:0.02 0.04}
.run.data{stroke:#5f6368;stroke-dasharray:0.04 0.06;stroke-width:0.02}
.bundle .run{stroke-width:0.05}.bundle .stroke{fill:none;stroke-width:0.025}.bundle text{paint-order:stroke;stroke:#fff;stroke-width:0.04;stroke-linejoin:round;font-weight:700}
.runs .up{stroke:none}
.runs .jbox{fill:#fff;stroke-width:0.02}
.runs .jdot,.home .head{stroke:none}
.home text{paint-order:stroke;stroke:#fff;stroke-width:0.045;stroke-linejoin:round;font-weight:700}
/* on paper: a white edge, so a line behind a text does not cross it */
.paper text{paint-order:stroke;stroke:#fff;stroke-width:0.045;stroke-linejoin:round}
.leader{stroke:currentColor;stroke-width:0.01}
.sym .note{font-weight:400}
.runs .runlen{stroke:none;fill:#202124;paint-order:stroke;font-weight:600}
.runs.focus .run-group:not(.on){opacity:0.12}
.runs.focus .run-group.on .run{stroke-width:0.05}
.sym{color:#202124}
.sym .lab{fill:currentColor;font-weight:600}
.sym.selected{color:#1a73e8 !important}
.sym.selected>g{stroke-width:0.04}
text{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
`;

/** Site progress of a point: what is done (box and conduit, cable pulled, connected and tested). */
export const PROGRESS = {
  none: { label: 'Not started', colour: '#9a9a9a' },
  rough: { label: 'Box and conduit', colour: '#e69f00' },
  pulled: { label: 'Cable pulled', colour: '#0072b2' },
  done: { label: 'Connected and tested', colour: '#009e73' },
};
export const PROGRESS_ORDER = ['none', 'rough', 'pulled', 'done'];

/** Renovation: existing points grey, points to be removed red and crossed out. */
const STATUS_COLOUR = { existing: '#8a8a8a', remove: '#c00' };
export function removeMark(p, r = 0.16) {
  return `<g class="removex" pointer-events="none"><line x1="${f3(p.x - r)}" y1="${f3(p.y - r)}" x2="${f3(p.x + r)}" y2="${f3(p.y + r)}"/><line x1="${f3(p.x - r)}" y1="${f3(p.y + r)}" x2="${f3(p.x + r)}" y2="${f3(p.y - r)}"/></g>`;
}

/** Legend as SVG rows (width ~ 5 m in drawing units). */
export function legendSvg(t = ident, x = 0, y = 0, used = null, { heights = false } = {}) {
  /** @type {any[]} */ const rows = LEGEND.filter(([k]) => !used || used.has(k));
  return rows.map(([k, label, props], i) => {
    const yy = y + i * 0.55;
    if (k.startsWith('status_')) {
      const sym = pointSymbol({ x: 0.3, y: -0.2, h: 1, angle: 90, sockets: 2 }, 'outlet');
      return `<g transform="translate(${x} ${yy})"><g class="${k === 'status_existing' ? 'st-existing' : 'st-remove'}" style="color:${k === 'status_existing' ? '#8a8a8a' : '#c00'}">${sym}</g>${k === 'status_remove' ? removeMark({ x: 0.3, y: -0.05 }) : ''}<text x="0.9" y="0" font-size="0.22" dominant-baseline="central">${esc(t(label))}</text></g>`;
    }
    return `<g transform="translate(${x} ${yy})">${pointSymbol(['ceiling', 'ap', 'smoke'].includes(k) ? { x: 0.3, y: 0 } : { x: 0.3, y: -0.2, h: 1, angle: 90, ...props }, k)}<text x="0.9" y="0" font-size="0.22" dominant-baseline="central">${esc(t(label))}${heights && USUAL.has(k) ? ` · ${mmText(USUAL.get(k))}` : ''}</text></g>`;
  }).join('');
}

/** Legend rows for the route styles of the route drawing. home: with the arrows to the consumer unit (all groups together). */
export function routeLegend(t = ident, x = 0, y = 0, home = false) {
  const rows = [
    ...(home ? [[`<g stroke="#0072b2" fill="#0072b2">${homeSvg({ path: [{ x: 0, y: 0 }, { x: 0.42, y: 0 }], tip: { x: 0.42, y: 0 }, dir: { x: 1, y: 0 }, at: { x: 0.56, y: 0 } }, '7', 'ceil', '')}</g>`, 'To the consumer unit, with the group number']] : []),
    ['<path class="run inwall" d="M 0 0 L 0.6 0" stroke="#0072b2"/>', 'In the wall at box height'],
    ['<path class="run ceil" d="M 0 0 Q 0.3 -0.15 0.6 0" stroke="#0072b2"/>', 'Via the ceiling (installation layer or attic)'],
    [`<g fill="#0072b2">${upMark(0.24, 0.05)}</g>`, 'Up from the box into the ceiling'],
    [`<g fill="#0072b2" stroke="#0072b2">${jboxMark(0.3, 0)}</g>`, 'Junction box (kopplingsdosa)'],
    ...(home ? [['<g class="bundle" stroke="#3c4043" fill="#3c4043"><path class="run ceil" d="M 0 0 L 0.6 0"/><path class="stroke" d="M 0.23 0.07 L 0.37 -0.07"/><text x="0.42" y="-0.14" font-size="0.13" text-anchor="middle" dominant-baseline="central">3</text></g>', 'Several conduits on the same way, with their number']] : []),
    ['<path class="run ceil storey" d="M 0 0 L 0.6 0" stroke="#0072b2"/>', 'To another floor'],
    ['<path class="run sw switch" d="M 0 0 Q 0.3 0.15 0.6 0" stroke="#0072b2"/>', 'Switch wiring: light → switch (3G1.5)'],
    ['<path class="run sw two_way" d="M 0 0 Q 0.3 0.15 0.6 0" stroke="#0072b2"/>', 'Two-way switch travellers (5G1.5)'],
  ];
  return `<g class="runs">${rows.map(([sym, label], i) => `<g transform="translate(${x} ${y + i * 0.5})">${sym}<text x="0.9" y="0" font-size="0.22" dominant-baseline="central">${esc(t(label))}</text></g>`).join('')}</g>`;
}

/** Legend row for the control lines of the installation drawing. */
export function linkLegend(t = ident, x = 0, y = 0) {
  return `<g transform="translate(${x} ${y})"><path class="ctl" d="M 0 0 Q 0.3 -0.15 0.6 0"/><text x="0.9" y="0" font-size="0.22" dominant-baseline="central">${esc(t('Switch → the lights it controls'))}</text></g>`;
}

/** Symbol keys used on a floor (for a compact legend). */
export function usedSymbols(floors) {
  const s = new Set();
  for (const f of floors) {
    for (const p of f.points) {
      const k = POINT_TYPES[p.type]?.sym;
      if (k) s.add(k);
      if (p.smart && (k === 'switch' || k === 'switch2')) s.add('switch_smart');
    }
    for (const p of f.panels) s.add(p.kind === 'media' ? 'panel_media' : p.kind === 'sub' ? 'panel_sub' : 'panel_main');
    for (const p of [...f.points, ...f.panels]) if (p.status === 'existing' || p.status === 'remove') s.add(`status_${p.status}`);
  }
  return s;
}

/** Where the installation is and who makes it: the lines for a title block, only what is filled in. */
export function detailLines(project, t = ident) {
  const d = project.details ?? {};
  const line = (label, ...parts) => { const s = parts.filter(Boolean).join(' · '); return s ? [`${t(label)}: ${s}`] : []; };
  return [...line('Address', d.address, d.property), ...line('Client', d.client), ...line('Drawn by', d.designer), ...line('Installer', d.company, d.person, d.registration)];
}

/** A title with the Swedish term behind it, once: in Swedish they are the same word. */
export const withTerm = (title, term) => (title.toLowerCase() === term.toLowerCase() ? title : `${title} (${term})`);

/** Room (m) that points and their texts take outside the façade on each side: the dimension lines stay clear of it. */
function sideRoom(floor, box, texts) {
  const off = { top: 0.3, bottom: 0.3, left: 0.3, right: 0.3 };
  const reach = (b, r) => {
    off.left = Math.max(off.left, box.x0 - b.x0 + r); off.right = Math.max(off.right, b.x1 - box.x1 + r);
    off.top = Math.max(off.top, box.y0 - b.y0 + r); off.bottom = Math.max(off.bottom, b.y1 - box.y1 + r);
  };
  for (const p of [...floor.points, ...floor.panels]) reach({ x0: p.x, x1: p.x, y0: p.y, y1: p.y }, 0.4);
  for (const at of texts.points.values()) reach(at.box, 0.25);
  for (const o of floor.openings.filter((q) => q.kind === 'door' && q.width < 1.6)) {
    const w = floor.walls.find((q) => q.id === o.wallId);
    if (!w) continue;
    const d = wallDir(w), out = (o.swing?.side ?? 1) * (w.thickness / 2 + o.width), x = w.a.x + d.dx * o.t - d.dy * out, y = w.a.y + d.dy * o.t + d.dx * out;
    reach({ x0: x, x1: x, y0: y, y1: y }, 0.1);
  }
  return off;
}

/**
 * An A3 sheet of one floor: the drawing at a true scale with dimensions, legend and title block (sheet.js). ctx: { analysis, t,
 * date, id, n, of, layers, sheet: 'trace' for the conduit routes, focus: one circuit's key }. Returns an <svg> string.
 */
export function renderSheet(project, building, floor, ctx = {}) {
  const t = ctx.t ?? ident;
  const trace = ctx.sheet === 'trace' || !!ctx.focus;
  const layers = new Set(ctx.layers ?? (trace ? ['rooms', 'points', 'labels', 'runs'] : ['rooms', 'fixtures', 'points', 'labels', 'links', 'heights', 'dims']));
  layers.delete('background');
  const box = layers.has('dims') ? outerBox(floor) : null, texts = paperTexts(floor, layers, ctx.analysis, t), off = box && sideRoom(floor, box, texts);
  const plain = floorBounds(floor, 0.4, { background: false });
  for (const { box: q } of texts.points.values()) {
    const x = Math.min(plain.x, q.x0 - 0.1), y = Math.min(plain.y, q.y0 - 0.1);
    Object.assign(plain, { x, y, w: Math.max(plain.x + plain.w, q.x1 + 0.1) - x, h: Math.max(plain.y + plain.h, q.y1 + 0.1) - y });
  }
  // the bounds at a scale: the dimension lines take the same room on paper at every scale
  const bounds = (k) => {
    if (!box) return plain;
    const end = 10 / k, x = Math.min(plain.x, box.x0 - off.left - end), y = Math.min(plain.y, box.y0 - off.top - end);
    return { x, y, w: Math.max(plain.x + plain.w, box.x1 + off.right + end) - x, h: Math.max(plain.y + plain.h, box.y1 + off.bottom + end) - y };
  };
  const fits = (s) => { const b = bounds(1000 / s); return (b.w * 1000) / s <= AREA.w && (b.h * 1000) / s <= AREA.h; };
  const scale = PLAN_SCALES.find(fits) ?? PLAN_SCALES.at(-1);
  const k = 1000 / scale, b = bounds(k); // k: mm per metre on paper
  const g = renderFloor(project, building, floor, { ...ctx, layers, selected: new Set(), print: true, texts });
  const fc = ctx.focus ? ctx.analysis?.plan.boards.flatMap((x) => x.circuits).find((c) => c.key === ctx.focus) : null;
  const title = fc ? `${t('Group')} ${fc.numberLabel}: ${t(fc.label)} · ${fc.cable} · ${fc.length ?? ''} m` : trace ? withTerm(t('Conduit routes'), t('route drawing')) : withTerm(t('Installation drawing'), t('installationsritning'));
  const used = usedSymbols([floor]), rows = LEGEND.filter(([key]) => used.has(key));
  const under = rows.length * 0.55 + 0.3, heights = layers.has('heights');
  const tall = under + (trace ? (fc ? 3.6 : 4.1) : heights ? 1.2 : 0.4), wide = 0.95 + Math.max(10, ...rows.map(([, l]) => t(l).length + (heights ? 9 : 0))) * 0.125;
  const ls = Math.min(11, LEGEND_BOX.h / tall, LEGEND_BOX.w / wide);
  const legend = `<g transform="translate(${LEGEND_BOX.x} ${f3(LEGEND_BOX.y + 0.2 * ls)}) scale(${f3(ls)})">${legendSvg(t, 0, 0, used, { heights })}${trace ? routeLegend(t, 0, under, !fc) : layers.has('links') ? linkLegend(t, 0, under) : ''}`
    + (heights ? [t('h: box centre above the finished floor, mm; noted where it differs.'), t('Dimensions in mm, from the plan: check them on site.')].map((x, i) => `<text x="0" y="${f3(under + 0.5 + i * 0.32)}" font-size="0.2"${x.length * 0.11 * ls > LEGEND_BOX.w ? ` textLength="${f3(LEGEND_BOX.w / ls)}" lengthAdjust="spacingAndGlyphs"` : ''}>${esc(x)}</text>`).join('') : '') + '</g>';
  const x = AREA.x + Math.max(0, (AREA.w - b.w * k) / 2), y = AREA.y + Math.max(0, (AREA.h - b.h * k) / 2);
  return sheetSVG(project, {
    id: ctx.id, n: ctx.n, of: ctx.of, title, place: `${t(building.name)} · ${t(floor.name)}`, scale, date: ctx.date ?? new Date().toISOString().slice(0, 10),
    note: t(trace ? 'Routes are a proposal; the electrician decides.' : 'Numbers at the points: group numbers.'), north: true, css: DRAWING_CSS, legend,
    body: `<g transform="translate(${f3(x)} ${f3(y)}) scale(${f3(k)}) translate(${f3(-b.x)} ${f3(-b.y)})">${g}${box ? dimensionsSvg(floor, k, off) : ''}</g>`,
  }, t);
}

export { SYMBOLS, APPLIANCES };

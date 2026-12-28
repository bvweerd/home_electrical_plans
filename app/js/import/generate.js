// Generated floor plans: a house from a few numbers (footprint, number of bedrooms, floors). Used by the
// "new from template" dialog and by tools/check.mjs to test the engine on hundreds of varied houses.
// Rooms are rectangles from a guillotine split of the footprint (optionally L-shaped); walls run on the
// split lines; doors connect every room to the circulation, windows go on exterior walls.
import { rng as makeRng } from '../core/geom.js';
import { uid, newFloor, newBuilding, newProject, normalise } from '../core/model.js';

const EXT = 0.3, INT = 0.12;

/** Split a rectangle into n rooms (guillotine cuts across the longer side). */
function split(rect, n, rand, minSide = 1.6) {
  if (n <= 1) return [rect];
  const horiz = rect.w >= rect.h;
  const L = horiz ? rect.w : rect.h;
  const k = Math.max(1, Math.round(n * (0.35 + rand() * 0.3)));
  let f = k / n + (rand() - 0.5) * 0.15;
  let cut = Math.round(L * f * 10) / 10;
  cut = Math.max(minSide, Math.min(L - minSide, cut));
  if (L < 2 * minSide) return [rect];
  const [a, b] = horiz
    ? [{ x: rect.x, y: rect.y, w: cut, h: rect.h }, { x: rect.x + cut, y: rect.y, w: rect.w - cut, h: rect.h }]
    : [{ x: rect.x, y: rect.y, w: rect.w, h: cut }, { x: rect.x, y: rect.y + cut, w: rect.w, h: rect.h - cut }];
  return [...split(a, k, rand, minSide), ...split(b, n - k, rand, minSide)];
}

const sides = (r) => [
  { a: { x: r.x, y: r.y }, b: { x: r.x + r.w, y: r.y }, dir: 'h', c: r.y, lo: r.x, hi: r.x + r.w, side: 'top' },
  { a: { x: r.x + r.w, y: r.y }, b: { x: r.x + r.w, y: r.y + r.h }, dir: 'v', c: r.x + r.w, lo: r.y, hi: r.y + r.h, side: 'right' },
  { a: { x: r.x, y: r.y + r.h }, b: { x: r.x + r.w, y: r.y + r.h }, dir: 'h', c: r.y + r.h, lo: r.x, hi: r.x + r.w, side: 'bottom' },
  { a: { x: r.x, y: r.y }, b: { x: r.x, y: r.y + r.h }, dir: 'v', c: r.x, lo: r.y, hi: r.y + r.h, side: 'left' },
];

/** Shared and exterior segments between rectangles (centre lines). */
export function segments(rects) {
  const shared = [], exterior = [];
  rects.forEach((r, i) => {
    for (const s of sides(r)) {
      let free = [[s.lo, s.hi]];
      rects.forEach((q, j) => {
        if (j === i) return;
        for (const t of sides(q)) {
          if (t.dir !== s.dir || Math.abs(t.c - s.c) > 1e-6) continue;
          const lo = Math.max(s.lo, t.lo), hi = Math.min(s.hi, t.hi);
          if (hi - lo < 1e-6) continue;
          if (i < j) shared.push({ dir: s.dir, c: s.c, lo, hi, rooms: [i, j] });
          free = free.flatMap(([a, b]) => [[a, Math.min(b, lo)], [Math.max(a, hi), b]].filter(([x, y]) => y - x > 1e-6));
        }
      });
      for (const [lo, hi] of free) exterior.push({ dir: s.dir, c: s.c, lo, hi, room: i, side: s.side });
    }
  });
  return { shared, exterior };
}

const P = (dir, c, v) => (dir === 'h' ? { x: v, y: c } : { x: c, y: v });

/**
 * Generate a floor from a footprint. program: list of room types, biggest first roughly.
 * Returns { floor, rects } with rooms typed and named.
 */
function makeFloor(rand, foot, program, { level = 0, name = 'Ground floor', entrance = true } = {}) {
  const parts = foot.parts;
  const counts = parts.map((p) => p.w * p.h);
  const tot = counts.reduce((a, b) => a + b, 0);
  let left = program.length;
  const rects = [];
  parts.forEach((p, k) => {
    const n = k === parts.length - 1 ? left : Math.max(1, Math.round((program.length * counts[k]) / tot));
    left -= n;
    rects.push(...split(p, n, rand));
  });
  // assign types: wet/small rooms to the smallest rectangles, living to the largest
  const order = rects.map((r, i) => ({ i, A: r.w * r.h })).sort((a, b) => a.A - b.A);
  const small = ['wc', 'storage', 'technical', 'bathroom', 'laundry', 'entrance', 'hall', 'bathroom_laundry'];
  const progSorted = program.slice().sort((a, b) => {
    const ra = small.includes(a) ? small.indexOf(a) : 99, rb = small.includes(b) ? small.indexOf(b) : 99;
    if (ra !== rb) return ra - rb;
    return ['bedroom', 'office', 'dining', 'kitchen', 'living'].indexOf(a) - ['bedroom', 'office', 'dining', 'kitchen', 'living'].indexOf(b);
  });
  const types = [];
  order.forEach((o, k) => { types[o.i] = progSorted[k] ?? 'bedroom'; });

  const { shared, exterior } = segments(rects);
  const f = newFloor(name, level);
  // walls
  const wallOf = new Map();
  for (const s of shared) {
    const w = { id: uid('w'), a: P(s.dir, s.c, s.lo), b: P(s.dir, s.c, s.hi), thickness: INT, exterior: false };
    f.walls.push(w); wallOf.set(s, w);
  }
  for (const s of exterior) {
    const w = { id: uid('w'), a: P(s.dir, s.c, s.lo), b: P(s.dir, s.c, s.hi), thickness: EXT, exterior: true };
    f.walls.push(w); wallOf.set(s, w);
  }
  // room polygons: inset by half the wall thickness per side
  const isExtSide = (i, side) => exterior.some((s) => s.room === i && s.side === side);
  rects.forEach((r, i) => {
    const t = (side) => (isExtSide(i, side) ? EXT : INT) / 2;
    const x0 = r.x + t('left'), x1 = r.x + r.w - t('right'), y0 = r.y + t('top'), y1 = r.y + r.h - t('bottom');
    const poly = [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }].map((p) => ({ x: Math.round(p.x * 1000) / 1000, y: Math.round(p.y * 1000) / 1000 }));
    f.rooms.push({ id: uid('r'), poly, type: types[i], name: null });
  });
  // doors: spanning tree from the circulation (hall/entrance/living), prefer doors into circulation rooms
  const circ = (t) => ['hall', 'entrance', 'living', 'dining', 'kitchen'].includes(t);
  const connected = new Set();
  const start = types.findIndex((t) => t === 'hall') >= 0 ? types.findIndex((t) => t === 'hall') : types.findIndex((t) => t === 'entrance') >= 0 ? types.findIndex((t) => t === 'entrance') : types.findIndex(circ);
  connected.add(Math.max(0, start));
  const door = (s) => {
    const w = wallOf.get(s);
    const L = s.hi - s.lo;
    const wet = s.rooms ? s.rooms.some((i) => ['bathroom', 'wc', 'bathroom_laundry', 'storage', 'technical'].includes(types[i])) : false;
    const width = wet ? 0.8 : 0.9;
    if (L < width + 0.3) return false;
    const t = Math.round((0.15 + width / 2 + rand() * Math.max(0, L - width - 0.3)) * 100) / 100;
    f.openings.push({ id: uid('o'), wallId: w.id, kind: 'door', t, width, sill: 0, exterior: w.exterior });
    return true;
  };
  for (let guard = 0; guard < 50 && connected.size < rects.length; guard++) {
    const cands = shared.filter((s) => connected.has(s.rooms[0]) !== connected.has(s.rooms[1]) && s.hi - s.lo >= 1.2);
    if (!cands.length) break;
    // prefer joining from circulation rooms, avoid passing through bedrooms/wet rooms
    cands.sort((a, b) => score(b) - score(a));
    function score(s) {
      const from = connected.has(s.rooms[0]) ? s.rooms[0] : s.rooms[1];
      return (circ(types[from]) ? 2 : 0) + (types[from] === 'hall' ? 1 : 0) - (['bedroom', 'bathroom', 'wc', 'storage'].includes(types[from]) ? 3 : 0) + (s.hi - s.lo) * 0.01;
    }
    const s = cands[0];
    if (door(s)) { connected.add(s.rooms[0]); connected.add(s.rooms[1]); }
    else shared.splice(shared.indexOf(s), 1);
  }
  // front door on the entrance (or hall/living) exterior wall
  if (entrance) {
    const ent = ['entrance', 'hall', 'living', 'kitchen'].map((t) => types.indexOf(t)).find((i) => i >= 0 && exterior.some((s) => s.room === i && s.hi - s.lo > 1.3));
    const s = exterior.filter((x) => x.room === ent && x.hi - x.lo > 1.3).sort((a, b) => (b.hi - b.lo) - (a.hi - a.lo))[0];
    if (s) {
      const w = wallOf.get(s);
      const L = s.hi - s.lo;
      f.openings.push({ id: uid('o'), wallId: w.id, kind: 'door', t: Math.round((0.3 + 0.5 + rand() * Math.max(0, L - 1.6)) * 100) / 100, width: 1.0, sill: 0, exterior: true });
    }
    // patio door from the living room
    const li = types.indexOf('living');
    const ps = exterior.filter((x) => x.room === li && x.hi - x.lo > 2.5).sort((a, b) => (b.hi - b.lo) - (a.hi - a.lo))[0];
    if (ps && rand() < 0.6) {
      const w = wallOf.get(ps);
      f.openings.push({ id: uid('o'), wallId: w.id, kind: 'door', t: Math.round((ps.hi - ps.lo) * (0.3 + rand() * 0.4) * 100) / 100, width: 1.2, sill: 0, exterior: true });
    }
  }
  // windows on exterior walls of habitable rooms (and some on others)
  for (const s of exterior) {
    const type = types[s.room];
    const L = s.hi - s.lo;
    const habitable = ['living', 'bedroom', 'kitchen', 'dining', 'office'].includes(type);
    if (!habitable && rand() < 0.6) continue;
    if (L < 1.4) continue;
    const w = wallOf.get(s);
    const taken = f.openings.filter((o) => o.wallId === w.id).map((o) => [o.t - o.width / 2 - 0.4, o.t + o.width / 2 + 0.4]);
    const n = habitable && L > 4.5 && rand() < 0.5 ? 2 : 1;
    for (let k = 0; k < n; k++) {
      const width = habitable ? [1.0, 1.2, 1.4, 1.8][Math.floor(rand() * 4)] : 0.6;
      const t = Math.round((L * (k + 1)) / (n + 1) * 100) / 100;
      if (t - width / 2 < 0.4 || t + width / 2 > L - 0.4) continue;
      if (taken.some(([a, b]) => t + width / 2 > a && t - width / 2 < b)) continue;
      f.openings.push({ id: uid('o'), wallId: w.id, kind: 'window', t, width, sill: habitable ? (type === 'kitchen' ? 1.1 : 0.8) : 1.2, exterior: true });
      taken.push([t - width / 2 - 0.4, t + width / 2 + 0.4]);
    }
  }
  return f;
}

function footprint(rand, A, shape) {
  const ratio = 1.2 + rand() * 0.8;
  if (shape === 'L') {
    const w = Math.sqrt(A * 0.7 * ratio), h = (A * 0.7) / w;
    const w2 = Math.max(3, Math.round(w * (0.35 + rand() * 0.2) * 10) / 10), h2 = Math.round((A * 0.3) / w2 * 10) / 10;
    const W = Math.round(w * 10) / 10, H = Math.round(h * 10) / 10;
    return { parts: [{ x: 0, y: 0, w: W, h: H }, { x: 0, y: H, w: w2, h: Math.max(2.4, h2) }] };
  }
  const W = Math.round(Math.sqrt(A * ratio) * 10) / 10, H = Math.round((A / W) * 10) / 10;
  return { parts: [{ x: 0, y: 0, w: W, h: H }] };
}

/**
 * A house: { area (m² per floor), bedrooms, floors (1|2), shape ('rect'|'L'), garage (bool), seed }.
 * Returns a normalised project (no suggestions yet).
 */
export function generateHouse(opts = {}) {
  const rand = makeRng(opts.seed ?? 1);
  const floors = opts.floors ?? 1;
  const bedrooms = opts.bedrooms ?? 3;
  const A = opts.area ?? (floors === 2 ? 60 + bedrooms * 6 : 70 + bedrooms * 12);
  const shape = opts.shape ?? 'rect';
  const p = newProject(opts.name ?? `Generated house ${opts.seed ?? 1}`);
  const b = p.buildings[0];
  const foot = footprint(rand, A, shape);
  if (floors === 1) {
    const prog = ['entrance', 'hall', 'living', 'kitchen', 'bathroom', 'laundry', ...Array(bedrooms).fill('bedroom')];
    if (bedrooms >= 3) prog.push('wc');
    if (A > 110) prog.push('office', 'storage');
    b.floors = [makeFloor(rand, foot, prog)];
  } else {
    const down = ['entrance', 'hall', 'living', 'kitchen', 'wc', 'laundry'];
    if (bedrooms >= 4) down.push('bedroom');
    const up = ['hall', 'bathroom', ...Array(bedrooms - (bedrooms >= 4 ? 1 : 0)).fill('bedroom'), 'storage'];
    const g = makeFloor(rand, foot, down);
    const u = makeFloor(rand, foot, up, { level: 1, name: 'Upper floor', entrance: false });
    // stairs in both halls
    for (const fl of [g, u]) {
      const hall = fl.rooms.find((r) => r.type === 'hall') ?? fl.rooms.find((r) => r.type === 'entrance');
      if (hall) {
        const c = { x: (hall.poly[0].x + hall.poly[2].x) / 2, y: (hall.poly[0].y + hall.poly[2].y) / 2 };
        fl.fixtures.push({ id: uid('x'), type: 'stairs', x: c.x, y: c.y, roomId: hall.id, origin: 'template' });
      }
    }
    b.floors = [g, u];
  }
  if (opts.garage) {
    const W = 3.6 + Math.round(rand() * 30) / 10, D = 6 + Math.round(rand() * 20) / 10;
    const bb = foot.parts.reduce((m, q) => Math.max(m, q.x + q.w), 0);
    const gb = newBuilding('Garage', 'garage', { x: bb + 4 + rand() * 10, y: rand() * 4 });
    const gf = makeFloor(rand, { parts: [{ x: 0, y: 0, w: W, h: D }] }, ['garage'], { entrance: true });
    // a garage door and a side door
    const ext = gf.walls.filter((w) => w.exterior);
    const front = ext.find((w) => Math.abs(w.a.y - w.b.y) < 1e-6 && w.a.y > 1);
    if (front) gf.openings.push({ id: uid('o'), wallId: front.id, kind: 'door', t: W / 2, width: Math.min(2.5, W - 0.8), sill: 0, exterior: true });
    gb.floors = [gf];
    p.buildings.push(gb);
  }
  for (const f of p.buildings.flatMap((x) => x.floors)) for (const r of f.rooms) r.name ??= null;
  return normalise(p);
}

/**
 * A detached building (garage, outbuilding, carport store): one rectangular room with a door and a window.
 * offset: position on the site relative to the main building (m).
 */
export function rectBuilding({ name = 'Garage', kind = 'garage', width = 6, depth = 4, offset = { x: 0, y: 0 }, seed = 3 } = {}) {
  const rand = makeRng(seed);
  const type = kind === 'garage' ? 'garage' : 'outbuilding';
  const b = newBuilding(name, kind, offset);
  const f = makeFloor(rand, { parts: [{ x: 0, y: 0, w: width, h: depth }] }, [type], { entrance: false });
  const ext = f.walls.filter((w) => w.exterior);
  const front = ext.find((w) => Math.abs(w.a.y - w.b.y) < 1e-6 && w.a.y > 0.5) ?? ext[0];
  const L = Math.hypot(front.b.x - front.a.x, front.b.y - front.a.y);
  if (kind === 'garage' && L > 3) f.openings.push({ id: uid('o'), wallId: front.id, kind: 'door', t: L / 2, width: Math.min(2.5, L - 0.8), sill: 0, exterior: true });
  else f.openings.push({ id: uid('o'), wallId: front.id, kind: 'door', t: Math.min(L - 0.6, 1.0), width: 0.9, sill: 0, exterior: true });
  const side = ext.find((w) => w !== front && Math.abs(w.a.x - w.b.x) < 1e-6);
  if (side && kind === 'garage') f.openings.push({ id: uid('o'), wallId: side.id, kind: 'door', t: 1.0, width: 0.9, sill: 0, exterior: true });
  f.rooms[0].name = name;
  b.floors = [f];
  return b;
}

// Floor plan recognition from a raster image (broker-style plans: thick dark walls, thin window symbols).
// Pure function on { width, height, data (RGBA) }: runs in the browser (canvas ImageData) and in Node (pngjs).
//
// 1. dark mask → pixels in long horizontal / vertical runs → wall rectangles (components)
// 2. walls on one line with a gap → one wall with an opening; dangling wall ends are extended to the next
//    wall (open doorways)
// 3. scale from the median door width (0.85 m), unless given
// 4. rooms: flood fill between walls (openings closed), outside = reachable from the image border
// 5. openings in exterior walls: thin lines across the gap = window, otherwise door
// Output in metres with the image origin at (0, 0): walls, openings, rooms (polygons, unnamed), scale.

const DOOR_WIDTH = 0.85;

// transparent pixels count as white paper
function luminance(d, i) {
  const a = d[i + 3] / 255;
  return 255 - a * (255 - (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]));
}

/** Connected components (4-neighbour) of a boolean mask; returns bounding boxes, pixel counts and pixels. */
function components(mask, w, h) {
  const seen = new Uint8Array(w * h);
  const out = [];
  const stack = [];
  for (let s = 0; s < w * h; s++) {
    if (!mask[s] || seen[s]) continue;
    let x0 = w, y0 = h, x1 = -1, y1 = -1, n = 0;
    const px = [];
    stack.push(s); seen[s] = 1;
    while (stack.length) {
      const i = stack.pop();
      px.push(i);
      const x = i % w, y = (i / w) | 0;
      n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
      for (const j of nb) if (j >= 0 && mask[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
    }
    out.push({ x0, y0, x1: x1 + 1, y1: y1 + 1, n, px });
  }
  return out;
}

/**
 * Split a wall component (dir 'h' or 'v') into straight pieces: a new piece starts where the wall steps
 * sideways or changes thickness (walls offset at a crossing, an interior wall continuing an exterior one).
 * Bumps shorter than minLen (text, a door leaf touching the wall) stay part of the piece they interrupt.
 */
function splitComponent(c, dir, w, minLen) {
  const along = dir === 'h' ? [c.x0, c.x1] : [c.y0, c.y1];
  const L = along[1] - along[0];
  const lo = new Int32Array(L).fill(1 << 30), hi = new Int32Array(L).fill(-1), cnt = new Int32Array(L);
  for (const i of c.px) {
    const x = i % w, y = (i / w) | 0;
    const k = (dir === 'h' ? x : y) - along[0], q = dir === 'h' ? y : x;
    cnt[k]++; if (q < lo[k]) lo[k] = q; if (q > hi[k]) hi[k] = q;
  }
  // runs of positions with the same cross-section (within a tolerance)
  const runs = [];
  for (let k = 0; k < L; k++) {
    const r = runs[runs.length - 1];
    if (!cnt[k]) continue;
    const tol = r ? Math.max(2, 0.25 * (r.hi - r.lo + 1)) : 0;
    if (r && r.end === k && Math.abs(lo[k] - r.lo) <= tol && Math.abs(hi[k] - r.hi) <= tol) { r.end = k + 1; r.n += cnt[k]; continue; }
    runs.push({ start: k, end: k + 1, lo: lo[k], hi: hi[k], n: cnt[k] });
  }
  // fold short runs into a neighbour on the same line
  const pieces = [];
  for (const r of runs) {
    const p = pieces[pieces.length - 1];
    if (p && p.end === r.start && (r.end - r.start < minLen || p.end - p.start < minLen)) {
      const keep = p.end - p.start >= r.end - r.start ? p : r;
      pieces[pieces.length - 1] = { start: p.start, end: r.end, lo: keep.lo, hi: keep.hi, n: p.n + r.n };
    } else pieces.push({ ...r });
  }
  return pieces.map((p) => {
    const a = along[0] + p.start, b = along[0] + p.end;
    return dir === 'h' ? { x0: a, x1: b, y0: p.lo, y1: p.hi + 1, n: p.n } : { y0: a, y1: b, x0: p.lo, x1: p.hi + 1, n: p.n };
  });
}

/**
 * Clear the text of the drawing from the dark mask: large bold letters have strokes as thick and long as short
 * walls. A letter is a loose component, small beside the plan, that is not one solid bar (the wall between two
 * windows is). Solid small shapes (I, l, -) go when they stand in a line of letters of their height.
 */
function clearText(dark, w, h) {
  const all = components(dark, w, h).map((c) => ({ ...c, bw: c.x1 - c.x0, bh: c.y1 - c.y0 }));
  // no Math.max(...): a noisy scan has more components than a call can have arguments
  const big = all.reduce((m, c) => Math.max(m, c.bw, c.bh), 1);
  const small = all.filter((c) => Math.max(c.bw, c.bh) < 0.12 * big && c.n > 3);
  const letter = (c) => c.n / (c.bw * c.bh) < 0.8 && c.bh <= 6 * c.bw && c.bw <= 3 * c.bh;
  // next to each other on one line of text, horizontal or (turned) vertical
  const near = (p, q, a0, a1, b0, b1, size) => Math.max(p[size], q[size]) < 1.6 * Math.min(p[size], q[size])
    && Math.min(p[b1], q[b1]) - Math.max(p[b0], q[b0]) > 0.5 * Math.min(p[size], q[size])
    && Math.max(p[a0], q[a0]) - Math.min(p[a1], q[a1]) < 0.8 * Math.max(p[size], q[size]);
  const beside = (p, q) => near(p, q, 'x0', 'x1', 'y0', 'y1', 'bh') || near(p, q, 'y0', 'y1', 'x0', 'x1', 'bw');
  // letters beside each other are less than two letters apart: look only in the cells around one
  const cell = 0.24 * big, grid = new Map(), at = (c) => [Math.floor((c.x0 + c.x1) / 2 / cell), Math.floor((c.y0 + c.y1) / 2 / cell)];
  for (const c of small) { const k = at(c).join(); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(c); }
  const around = (c) => { const [i, j] = at(c), out = []; for (let x = i - 1; x <= i + 1; x++) for (let y = j - 1; y <= j + 1; y++) out.push(grid.get(`${x},${y}`) ?? []); return out.flat(); };
  const text = new Set(small.filter((c) => letter(c) && around(c).some((q) => q !== c && letter(q) && beside(c, q))));
  // a Set also visits what is added while it is walked: the line of text grows to its end
  for (const c of text) for (const q of around(c)) if (!text.has(q) && beside(c, q)) text.add(q);
  for (const c of text) for (const i of c.px) dark[i] = 0;
}

/** Length of the dark run through every pixel, along rows (dir 'h') or columns ('v'). */
function runLengths(dark, w, h, dir) {
  const r = new Uint16Array(w * h);
  if (dir === 'h') {
    for (let y = 0; y < h; y++) {
      let s = -1;
      for (let x = 0; x <= w; x++) {
        const on = x < w && dark[y * w + x];
        if (on && s < 0) s = x;
        if (!on && s >= 0) { const L = Math.min(65535, x - s); for (let k = s; k < x; k++) r[y * w + k] = L; s = -1; }
      }
    }
  } else {
    for (let x = 0; x < w; x++) {
      let s = -1;
      for (let y = 0; y <= h; y++) {
        const on = y < h && dark[y * w + x];
        if (on && s < 0) s = y;
        if (!on && s >= 0) { const L = Math.min(65535, y - s); for (let k = s; k < y; k++) r[k * w + x] = L; s = -1; }
      }
    }
  }
  return r;
}

/**
 * Wall pixels per direction: a pixel is part of a horizontal wall when its horizontal run is long (≥ minRun)
 * and clearly longer than its vertical run (the wall thickness), and the other way round. Junctions and
 * corners, where both runs are long, belong to both directions. This keeps thick exterior walls apart
 * from the walls that run into them.
 */
function wallMasks(dark, w, h, minRun) {
  const H = runLengths(dark, w, h, 'h'), V = runLengths(dark, w, h, 'v');
  const ch = new Uint8Array(w * h), cv = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (!dark[i]) continue;
    if (H[i] >= minRun && H[i] >= 2 * V[i]) ch[i] = 1;
    if (V[i] >= minRun && V[i] >= 2 * H[i]) cv[i] = 1;
  }
  // a whole run belongs to a direction when it carries a clear wall of that direction (≥ minRun/2 clear
  // pixels): this adds the junctions and corners, not the thickness of the crossing walls
  const mh = new Uint8Array(w * h), mv = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    let s = -1, n = 0;
    for (let x = 0; x <= w; x++) {
      const i = y * w + x, on = x < w && dark[i];
      if (on) { if (s < 0) { s = x; n = 0; } n += ch[i]; }
      if (!on && s >= 0) { if (n >= minRun / 2) for (let k = s; k < x; k++) mh[y * w + k] = 1; s = -1; }
    }
  }
  for (let x = 0; x < w; x++) {
    let s = -1, n = 0;
    for (let y = 0; y <= h; y++) {
      const i = y * w + x, on = y < h && dark[i];
      if (on) { if (s < 0) { s = y; n = 0; } n += cv[i]; }
      if (!on && s >= 0) { if (n >= minRun / 2) for (let k = s; k < y; k++) mv[k * w + x] = 1; s = -1; }
    }
  }
  // drop thin lines (window panes, dimension lines) that would glue the wall pieces of a run together:
  // a pixel of a horizontal wall needs at least 3 mask pixels across it, likewise for vertical walls
  const thin = (m, across) => {
    const R = runLengths(m, w, h, across);
    for (let i = 0; i < w * h; i++) if (m[i] && R[i] < 3) m[i] = 0;
  };
  thin(mh, 'v'); thin(mv, 'h');
  return { h: mh, v: mv };
}

/**
 * Detect the plan. options: { darkThreshold, scale (px per m, optional), minRunPx }.
 * Returns { scale, walls, openings, rooms, debug } in metres.
 */
export function detectPlan(img, options = {}) {
  const { width: w, height: h, data } = img;
  const thr = options.darkThreshold ?? 100;
  const dark = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) dark[i] = luminance(data, i * 4) < thr ? 1 : 0;

  clearText(dark, w, h);
  const minRun = options.minRunPx ?? Math.max(20, Math.round(Math.min(w, h) / 50));
  const minThick = 3;

  // 1. wall rectangles
  const rects = [];
  const masks = wallMasks(dark, w, h, minRun);
  for (const dir of ['h', 'v']) {
    const m = masks[dir];
    for (const c of components(m, w, h).flatMap((k) => splitComponent(k, dir, w, minRun / 2))) {
      const lenPx = dir === 'h' ? c.x1 - c.x0 : c.y1 - c.y0;
      const thick = dir === 'h' ? c.y1 - c.y0 : c.x1 - c.x0;
      const fill = c.n / ((c.x1 - c.x0) * (c.y1 - c.y0));
      if (thick >= minThick && lenPx >= minRun && fill > 0.6 && lenPx > thick * 1.5) rects.push({ dir, ...c, thick });
    }
  }
  if (!rects.length) return { scale: options.scale ?? 100, walls: [], openings: [], rooms: [], debug: { rects } };

  const maxThick = Math.max(...rects.map((r) => r.thick));
  // segments in px: horizontal → y = centre, a..b along x; vertical → x = centre, a..b along y
  let segs = rects.map((r) => r.dir === 'h'
    ? { dir: 'h', c: (r.y0 + r.y1) / 2, a: r.x0, b: r.x1, t: r.thick, gaps: [] }
    : { dir: 'v', c: (r.x0 + r.x1) / 2, a: r.y0, b: r.y1, t: r.thick, gaps: [] });

  // 2a. merge collinear segments with a gap (openings)
  const maxGap = Math.max(9 * maxThick, minRun * 4);
  let merged = true;
  while (merged) {
    merged = false;
    segs.sort((p, q) => (p.dir < q.dir ? -1 : p.dir > q.dir ? 1 : p.c - q.c || p.a - q.a));
    outer: for (let i = 0; i < segs.length; i++) {
      for (let j = 0; j < segs.length; j++) {
        if (i === j) continue;
        const s = segs[i], u = segs[j];
        // offset tolerance from the thinner of the two: walls on either side of a crossing wall are often offset
        if (s.dir !== u.dir || Math.abs(s.c - u.c) > Math.max(2, Math.min(s.t, u.t) * 0.35) || Math.abs(s.t - u.t) > Math.max(2, 0.4 * Math.max(s.t, u.t))) continue;
        if (u.a < s.a) continue;
        const gap = u.a - s.b;
        if (gap > maxGap) continue;
        // merge u into s
        const gaps = [...s.gaps, ...u.gaps];
        if (gap > minThick) gaps.push({ a: s.b, b: u.a, kind: 'gap' });
        const tt = (s.t * (s.b - s.a) + u.t * (u.b - u.a)) / (s.b - s.a + u.b - u.a);
        const lc = (s.c * (s.b - s.a) + u.c * (u.b - u.a)) / (s.b - s.a + u.b - u.a);
        segs[i] = { dir: s.dir, c: lc, a: Math.min(s.a, u.a), b: Math.max(s.b, u.b), t: tt, gaps };
        segs.splice(j, 1);
        merged = true;
        break outer;
      }
    }
  }

  // 2b. extend dangling ends to the nearest perpendicular wall (open doorways, short stubs)
  const touches = (s, end) => {
    const p = end === 'a' ? s.a : s.b;
    return segs.some((u) => u !== s && u.dir !== s.dir && Math.abs(u.c - p) <= u.t / 2 + s.t / 2 + 2 && s.c >= u.a - 2 && s.c <= u.b + 2);
  };
  for (const s of segs) {
    for (const end of ['a', 'b']) {
      if (touches(s, end)) continue;
      const p = end === 'a' ? s.a : s.b;
      let best = null;
      for (const u of segs) {
        if (u === s || u.dir === s.dir) continue;
        if (s.c < u.a - 1 || s.c > u.b + 1) continue;
        const face = end === 'a' ? u.c + u.t / 2 : u.c - u.t / 2;
        const d = end === 'a' ? p - face : face - p;
        if (d > 0 && d <= maxGap && (!best || d < best.d)) best = { d, face, u };
      }
      if (best) {
        if (end === 'a') { s.gaps.push({ a: best.face, b: s.a, kind: 'gap' }); s.a = best.u.c; }
        else { s.gaps.push({ a: s.b, b: best.face, kind: 'gap' }); s.b = best.u.c; }
      }
    }
  }

  // drop short isolated leftovers
  segs = segs.filter((s) => s.b - s.a >= minRun);

  // keep the building(s): clusters of touching walls; drop small clusters (logos, text, legends)
  const box = (s) => (s.dir === 'h'
    ? { x0: s.a - s.t, y0: s.c - s.t, x1: s.b + s.t, y1: s.c + s.t }
    : { x0: s.c - s.t, y0: s.a - s.t, x1: s.c + s.t, y1: s.b + s.t });
  const parent = segs.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
    const p = box(segs[i]), q = box(segs[j]);
    if (p.x0 <= q.x1 && q.x0 <= p.x1 && p.y0 <= q.y1 && q.y0 <= p.y1) parent[find(i)] = find(j);
  }
  const total = new Map();
  segs.forEach((s, i) => total.set(find(i), (total.get(find(i)) || 0) + (s.b - s.a) * s.t));
  const biggest = Math.max(...total.values());
  segs = segs.filter((s, i) => total.get(find(i)) >= 0.3 * biggest);

  // 3. scale
  // windows sit in the (thicker) exterior walls: take the door width from gaps in interior walls when the
  // plan shows a clear difference in thickness, else from all gaps
  const tMax = Math.max(...segs.map((s) => s.t));
  const gapsOf = (list) => list.flatMap((s) => s.gaps.map((g) => g.b - g.a)).filter((g) => g > maxThick * 2).sort((p, q) => p - q);
  const inner = gapsOf(segs.filter((s) => s.t < 0.75 * tMax));
  const gapW = inner.length >= 3 ? inner : gapsOf(segs);
  let scale = options.scale;
  if (!scale) {
    // doors are the most frequent opening width; windows vary. Median of the narrower half + the middle ≈ door.
    const med = gapW.length ? gapW[Math.floor(gapW.length / 2)] : maxThick * 5;
    scale = med / DOOR_WIDTH;
  }

  // 4. rooms by flood fill on a reduced grid with walls and closed openings
  const cell = Math.max(1, Math.round(Math.min(w, h) / 600));
  const gw = Math.ceil(w / cell), gh = Math.ceil(h / cell);
  const solid = new Uint8Array(gw * gh);
  const fillRect = (x0, y0, x1, y1) => {
    const cx0 = Math.max(0, Math.floor(x0 / cell)), cy0 = Math.max(0, Math.floor(y0 / cell));
    const cx1 = Math.min(gw - 1, Math.floor((x1 - 0.001) / cell)), cy1 = Math.min(gh - 1, Math.floor((y1 - 0.001) / cell));
    for (let y = cy0; y <= cy1; y++) for (let x = cx0; x <= cx1; x++) solid[y * gw + x] = 1;
  };
  for (const s of segs) {
    if (s.dir === 'h') fillRect(s.a - s.t / 2, s.c - s.t / 2, s.b + s.t / 2, s.c + s.t / 2);
    else fillRect(s.c - s.t / 2, s.a - s.t / 2, s.c + s.t / 2, s.b + s.t / 2);
  }
  const label = new Int32Array(gw * gh).fill(-1);
  const regions = [];
  const flood = (start, id) => {
    const st = [start]; label[start] = id; let n = 0, sx = 0, sy = 0;
    while (st.length) {
      const i = st.pop(); n++;
      const x = i % gw, y = (i / gw) | 0; sx += x; sy += y;
      const nb = [x > 0 ? i - 1 : -1, x < gw - 1 ? i + 1 : -1, y > 0 ? i - gw : -1, y < gh - 1 ? i + gw : -1];
      for (const j of nb) if (j >= 0 && !solid[j] && label[j] < 0) { label[j] = id; st.push(j); }
    }
    return { n, cx: sx / n, cy: sy / n };
  };
  // outside: everything reachable from the border
  for (let x = 0; x < gw; x++) for (const y of [0, gh - 1]) { const i = y * gw + x; if (!solid[i] && label[i] < 0) flood(i, 0); }
  for (let y = 0; y < gh; y++) for (const x of [0, gw - 1]) { const i = y * gw + x; if (!solid[i] && label[i] < 0) flood(i, 0); }
  let nextId = 1;
  const minArea = (1.0 * scale * scale) / (cell * cell);
  for (let i = 0; i < gw * gh; i++) {
    if (solid[i] || label[i] >= 0) continue;
    const id = nextId++;
    const r = flood(i, id);
    regions.push({ id, ...r, keep: r.n >= minArea });
  }

  const rooms = [];
  const smooth = Math.max(2, Math.round((0.12 * scale) / cell)); // remove bumps and notches < ~0.12 m
  for (const r of regions.filter((x) => x.keep)) {
    const loop = traceRegion(smoothRegion(label, gw, gh, r.id, smooth), gw, gh, 1);
    if (!loop) continue;
    rooms.push({ poly: loop.map((p) => ({ x: (p.x * cell) / scale, y: (p.y * cell) / scale })), area: (r.n * cell * cell) / (scale * scale) });
  }

  // 5. classify openings and build the model
  const isOutside = (px, py) => {
    const gx = Math.floor(px / cell), gy = Math.floor(py / cell);
    if (gx < 0 || gy < 0 || gx >= gw || gy >= gh) return true;
    return label[gy * gw + gx] === 0;
  };
  const insideRoom = (px, py) => {
    const gx = Math.floor(px / cell), gy = Math.floor(py / cell);
    if (gx < 0 || gy < 0 || gx >= gw || gy >= gh) return false;
    const l = label[gy * gw + gx];
    return l > 0 && regions.find((x) => x.id === l)?.keep;
  };
  const thinLines = (s, g) => {
    // count light→dark transitions across the wall thickness at a few places in the gap (window symbol lines)
    let best = 0;
    for (const f of [0.3, 0.5, 0.7]) {
      const along = g.a + (g.b - g.a) * f;
      let n = 0, prev = false;
      for (let k = -s.t / 2 - 2; k <= s.t / 2 + 2; k++) {
        const x = Math.round(s.dir === 'h' ? along : s.c + k), y = Math.round(s.dir === 'h' ? s.c + k : along);
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const on = luminance(data, (y * w + x) * 4) < 200;
        if (on && !prev) n++;
        prev = on;
      }
      best = Math.max(best, n);
    }
    return best;
  };

  const walls = [];
  const openings = [];
  let wi = 0;
  for (const s of segs) {
    const exterior = s.t >= 0.7 * maxThick;
    const a = s.dir === 'h' ? { x: s.a / scale, y: s.c / scale } : { x: s.c / scale, y: s.a / scale };
    const b = s.dir === 'h' ? { x: s.b / scale, y: s.c / scale } : { x: s.c / scale, y: s.b / scale };
    const id = `w${++wi}`;
    walls.push({ id, a, b, thickness: Math.round((s.t / scale) * 100) / 100, exterior });
    for (const g of s.gaps) {
      const mid = (g.a + g.b) / 2;
      const off = s.t / 2 + 4;
      const p1 = s.dir === 'h' ? [mid, s.c - off] : [s.c - off, mid];
      const p2 = s.dir === 'h' ? [mid, s.c + off] : [s.c + off, mid];
      const out1 = isOutside(...p1), out2 = isOutside(...p2);
      const toOutside = out1 !== out2 && (insideRoom(...p1) || insideRoom(...p2));
      let kind;
      if (toOutside) kind = thinLines(s, g) >= 2 ? 'window' : 'door';
      else kind = 'door';
      openings.push({
        id: `o${openings.length + 1}`, wallId: id, kind,
        t: Math.round(((mid - s.a) / scale) * 100) / 100,
        width: Math.round(((g.b - g.a) / scale) * 100) / 100,
        sill: kind === 'window' ? 0.9 : 0, exterior: toOutside,
      });
    }
  }
  return { scale, walls, openings, rooms, debug: { maxThick, minRun, cell, rects: rects.length, segs: segs.length, rectList: options.debugRects ? rects : undefined } };
}

/** Region as a 0/1 grid, opened (removes thin bumps) and closed (fills thin notches) with a square kernel. */
function smoothRegion(label, gw, gh, id, r) {
  let m = new Int32Array(gw * gh);
  for (let i = 0; i < gw * gh; i++) m[i] = label[i] === id ? 1 : 0;
  const morph = (src, erode) => {
    // separable square kernel: rows then columns
    const tmp = new Int32Array(gw * gh), out = new Int32Array(gw * gh);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      let v = erode ? 1 : 0;
      for (let k = -r; k <= r; k++) {
        const xx = x + k;
        const s = xx < 0 || xx >= gw ? 0 : src[y * gw + xx];
        if (erode) { if (!s) { v = 0; break; } } else if (s) { v = 1; break; }
      }
      tmp[y * gw + x] = v;
    }
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      let v = erode ? 1 : 0;
      for (let k = -r; k <= r; k++) {
        const yy = y + k;
        const s = yy < 0 || yy >= gh ? 0 : tmp[yy * gw + x];
        if (erode) { if (!s) { v = 0; break; } } else if (s) { v = 1; break; }
      }
      out[y * gw + x] = v;
    }
    return out;
  };
  const opened = morph(morph(m, true), false);
  const closed = morph(morph(opened, false), true);
  // closing may not grow outside the original region by more than the notch: keep it inside the region + notches
  return closed;
}

/** Outer boundary of a labelled region on the grid as an orthogonal polygon (grid coordinates). */
export function traceRegion(label, gw, gh, id) {
  const inR = (x, y) => x >= 0 && y >= 0 && x < gw && y < gh && label[y * gw + x] === id;
  // boundary edges as directed unit edges with the region on the right (y down: clockwise)
  const next = new Map();
  const key = (x, y) => y * (gw + 1) + x;
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    if (!inR(x, y)) continue;
    if (!inR(x, y - 1)) next.set(key(x, y), [x + 1, y]);          // top edge, left→right
    if (!inR(x + 1, y)) next.set(key(x + 1, y), [x + 1, y + 1]);  // right edge, top→bottom
    if (!inR(x, y + 1)) next.set(key(x + 1, y + 1), [x, y + 1]);  // bottom edge, right→left
    if (!inR(x - 1, y)) next.set(key(x, y + 1), [x, y]);          // left edge, bottom→top
  }
  // note: Map keyed on start vertex; at pinch points one edge may be overwritten — acceptable for rooms.
  let best = null;
  const used = new Set();
  for (const [k0] of next) {
    if (used.has(k0)) continue;
    const loop = [];
    let k = k0, guard = 0;
    while (!used.has(k) && guard++ < 1e6) {
      used.add(k);
      const x = k % (gw + 1), y = Math.floor(k / (gw + 1));
      loop.push({ x, y });
      const n = next.get(k);
      if (!n) break;
      k = key(n[0], n[1]);
    }
    if (loop.length < 4) continue;
    let a = 0;
    for (let i = 0; i < loop.length; i++) { const p = loop[i], q = loop[(i + 1) % loop.length]; a += p.x * q.y - q.x * p.y; }
    if (!best || Math.abs(a) > best.a) best = { a: Math.abs(a), loop };
  }
  if (!best) return null;
  // remove collinear vertices
  const L = best.loop;
  const out = [];
  for (let i = 0; i < L.length; i++) {
    const p = L[(i - 1 + L.length) % L.length], q = L[i], r = L[(i + 1) % L.length];
    if ((q.x - p.x) * (r.y - q.y) - (q.y - p.y) * (r.x - q.x) !== 0) out.push(q);
  }
  return out;
}

/** Assign room names/types and fixtures from text labels ({ text, x, y } in metres), e.g. from OCR. */
export function applyLabels(rooms, labels, dict, pointInPoly) {
  const fixtures = [];
  for (const l of labels) {
    const words = l.text.toLowerCase().replace(/[^a-zåäöé/ ]/g, '').trim();
    if (!words) continue;
    const room = rooms.find((r) => pointInPoly(l, r.poly));
    const roomType = dict.labels[words] ?? dict.labels[words.split(/[ /]/)[0]];
    const fixType = dict.fixture_labels[words];
    if (fixType) fixtures.push({ type: fixType, x: l.x, y: l.y, roomId: room?.id, fromLabel: l.text });
    else if (roomType && room && !room.name) { room.name = l.text; room.type = roomType; }
  }
  return fixtures;
}

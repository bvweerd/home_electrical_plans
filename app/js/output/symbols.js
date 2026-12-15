// Installation symbols in the style of IEC 60617 / SS-EN 60617 as used on Swedish installation drawings
// (simplified). Each symbol is drawn in a local frame in metres: the wall is the line y = 0, the room is
// towards +y; ceiling symbols are centred on (0, 0). All output is SVG markup (strings, no DOM).

const S = 0.16;            // symbol radius in metres
const W = 0.022;           // stroke width in metres

const line = (x1, y1, x2, y2, extra = '') => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"${extra}/>`;
const circle = (cx, cy, r, extra = '') => `<circle cx="${cx}" cy="${cy}" r="${r}"${extra}/>`;
const text = (x, y, s, size = 0.14, extra = '') => `<text x="${x}" y="${y}" font-size="${size}" text-anchor="middle" dominant-baseline="central" stroke="none" fill="currentColor"${extra}>${s}</text>`;
// a cup: half circle touching (0, d), open towards the room
const cup = (d, r = S) => `<path d="M ${-r} ${d + r} A ${r} ${r} 0 0 1 ${r} ${d + r}"/>`;

/** Outlet: a cup on a stem from the wall, closed by the earth line (Swedish wall outlets are earthed). */
function outlet({ sockets = 2, extra = '' } = {}) {
  const d = 0.06;
  let s = line(0, 0, 0, d) + cup(d) + line(-S, d + S, S, d + S);
  if (sockets > 1) s += text(0, d + S + 0.13, String(sockets), 0.13);
  return s + extra;
}

export const SYMBOLS = {
  outlet: (p) => outlet({ sockets: p.sockets ?? 2 }),
  outlet_switched: (p) => outlet({ sockets: p.sockets ?? 2, extra: line(-0.2, 0.42, 0.2, 0.18) }),
  outlet_ip44: (p) => outlet({ sockets: p.sockets ?? 2, extra: text(0, 0.62, 'IP44', 0.11) }),
  outlet_appliance: (p) => outlet({ sockets: 1, extra: text(0, 0.6, p.applianceShort ?? '', 0.12) }),
  fixed: (p) => `<rect x="-0.13" y="0.05" width="0.26" height="0.26"/>` + line(-0.13, 0.05, 0.13, 0.31) + line(0, 0, 0, 0.05) + text(0, 0.47, p.applianceShort ?? '', 0.12),
  hob: (p) => `<rect x="-0.16" y="0.05" width="0.32" height="0.26"/>` + text(0, 0.18, p.phaseMark ?? '3~', 0.13) + line(0, 0, 0, 0.05),
  // safety switch (säkerhetsbrytare) of an outdoor unit: a box with a switch blade, the unit's code below
  isolator: (p) => `<rect x="-0.17" y="0.04" width="0.34" height="0.3" fill="white"/>` + line(-0.1, 0.27, 0.1, 0.1) + circle(-0.1, 0.27, 0.025, ' fill="currentColor"') + line(0, 0, 0, 0.04) + text(0, 0.48, p.applianceShort ?? 'VP', 0.11),
  cee: () => outlet({ sockets: 1, extra: text(0, 0.62, '16A 3~', 0.1) }),
  ev: () => `<rect x="-0.2" y="0.03" width="0.4" height="0.3" fill="white"/>` + text(0, 0.18, 'EV', 0.14),
  ceiling: () => circle(0, 0, S) + line(-S * 0.7, -S * 0.7, S * 0.7, S * 0.7) + line(-S * 0.7, S * 0.7, S * 0.7, -S * 0.7),
  wall_light: () => line(0, 0, 0, 0.08) + circle(0, 0.08 + S * 0.85, S * 0.85) + line(-S * 0.6, 0.08 + S * 0.25, S * 0.6, 0.08 + S * 1.45) + line(-S * 0.6, 0.08 + S * 1.45, S * 0.6, 0.08 + S * 0.25),
  switch: () => circle(0, 0.12, 0.07, ' fill="currentColor"') + line(0, 0.12, 0.17, 0.32) + line(0.17, 0.32, 0.25, 0.27),
  switch2: () => circle(0, 0.12, 0.07, ' fill="currentColor"') + line(0, 0.12, 0.17, 0.32) + line(0.17, 0.32, 0.25, 0.27) + line(0, 0.12, -0.17, -0.08 + 0.24) + line(-0.17, 0.16, -0.25, 0.11),
  dimmer: () => circle(0, 0.12, 0.07, ' fill="currentColor"') + line(0, 0.12, 0.17, 0.32) + line(0.17, 0.32, 0.25, 0.27) + `<path d="M -0.2 0.36 L 0.06 0.36 L -0.07 0.28 Z" fill="currentColor"/>`,
  data: (p) => `<path d="M -0.15 0.04 L 0.15 0.04 L 0 0.3 Z"/>` + text(0, 0.45, p.ports ? `${p.ports}×` : 'D', 0.11),
  tv: () => `<path d="M -0.15 0.04 L 0.15 0.04 L 0 0.3 Z"/>` + text(0, 0.45, 'TV', 0.11),
  ap: () => circle(0, 0, S) + text(0, 0, 'AP', 0.12),
  doorbell: () => circle(0, 0.16, 0.1) + circle(0, 0.16, 0.03, ' fill="currentColor"') + line(0, 0, 0, 0.06),
  alarm: () => `<rect x="-0.13" y="0.04" width="0.26" height="0.22"/>` + text(0, 0.15, 'L', 0.12),
  fibre: () => `<path d="M -0.15 0.04 L 0.15 0.04 L 0 0.3 Z"/>` + text(0, 0.45, 'FIB', 0.1),
  smoke: () => circle(0, 0, S) + circle(0, 0, 0.04, ' fill="currentColor"') + text(0, S + 0.12, 'B', 0.11),
  meter: () => `<rect x="-0.25" y="-0.06" width="0.5" height="0.28" fill="white"/>` + text(0, 0.08, 'kWh', 0.12),
  panel_main: () => `<rect x="-0.35" y="0" width="0.7" height="0.22" fill="white"/><path d="M -0.35 0 L 0.35 0 L 0.35 0.22 Z" fill="currentColor"/>`,
  panel_sub: () => `<rect x="-0.3" y="0" width="0.6" height="0.2" fill="white"/><path d="M -0.3 0 L 0.3 0 L 0.3 0.2 Z" fill="currentColor"/>` + line(-0.3, 0.2, 0.3, 0),
  panel_media: () => `<rect x="-0.3" y="0" width="0.6" height="0.2" fill="white"/>` + text(0, 0.1, 'IT', 0.12),
};

/** SVG for one point (or panel) at its position and angle. */
export function pointSymbol(p, symKey, { label = '', cls = '', attrs = '' } = {}) {
  const fn = SYMBOLS[symKey] ?? SYMBOLS.outlet;
  const wall = p.h != null || symKey.startsWith('panel');
  // the symbol frame: y towards the room (angle = direction into the room, in degrees, y down)
  const rot = wall ? (p.angle ?? 0) - 90 : 0;
  const lab = label
    ? `<text class="lab" x="${(p.x + (wall ? Math.cos(((p.angle ?? 0) * Math.PI) / 180) * 0.75 : 0.28)).toFixed(3)}" y="${(p.y + (wall ? Math.sin(((p.angle ?? 0) * Math.PI) / 180) * 0.75 : -0.24)).toFixed(3)}" font-size="0.15" text-anchor="middle" dominant-baseline="central" stroke="none">${label}</text>`
    : '';
  return `<g class="sym ${cls}" ${attrs}><g transform="translate(${p.x.toFixed(3)} ${p.y.toFixed(3)}) rotate(${rot})" fill="none" stroke="currentColor" stroke-width="${W}">${fn(p)}</g>${lab}</g>`;
}

/** Legend entries: [symbol key, label, sample point props]. */
export const LEGEND = [
  ['outlet', 'Earthed double outlet', { sockets: 2 }],
  ['outlet', 'Earthed single outlet', { sockets: 1 }],
  ['outlet_switched', 'Window outlet (switched)', {}],
  ['outlet_ip44', 'Outdoor outlet IP44', {}],
  ['outlet_appliance', 'Appliance outlet', {}],
  ['fixed', 'Fixed connection', {}],
  ['hob', 'Hob connection', {}],
  ['isolator', 'Safety switch (outdoor unit)', {}],
  ['ceiling', 'Ceiling point (DCL)', {}],
  ['wall_light', 'Wall light point', {}],
  ['switch', 'Switch', {}],
  ['switch2', 'Two-way switch', {}],
  ['dimmer', 'Dimmer', {}],
  ['data', 'Data outlet RJ45', { ports: 2 }],
  ['tv', 'TV / antenna outlet', {}],
  ['ap', 'Wi-Fi access point', {}],
  ['smoke', 'Smoke alarm', {}],
  ['doorbell', 'Doorbell push button', {}],
  ['alarm', 'Alarm point (empty conduit)', {}],
  ['fibre', 'Fibre entry', {}],
  ['ev', 'EV charger', {}],
  ['meter', 'Meter cabinet', {}],
  ['panel_main', 'Consumer unit', {}],
  ['panel_sub', 'Sub-panel', {}],
  ['panel_media', 'Media cabinet', {}],
  ['status_existing', 'Existing, kept (befintlig)', {}],
  ['status_remove', 'To be removed (rivs)', {}],
];

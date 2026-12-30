// Installation symbols based on IEC 60617 / SS-EN 60617, checked against public charts and a Swedish textbook (verify: the
// paid standard itself was not read; docs/swedish-standards.md § 7 lists the sources and the symbols of the app's own). Each symbol is drawn in a local frame in metres: the wall is the line y = 0, the room is
// towards +y; ceiling symbols are centred on (0, 0). All output is SVG markup (strings, no DOM).

const S = 0.16;            // symbol radius in metres
const W = 0.022;           // stroke width in metres

const line = (x1, y1, x2, y2, extra = '') => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"${extra}/>`;
const circle = (cx, cy, r, extra = '') => `<circle cx="${cx}" cy="${cy}" r="${r}"${extra}/>`;
// data-up: pointSymbol turns the text back, so it reads upright on every wall
const text = (x, y, s, size = 0.14, extra = '') => `<text data-up="${x} ${y}" x="${x}" y="${y}" font-size="${size}" text-anchor="middle" dominant-baseline="central" stroke="none" fill="currentColor"${extra}>${s}</text>`;
// a cup: half circle touching (0, d), open towards the room
const cup = (d, r = S) => `<path d="M ${-r} ${d + r} A ${r} ${r} 0 0 1 ${r} ${d + r}"/>`;

/**
 * Outlet: a cup on a stem from the wall, open towards the room; the bar across its top is the protective contact. More
 * than one socket: a stroke through the stem with the number beside it. side: where the number stands (1 right, −1 left).
 */
function outlet({ sockets = 2, extra = '', side = 1 } = {}) {
  const d = 0.13;
  let s = line(0, 0, 0, d) + cup(d) + line(-S, d, S, d);
  if (sockets > 1) s += line(-0.05 * side, 0.095, 0.05 * side, 0.035) + text(0.12 * side, 0.06, String(sockets), 0.12);
  return s + extra;
}

/** A switch arm from the edge of the circle at (0, y), with its hook; way −1: the opposite direction. */
const arm = (y, way = 1) => { const q = (x, dy) => [+(x * way).toFixed(3), +(y + dy * way).toFixed(3)]; return line(...q(0.038, 0.046), ...q(0.15, 0.18)) + line(...q(0.15, 0.18), ...q(0.211, 0.129)); };
/** Telecommunication outlet: a square-cornered cup on a stem, its use written below. */
const telecom = (s) => line(0, 0, 0, 0.06) + '<path d="M -0.14 0.2 L -0.14 0.06 L 0.14 0.06 L 0.14 0.2"/>' + text(0, 0.29, s, 0.11);

/** What stands at a data outlet. */
export const dataText = (p) => (p.ports ? `${p.ports}×RJ` : 'RJ');

/** A switch with a relay or dimmer that listens to an app: two arcs, as on a radio. */
const waves = (p, y) => (p.smart ? `<path d="M -0.1 ${y - 0.05} A 0.07 0.07 0 0 0 -0.1 ${y + 0.05}"/><path d="M -0.14 ${y - 0.09} A 0.13 0.13 0 0 0 -0.14 ${y + 0.09}"/>` : '');

export const SYMBOLS = {
  outlet: (p) => outlet({ sockets: p.sockets ?? 2 }),
  outlet_switched: (p) => outlet({ sockets: p.sockets ?? 2, side: -1, extra: line(0, 0.13, 0.13, 0.03) + line(0.13, 0.03, 0.18, 0.08) }),
  outlet_ip44: (p) => outlet({ sockets: p.sockets ?? 2, extra: text(0, 0.36, 'IP44', 0.11) }),
  outlet_appliance: (p) => outlet({ sockets: 1, extra: text(0, 0.36, p.applianceShort ?? '', 0.12) }),
  fixed: (p) => `<rect x="-0.13" y="0.05" width="0.26" height="0.26"/>` + line(-0.13, 0.05, 0.13, 0.31) + line(0, 0, 0, 0.05) + text(0, 0.4, p.applianceShort ?? '', 0.12),
  hob: (p) => `<rect x="-0.16" y="0.05" width="0.32" height="0.26"/>` + text(0, 0.18, p.phaseMark ?? '3~', 0.13) + line(0, 0, 0, 0.05),
  // safety switch (säkerhetsbrytare) of an outdoor unit: a box with a switch blade, the unit's code below
  isolator: (p) => `<rect x="-0.17" y="0.04" width="0.34" height="0.3" fill="white"/>` + line(-0.1, 0.27, 0.1, 0.1) + circle(-0.1, 0.27, 0.025, ' fill="currentColor"') + line(0, 0, 0, 0.04) + text(0, 0.42, p.applianceShort ?? 'VP', 0.11),
  cee: () => outlet({ sockets: 1, extra: text(0, 0.36, '16A 3~', 0.1) }),
  ev: () => `<rect x="-0.2" y="0.03" width="0.4" height="0.3" fill="white"/>` + text(0, 0.18, 'EV', 0.14),
  // lighting outlets: a cross; the lamp itself (a cross in a circle) is not part of the installation
  ceiling: () => line(-S * 0.7, -S * 0.7, S * 0.7, S * 0.7) + line(-S * 0.7, S * 0.7, S * 0.7, -S * 0.7),
  wall_light: () => line(-0.13, 0.01, 0.13, 0.01) + line(-0.11, 0.01, 0.11, 0.23) + line(-0.11, 0.23, 0.11, 0.01),
  switch: (p) => circle(0, 0.12, 0.06) + arm(0.12) + waves(p, 0.12),
  // two-way: two arms in opposite directions (two arms on the same side would be a two-circuit switch)
  switch_smart: () => SYMBOLS.switch({ smart: true }),
  switch2: (p) => circle(0, 0.2, 0.06) + arm(0.2) + arm(0.2, -1) + waves(p, 0.2),
  dimmer: () => circle(0, 0.12, 0.06) + line(0.038, 0.166, 0.15, 0.3) + '<path d="M 0 0.32 L 0.17 0.34 L 0.17 0.24 Z"/>',
  // the app's own: a sensor with its field of view, a thermostat, a motor, a switch with up and down
  motion: () => '<path d="M -0.1 0 A 0.1 0.1 0 0 0 0.1 0 Z" fill="currentColor"/>' + line(-0.06, 0.13, -0.16, 0.3) + line(0, 0.14, 0, 0.33) + line(0.06, 0.13, 0.16, 0.3),
  thermostat: () => `<rect x="-0.12" y="0.03" width="0.24" height="0.24"/>` + text(0, 0.15, '°C', 0.13),
  blind: () => line(0, 0, 0, 0.03) + circle(0, 0.16, 0.13) + text(0, 0.16, 'M', 0.14),
  blind_switch: () => circle(0, 0.12, 0.06) + line(-0.12, 0.05, -0.12, 0.27) + '<path d="M -0.16 0.2 L -0.12 0.27 L -0.08 0.2"/>' + line(0.12, 0.05, 0.12, 0.27) + '<path d="M 0.08 0.12 L 0.12 0.05 L 0.16 0.12"/>',
  data: (p) => telecom(p.bare ? '' : dataText(p)),
  tv: () => telecom('TV'),
  ap: () => circle(0, 0, S) + text(0, 0, 'AP', 0.12),
  doorbell: () => circle(0, 0.16, 0.1) + circle(0, 0.16, 0.05) + line(0, 0, 0, 0.06),
  alarm: () => `<rect x="-0.13" y="0.04" width="0.26" height="0.22"/>` + text(0, 0.15, 'L', 0.12),
  fibre: () => telecom('FIB'),
  smoke: () => circle(0, 0, S) + circle(0, 0, 0.04, ' fill="currentColor"') + text(0, S + 0.12, 'B', 0.11),
  meter: () => `<rect x="-0.25" y="-0.06" width="0.5" height="0.28" fill="white"/>` + text(0, 0.08, 'kWh', 0.12),
  panel_main: () => `<rect x="-0.35" y="0" width="0.7" height="0.22" fill="white"/><path d="M -0.35 0 L 0.35 0 L 0.35 0.22 Z" fill="currentColor"/>`,
  panel_sub: () => `<rect x="-0.3" y="0" width="0.6" height="0.2" fill="white"/><path d="M -0.3 0 L 0.3 0 L 0.3 0.2 Z" fill="currentColor"/>` + line(-0.3, 0.2, 0.3, 0),
  panel_media: () => `<rect x="-0.3" y="0" width="0.6" height="0.2" fill="white"/>` + text(0, 0.1, 'IT', 0.12),
};

/** Distance of the group number from the wall, in metres. */
export const LABEL_AT = 0.65;

/** SVG for one point (or panel) at its position and angle. */
export function pointSymbol(p, symKey, { label = '', note = '', cls = '', attrs = '', at = null } = {}) {
  const fn = SYMBOLS[symKey] ?? SYMBOLS.outlet;
  const wall = p.h != null || symKey.startsWith('panel');
  // the symbol frame: y towards the room (angle = direction into the room, in degrees, y down)
  const rot = wall ? (p.angle ?? 0) - 90 : 0;
  const lx = at ? at.x : p.x + (wall ? Math.cos(((p.angle ?? 0) * Math.PI) / 180) * LABEL_AT : 0.28), ly = at ? at.y : p.y + (wall ? Math.sin(((p.angle ?? 0) * Math.PI) / 180) * LABEL_AT : -0.24);
  // the note (a height that differs from the legend) under the group number
  const under = note ? `<text class="lab note" x="${lx.toFixed(3)}" y="${(ly + 0.15).toFixed(3)}" font-size="0.12" text-anchor="middle" dominant-baseline="central" stroke="none">${note}</text>` : '';
  const lab = label
    ? `<text class="lab" x="${lx.toFixed(3)}" y="${ly.toFixed(3)}" font-size="0.15" text-anchor="middle" dominant-baseline="central" stroke="none">${label}</text>`
    : '';
  return `<g class="sym ${cls}" ${attrs}><g transform="translate(${p.x.toFixed(3)} ${p.y.toFixed(3)}) rotate(${rot})" fill="none" stroke="currentColor" stroke-width="${W}">${fn(p).replace(/data-up="(\S+) (\S+)"/g, rot ? `transform="rotate(${-rot} $1 $2)"` : '')}</g>${lab}${under}</g>`;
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
  ['switch_smart', 'Switch with a smart relay', { smart: true }],
  ['motion', 'Motion sensor', {}],
  ['thermostat', 'Thermostat', {}],
  ['blind', 'Motor of a blind or awning', {}],
  ['blind_switch', 'Switch up/down', {}],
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

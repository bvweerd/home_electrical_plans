// The project model: a plain JSON document (save, load, share). Units: metres.
//
// project
//   settings   house type, supply, construction, wiring method, options
//   buildings[] { id, name, kind, offset, floors[] }
//     floors[] { id, name, level, ceiling, background, walls[], openings[], rooms[], fixtures[], points[], panels[],
//                removed[] (deleted suggestions, see removed.js) }
//   overrides  per circuit key: protection/cable chosen by the user
//   measurements { by, date, instrument, list[] }: the test protocol, see analysis/measure.js
//   details    { address, property, client, designer, company, person, registration }: free text, left out of share links
//   north      direction of north on the plan, degrees clockwise from up; absent = not known, no arrow on the drawings
//
// Every object made by the suggestion engine has origin 'rule:<id>'. A user edit sets pinned: true;
// a new suggestion run only replaces objects that are not pinned.

import { sanitize, KINDS } from './sanitize.js';

export const VERSION = 1;

export const CONSTRUCTION = {
  timber: { label: 'Timber frame (regelstomme)', box: 'box_hollow_wall', outerBox: 'box_airtight', conduit: true },
  masonry: { label: 'Masonry / aerated concrete (chased)', box: 'box_flush', outerBox: 'box_flush', conduit: true, chase: true },
  concrete: { label: 'Concrete (cast-in boxes)', box: 'box_cast_in', outerBox: 'box_cast_in', conduit: true, castIn: true },
  surface: { label: 'Surface-mounted (renovation)', box: 'box_surface', outerBox: 'box_surface', conduit: false },
};

export const WIRING = {
  loop: 'Loop box to box (genomgående)',
  junction: 'Junction box per room (kopplingsdosa)',
};

export function defaultSettings() {
  return {
    houseType: 'villa',          // villa | fritidshus | renovation
    mainFuse: 20,                // A per phase
    phases: 3,
    earthing: 'TN-C-S',
    zsSupply: null,              // loop impedance at the main panel from the grid operator (Ω); null = rules default
    pvKw: 0,
    batteryKwh: 0,
    batteryKw: 0,
    installMethod: 'auto',       // reference method of the cables: auto (from the construction) | A1 | B1 | B2 | C
    bundled: 0,                  // groups bunched together near the panel; 0 = estimate from the routes
    construction: 'timber',      // see CONSTRUCTION
    wiring: 'loop',              // see WIRING
    ceilingHeight: 2.4,
    rcdStrategy: 'grouped',      // grouped (2+ RCDs) | rcbo (RCBO per circuit)
    windowControl: 'switch',     // switch (at the entrance) | timer (in the panel) | smart (relay) | none
    outletBelowSwitch: 'kitchen_hall', // none | kitchen_hall | all
    smokeWired: false,           // battery smoke alarms by default
    data: true,                  // Ethernet
    accessPoints: true,
    stores: ['bauhaus', 'hornbach', 'byggmax', 'jula', 'kjell'],
    ev: false,                   // suggest an EV charger (garage façade or beside the entrance)
    evLoadBalancing: true,
    ventilation: 'room',         // room: an extract fan in every wet room | central: FTX or exhaust air unit for the house
    afdd: false,                 // arc-fault detection for the groups with bedrooms
    lightningRod: false,         // external lightning protection (åskledare) on the house
    overheadSupply: false,       // the supply comes in on an overhead line
    heating: 'other',            // other: heat pump, district heating, boiler | electric: radiators or floor heating per room
    insulation: 'newer',         // for the heating need per m²: new | newer | older
    pvSeries: 0,                 // solar DC side: panels in series per string, open-circuit voltage per panel (V),
    pvVoc: 0, pvMaxV: 0, pvDcM: 0, // highest DC voltage of the inverter (V), length of the DC cable (m); 0 = not known
    existingRcd: 'unknown',      // existing installation: its groups are behind an RCD: unknown | yes | no
    existingEarth: 'unknown',    // and its outlets are earthed: unknown | yes | no
    heatPump: 'air_air',         // outdoor unit on the façade: air_air | air_water | none
  };
}

let counter = 0;
export function uid(prefix = 'o') {
  counter = (counter + 1) % 1e6;
  return `${prefix}${Date.now().toString(36).slice(-4)}${counter.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}

export function newFloor(name = 'Ground floor', level = 0) {
  return {
    id: uid('f'), name, level, ceiling: null,
    background: null,           // { src, x, y, scale (px per m), opacity, w, h }
    walls: [], openings: [], rooms: [], fixtures: [], points: [], panels: [],
  };
}

export function newBuilding(name = 'House', kind = 'main', offset = { x: 0, y: 0 }) {
  return { id: uid('b'), name, kind, offset, floors: [newFloor()] };
}

export function newProject(name = 'New project') {
  return { version: VERSION, name, settings: defaultSettings(), buildings: [newBuilding()], overrides: {} };
}

/** Clean a project from outside (see sanitize.js) and fill missing fields (older files, hand-written JSON). */
export function normalise(input) {
  const p = /** @type {any} */ (sanitize(input, defaultSettings()));
  p.version ??= VERSION;
  p.name ??= 'Project';
  p.settings = { ...defaultSettings(), ...p.settings };
  if (!p.buildings?.length) p.buildings = [newBuilding()];
  for (const b of p.buildings) {
    b.id ??= uid('b'); b.kind ??= 'main'; if (!b.floors.length) b.floors = [newFloor()];
    for (const f of b.floors) {
      f.id ??= uid('f'); f.level ??= 0;
      for (const k of KINDS) for (const o of f[k]) o.id ??= uid(k[0]);
    }
  }
  return p;
}

/** Everything in a project that holds an embedded picture ({ src }): the backgrounds and the photos at the objects. */
export function pictures(project) {
  const out = [];
  for (const { floor } of floorsOf(project)) {
    if (floor.background) out.push(floor.background);
    for (const k of KINDS) for (const o of floor[k] ?? []) out.push(...(Array.isArray(o.photos) ? o.photos : []));
  }
  return out;
}

/** The project as a share link carries it: without embedded images and personal data (address, names). */
export function forLink(project) {
  const p = clone(project);
  delete p.details;
  if (p.measurements) for (const m of [p.measurements, ...(p.measurements.list ?? [])]) delete m.by;
  for (const { floor } of floorsOf(p)) if (floor.background?.src?.startsWith('data:')) floor.background.src = null;
  for (const { floor } of floorsOf(p)) for (const k of KINDS) for (const o of floor[k] ?? []) delete o.photos;
  return p;
}

export const clone = (o) => JSON.parse(JSON.stringify(o));

/** Iterate all floors with their building. */
export function* floorsOf(project) {
  for (const b of project.buildings) for (const f of b.floors) yield { building: b, floor: f };
}

export function findById(project, id) {
  for (const { building, floor } of floorsOf(project)) {
    for (const k of KINDS) {
      const o = floor[k].find((x) => x.id === id);
      if (o) return { building, floor, kind: k, obj: o };
    }
  }
  return null;
}

export function removeById(project, id) {
  for (const { floor } of floorsOf(project)) {
    for (const k of KINDS) {
      const i = floor[k].findIndex((x) => x.id === id);
      if (i >= 0) {
        floor[k].splice(i, 1);
        if (k === 'walls') floor.openings = floor.openings.filter((o) => o.wallId !== id);
        if (k === 'points' || k === 'fixtures') for (const p of floor.points) if (p.controls) p.controls = p.controls.filter((c) => c !== id);
        return true;
      }
    }
  }
  return false;
}

/** Ceiling height of a floor. */
export const ceilingOf = (project, floor) => floor.ceiling ?? project.settings.ceilingHeight;

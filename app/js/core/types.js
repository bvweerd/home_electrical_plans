// What the objects in a plan are: room types, point types (electrical connection points), fixtures
// (furniture and appliances that drive the electrics) and appliance loads. English labels are the
// translation keys (see core/i18n.js).

export const ROOM_TYPES = {
  living: 'Living room',
  bedroom: 'Bedroom',
  kitchen: 'Kitchen',
  dining: 'Dining room',
  hall: 'Hall',
  entrance: 'Entrance',
  wc: 'WC',
  bathroom: 'Bathroom',
  bathroom_laundry: 'Bathroom + laundry',
  laundry: 'Laundry',
  office: 'Office',
  storage: 'Storage',
  technical: 'Technical room',
  stairs: 'Stairs',
  garage: 'Garage',
  outbuilding: 'Outbuilding',
  sauna: 'Sauna',
  outdoor: 'Outdoor',
};

export const WET_ROOMS = new Set(['bathroom', 'bathroom_laundry', 'wc', 'laundry', 'sauna']);
export const LIVING_ROOMS = new Set(['living', 'bedroom', 'kitchen', 'dining', 'office']);

/**
 * Point types. mount: wall | ceiling. h: default height (m, centre of the box). load: estimated W for circuit
 * planning. box: how many wall boxes it occupies. sym: symbol key (output/symbols.js).
 */
export const POINT_TYPES = {
  outlet: { label: 'Outlet', mount: 'wall', h: 0.25, load: 150, sym: 'outlet', sockets: 2 },
  window_outlet: { label: 'Window outlet (switched)', mount: 'wall', h: 0.8, load: 60, sym: 'outlet_switched', sockets: 2 },
  worktop_outlet: { label: 'Worktop outlet', mount: 'wall', h: 1.15, load: 400, sym: 'outlet', sockets: 2 },
  outdoor_outlet: { label: 'Outdoor outlet IP44', mount: 'wall', h: 1.0, load: 300, sym: 'outlet_ip44', sockets: 2, outdoor: true },
  appliance: { label: 'Appliance outlet', mount: 'wall', h: 0.3, load: 0, sym: 'outlet_appliance', sockets: 1 },
  fixed: { label: 'Fixed connection', mount: 'wall', h: 0.5, load: 0, sym: 'fixed' },
  hob: { label: 'Hob connection', mount: 'wall', h: 0.3, load: 0, sym: 'hob' },
  cee: { label: 'Three-phase outlet 16 A (CEE)', mount: 'wall', h: 1.2, load: 0, sym: 'cee' },
  ev_charger: { label: 'EV charger', mount: 'wall', h: 1.2, load: 0, sym: 'ev', outdoor: true },
  heat_pump_out: { label: 'Heat pump outdoor unit (safety switch)', mount: 'wall', h: 1.0, load: 0, sym: 'isolator', outdoor: true },
  ceiling: { label: 'Ceiling point', mount: 'ceiling', load: 60, sym: 'ceiling' },
  wall_light: { label: 'Wall light point', mount: 'wall', h: 2.0, load: 40, sym: 'wall_light' },
  outdoor_light: { label: 'Outdoor light', mount: 'wall', h: 2.0, load: 40, sym: 'wall_light', outdoor: true },
  under_cabinet: { label: 'Under-cabinet lighting', mount: 'wall', h: 1.45, load: 30, sym: 'wall_light' },
  switch: { label: 'Switch', mount: 'wall', h: 1.0, load: 0, sym: 'switch' },
  switch2: { label: 'Two-way switch', mount: 'wall', h: 1.0, load: 0, sym: 'switch2' },
  dimmer: { label: 'Dimmer', mount: 'wall', h: 1.0, load: 0, sym: 'dimmer' },
  motion: { label: 'Motion sensor (switches the light)', mount: 'wall', h: 1.0, load: 0, sym: 'motion' },
  thermostat: { label: 'Thermostat for floor heating', mount: 'wall', h: 1.0, load: 0, sym: 'thermostat' },
  blind: { label: 'Motor of a blind, awning or screen', mount: 'wall', h: 2.2, load: 150, sym: 'blind' },
  blind_switch: { label: 'Switch up/down for a blind', mount: 'wall', h: 1.0, load: 0, sym: 'blind_switch' },
  data: { label: 'Data outlet (RJ45)', mount: 'wall', h: 0.25, load: 0, sym: 'data', ports: 2, lowVoltage: true },
  ap: { label: 'Wi-Fi access point (PoE)', mount: 'ceiling', load: 0, sym: 'ap', ports: 1, lowVoltage: true },
  tv: { label: 'TV / antenna outlet', mount: 'wall', h: 0.25, load: 0, sym: 'tv', lowVoltage: true },
  doorbell: { label: 'Doorbell push button', mount: 'wall', h: 1.2, load: 0, sym: 'doorbell', lowVoltage: true, ports: 0 },
  alarm: { label: 'Alarm point (sensor or keypad, empty conduit)', mount: 'wall', h: 2.1, load: 0, sym: 'alarm', lowVoltage: true, ports: 0 },
  fibre: { label: 'Fibre entry (empty conduit to the media cabinet)', mount: 'wall', h: 0.3, load: 0, sym: 'fibre', lowVoltage: true, ports: 0 },
  smoke: { label: 'Smoke alarm', mount: 'ceiling', load: 5, sym: 'smoke' },
  meter: { label: 'Meter cabinet', mount: 'wall', h: 1.5, load: 0, sym: 'meter', outdoor: true },
};

export const SWITCHES = ['switch', 'switch2', 'dimmer', 'motion', 'blind_switch'];
export const isSwitch = (t) => SWITCHES.includes(t);
/** A switch of type sw can work a point of type t: an up/down switch works motors, the others light and window outlets. */
export const canSwitch = (sw, t) => (sw === 'blind_switch' ? t === 'blind' : isLight(t) || t === 'window_outlet');
export const isSwitched = (t) => isLight(t) || t === 'window_outlet' || t === 'blind';
export const isLight = (t) => ['ceiling', 'wall_light', 'outdoor_light', 'under_cabinet'].includes(t);
export const isLowVoltage = (t) => !!POINT_TYPES[t]?.lowVoltage;

/**
 * Appliances behind appliance/fixed/hob/cee/ev points. W = rated power, phases, dedicated circuit,
 * protection A, cable, diversity (share of rated power at the same time, for the main fuse estimate).
 */
// heating: on at the same time on a cold day, so the load estimate counts it without the simultaneity factor
// uses: 2: on a 3-phase connection the appliance itself takes two phases and neutral (2N~, 2 × 16 A)
export const APPLIANCES = {
  fridge: { label: 'Fridge', W: 150, phases: 1, dedicated: true, prot: 10, cable: '3G1.5', diversity: 1, h: 2.2 },
  freezer: { label: 'Freezer', W: 150, phases: 1, dedicated: true, prot: 10, cable: '3G1.5', diversity: 1, h: 2.2 },
  fridge_freezer: { label: 'Fridge/freezer', W: 250, phases: 1, dedicated: true, prot: 10, cable: '3G1.5', diversity: 1, h: 2.2 },
  dishwasher: { label: 'Dishwasher', W: 2000, phases: 1, dedicated: true, prot: 10, cable: '3G1.5', diversity: 0.5, h: 0.3 },
  oven: { label: 'Oven', W: 3500, phases: 1, dedicated: true, prot: 16, cable: '3G2.5', diversity: 0.5, h: 0.75 },
  microwave: { label: 'Microwave', W: 1200, phases: 1, dedicated: true, prot: 10, cable: '3G1.5', diversity: 0.3, h: 1.6 },
  hood: { label: 'Cooker hood', W: 250, phases: 1, dedicated: false, prot: 10, cable: '3G1.5', diversity: 0.5, h: 2.2, fixed: true },
  hob: { label: 'Hob', W: 7360, phases: 3, uses: 2, dedicated: true, prot: 16, cable: '5G2.5', diversity: 0.5, single: { W: 4600, prot: 20, cable: '3G6' } },
  washing_machine: { label: 'Washing machine', W: 2000, phases: 1, dedicated: true, prot: 10, cable: '3G1.5', diversity: 0.5, h: 1.2 },
  tumble_dryer: { label: 'Tumble dryer', W: 2500, phases: 1, dedicated: true, prot: 16, cable: '3G2.5', diversity: 0.5, h: 1.2 },
  water_heater: { label: 'Water heater', W: 3000, phases: 3, dedicated: true, prot: 10, cable: '5G1.5', diversity: 1, h: 1.5, fixed: true, single: { W: 3000, prot: 16, cable: '3G2.5' } },
  heat_pump: { label: 'Heat pump', heating: true, W: 3000, phases: 3, dedicated: true, prot: 16, cable: '5G2.5', diversity: 1, h: 1.5, fixed: true, single: { W: 3000, prot: 16, cable: '3G2.5' } },
  // outdoor units on the façade, behind a lockable safety switch (säkerhetsbrytare) beside the unit
  heat_pump_air_air: { label: 'Air-to-air heat pump / air conditioner', heating: true, W: 1800, phases: 1, dedicated: true, prot: 16, cable: '3G2.5', diversity: 1, h: 1.0, isolator: true },
  heat_pump_air_water: { label: 'Air-to-water heat pump', heating: true, W: 5000, phases: 3, dedicated: true, prot: 16, cable: '5G2.5', diversity: 1, h: 1.0, isolator: true, single: { W: 3500, prot: 16, cable: '3G2.5' } },
  floor_heating: { label: 'Floor heating', heating: true, W: 800, phases: 1, dedicated: false, prot: 10, cable: '3G1.5', diversity: 0.7, h: 1.0, fixed: true },
  // heating and ventilation of the house: the watts of a point (load) count before these (a house design sends them)
  radiator: { label: 'Electric radiator', heating: true, W: 1000, phases: 1, dedicated: false, prot: 10, cable: '3G1.5', diversity: 1, h: 0.25, fixed: true },
  towel_radiator: { label: 'Towel radiator', heating: true, W: 300, phases: 1, dedicated: false, prot: 10, cable: '3G1.5', diversity: 1, h: 0.5, fixed: true },
  ftx: { label: 'Ventilation unit with heat recovery (FTX)', W: 170, phases: 1, dedicated: true, prot: 10, cable: '3G1.5', diversity: 1, h: 1.8, fixed: true },
  fan: { label: 'Extract fan', W: 30, phases: 1, dedicated: false, prot: 10, cable: '3G1.5', diversity: 1, h: 2.1, fixed: true },
  sauna: { label: 'Sauna heater', W: 6000, phases: 3, dedicated: true, prot: 16, cable: '5G2.5', diversity: 1, h: 0.5, fixed: true, single: { W: 3600, prot: 16, cable: '3G2.5' } },
  media: { label: 'Media cabinet', W: 100, phases: 1, dedicated: true, prot: 10, cable: '3G1.5', diversity: 1, h: 0.3 },
  ev: { label: 'EV charger 11 kW', W: 11000, phases: 3, dedicated: true, prot: 16, cable: '5G6', diversity: 1, rcd: 'B/A+6mA DC', single: { label: 'EV charger 3.7 kW', W: 3680, prot: 16, cable: '3G6' } },
  // generation and storage: rated output; W is what the circuit carries, diversity 0 = not counted as load
  pv_inverter: { label: 'Solar PV inverter', W: 10000, phases: 3, dedicated: true, prot: 16, cable: '5G2.5', diversity: 0, h: 1.5, fixed: true, single: { W: 3680, prot: 16, cable: '3G2.5' } },
  battery: { label: 'Home battery', W: 5000, phases: 3, dedicated: true, prot: 16, cable: '5G2.5', diversity: 0, h: 1.0, fixed: true, single: { W: 3680, prot: 16, cable: '3G2.5' } },
  cee: { label: 'Three-phase outlet', W: 3000, phases: 3, dedicated: true, prot: 16, cable: '5G2.5', diversity: 0.3 },
};

/**
 * The appliance as it is connected on a supply with `phases` phases: 3-phase appliances get their
 * single-phase variant (practice: hob 1 × 20 A, EV charger 3.7 kW). null when it cannot run on one phase.
 */
export function applianceFor(key, phases = 3) {
  const a = APPLIANCES[key];
  if (!a) return null;
  if (phases !== 1 || a.phases !== 3) return a;
  return a.single ? { ...a, ...a.single, phases: 1 } : null;
}

/** Fixtures: what is drawn on the plan. w × d in metres; appliance = the appliance it stands for. */
export const FIXTURE_TYPES = {
  bed_double: { label: 'Double bed', w: 1.6, d: 2.0 },
  bed_single: { label: 'Single bed', w: 0.9, d: 2.0 },
  sofa: { label: 'Sofa', w: 2.2, d: 0.9 },
  tv: { label: 'TV place', w: 1.6, d: 0.45 },
  desk: { label: 'Desk', w: 1.4, d: 0.7 },
  table: { label: 'Dining table', w: 1.8, d: 0.9 },
  worktop: { label: 'Worktop', w: 2.4, d: 0.6 },
  island: { label: 'Kitchen island', w: 1.8, d: 0.9 },
  sink: { label: 'Sink', w: 0.8, d: 0.6 },
  hob: { label: 'Hob', w: 0.6, d: 0.6, appliance: 'hob' },
  oven: { label: 'Oven', w: 0.6, d: 0.6, appliance: 'oven' },
  microwave: { label: 'Microwave', w: 0.6, d: 0.4, appliance: 'microwave' },
  hood: { label: 'Cooker hood', w: 0.6, d: 0.4, appliance: 'hood' },
  fridge: { label: 'Fridge', w: 0.6, d: 0.6, appliance: 'fridge' },
  freezer: { label: 'Freezer', w: 0.6, d: 0.6, appliance: 'freezer' },
  fridge_freezer: { label: 'Fridge/freezer', w: 0.6, d: 0.6, appliance: 'fridge_freezer' },
  dishwasher: { label: 'Dishwasher', w: 0.6, d: 0.6, appliance: 'dishwasher' },
  washing_machine: { label: 'Washing machine', w: 0.6, d: 0.6, appliance: 'washing_machine' },
  tumble_dryer: { label: 'Tumble dryer', w: 0.6, d: 0.6, appliance: 'tumble_dryer' },
  water_heater: { label: 'Water heater', w: 0.55, d: 0.55, appliance: 'water_heater' },
  heat_pump: { label: 'Heat pump', w: 0.6, d: 0.6, appliance: 'heat_pump' },
  shower: { label: 'Shower', w: 0.9, d: 0.9, wet: true },
  bath: { label: 'Bath', w: 1.7, d: 0.75, wet: true },
  washbasin: { label: 'Washbasin', w: 0.6, d: 0.45 },
  toilet: { label: 'Toilet', w: 0.4, d: 0.65 },
  wood_stove: { label: 'Wood stove', w: 0.6, d: 0.6, hot: true },
  stairs: { label: 'Stairs', w: 0.9, d: 2.6 },
  parking: { label: 'Parking space (EV)', w: 2.5, d: 5.0 },
};

/** Room types in which window outlets are suggested. */
export const WINDOW_OUTLET_ROOMS = new Set(['living', 'bedroom', 'kitchen', 'dining', 'office', 'hall', 'entrance']);

// Labour estimate from the counted materials: hours per kind of work, what a home owner may do before the
// electrician comes (diy), and a price with VAT and the ROT deduction. Norms in rules/labour.yaml (verify).
import { CONSTRUCTION } from '../core/model.js';

const DEVICES = /^(outlet_double|outlet_single|switch_|dimmer|motion_sensor|thermostat_|blind_switch|smart_relay|dcl_outlet|connection_box|tv_outlet|cee_outlet|smoke_alarm_230|doorbell_)/;
const MODULES = /^(mcb_|rcbo_|rcd_|spd_|timer_|contactor_)/;
const CABLE = /^(pre_wired_conduit|cable_ekk|cable_n1xv)/;

// renovation: only the new part of a group's conduit is chased
const newShare = (r) => (r.newLength != null && r.length > 0 ? r.newLength / r.length : 1);

export function labourEstimate(project, need, runs, plan, rules) {
  const L = rules.labour;
  if (!L) return null;
  const s = project.settings, cons = CONSTRUCTION[s.construction] ?? CONSTRUCTION.timber;
  const qty = {};
  const add = (k, n) => { if (n > 0) qty[k] = (qty[k] ?? 0) + n; };
  for (const [id, v] of Object.entries(need)) {
    const n = v.qty;
    if (id === 'box_junction') add('junction', n);
    else if (id.startsWith('box_')) add('box', n);
    else if (DEVICES.test(id)) add(id === 'smoke_alarm_230' ? 'smoke_230' : 'device', n);
    else if (MODULES.test(id)) add('module', n);
    else if (CABLE.test(id)) add('conduit_m', n);
    else if (id === 'conduit_empty_20') add('empty_m', n);
    else if (id === 'cable_cat6') add('data_m', n);
    else if (id === 'data_outlet_2rj45') add('data_point', n);
    else if (id === 'ev_charger') add('ev', n);
    else if (id === 'isolator_25a_ip65') add('isolator', n);
    else if (id === 'earth_clamp') add('bonding', n);
    else if (id === 'earth_rod') add('earth_rod', n);
    else if (id === 'outlet_outdoor_ip44') add('outdoor', n);
    else if (id === 'smoke_alarm') add('smoke', n);
    else if (id === 'consumer_unit') add('panel_main', n);
    else if (id === 'consumer_unit_small') add('panel_sub', n);
    else if (id.startsWith('cable_ground_')) add('ground_m', n);
    else if (id === 'warning_tape') add('trench_m', n);
  }
  if (cons.chase) add('chase_m', Math.ceil([...runs.circuits.values()].reduce((t, r) => t + r.segments.filter((x) => x.kind === 'wall').reduce((u, x) => u + x.length, 0) * newShare(r), 0)));
  add('test_group', plan.boards.reduce((t, b) => t + b.circuits.length, 0));
  add('docs', 1);
  const rows = [];
  let min = 0, diyMin = 0;
  for (const [k, n] of Object.entries(qty)) {
    const task = L.tasks[k];
    if (!task) continue;
    const per = task.min === 'box' ? (L.box_min[s.construction] ?? L.box_min.timber) : task.min;
    const m = per * n;
    rows.push({ key: k, label: task.label, qty: n, per, hours: Math.round(m / 6) / 10, diy: !!task.diy });
    min += m;
    if (task.diy) diyMin += m;
  }
  const hours = Math.round(min / 6) / 10, diyHours = Math.round(diyMin / 6) / 10;
  const cost = (h) => {
    const ex = h * L.rate_sek_h, inc = ex * (1 + L.vat);
    return { ex: Math.round(ex), inc: Math.round(inc), rot: Math.round(inc * L.rot_share), net: Math.round(inc * (1 - L.rot_share)) };
  };
  return { rows, hours, diyHours, electricianHours: Math.round((hours - diyHours) * 10) / 10, rate: L.rate_sek_h, all: cost(hours), electrician: cost(hours - diyHours), verify: !!L.verify };
}

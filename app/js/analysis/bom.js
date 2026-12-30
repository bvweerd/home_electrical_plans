// Shopping list (BOM): counts from points, panels and runs → catalogue items → packs/rolls and prices per
// store. Only catalogue items: an unknown item is reported, never guessed.
import { CONSTRUCTION } from '../core/model.js';
import { bondingSize } from './checks.js';
import { isKept } from './runs.js';

const CABLE_ITEM = {
  conduit: { '3G6': 'cable_n1xv_3g6', '3G1.5': 'pre_wired_conduit_16_3g15', '5G1.5': 'pre_wired_conduit_16_5g15', '3G2.5': 'pre_wired_conduit_16_3g25', '5G2.5': 'pre_wired_conduit_20_5g25', '5G6': 'cable_ekk_5g6', '5G10': 'cable_ekk_5g10', '5G16': 'cable_ekk_5g16', '5G25': 'cable_ekk_5g25_feed', '3G10': 'cable_n1xv_3g10' },
  surface: { '3G6': 'cable_n1xv_3g6', '3G1.5': 'cable_ekk_3g15', '5G1.5': 'cable_ekk_5g15', '3G2.5': 'cable_ekk_3g25', '5G2.5': 'cable_ekk_5g25', '5G6': 'cable_ekk_5g6', '5G10': 'cable_ekk_5g10', '5G16': 'cable_ekk_5g16', '5G25': 'cable_ekk_5g25_feed', '3G10': 'cable_n1xv_3g10' },
};
const GROUND_ITEM = { 'N1XE-U 5G10': 'cable_ground_n1xe_5g10', 'N1XE-U 5G6': 'cable_ground_n1xe_5g6', 'N1XE-U 5G16': 'cable_ground_n1xe_5g16', 'N1XV-U 3G6': 'cable_n1xv_3g6', 'N1XV-U 3G10': 'cable_n1xv_3g10' };

/** Count what is needed: { itemId: { qty, unit:'pcs'|'m', why: Set } }. */
export function countMaterials(project, plan, runs) {
  const s = project.settings;
  const cons = CONSTRUCTION[s.construction] ?? CONSTRUCTION.timber;
  const need = {};
  let doorbells = 0;
  const add = (id, qty, why) => {
    if (!id || !qty) return;
    need[id] ??= { qty: 0, why: new Set() };
    need[id].qty += qty;
    if (why) need[id].why.add(why);
  };
  for (const b of project.buildings) for (const f of b.floors) {
    for (const p of f.points) {
      if (isKept(p)) continue; // renovation: the box and the device stay
      const ext = isOnExteriorWall(f, p);
      const wallBox = p.island ? 'box_flush' : (ext && cons.outerBox) || cons.box;
      switch (p.type) {
        case 'outlet': case 'worktop_outlet': case 'window_outlet': {
          const sk = p.sockets ?? 2;
          add(wallBox, Math.ceil(sk / 2), sk >= 4 ? 'TV place' : 'outlets');
          add('outlet_double_earthed', Math.floor(sk / 2)); add('outlet_single_earthed', sk % 2);
          if (sk >= 3) add('frame_3gang', 1);
          break;
        }
        case 'appliance': add(wallBox, 1, 'appliances'); add('outlet_single_earthed', 1); break;
        case 'outdoor_outlet': add('outlet_outdoor_ip44', 1); break;
        case 'fixed': case 'hob': add(wallBox, 1, 'fixed connections'); add('connection_box', 1); break;
        case 'cee': add('cee_outlet_16a', 1); break;
        case 'ev_charger': add('ev_charger', 1); break;
        case 'heat_pump_out': add('isolator_25a_ip65', 1, 'safety switch beside the outdoor unit'); break;
        case 'ceiling': add('box_ceiling', 1, 'ceiling points'); add('dcl_outlet', 1); break;
        case 'wall_light': case 'under_cabinet': add(wallBox, 1, 'light points'); break;
        case 'outdoor_light': add('box_surface', 1, 'outdoor lights'); break;
        case 'switch': add(wallBox, 1, 'switches'); add('switch_1way', 1); break;
        case 'switch2': add(wallBox, 1, 'switches'); add('switch_2way', 1); break;
        case 'motion': add(wallBox, 1, 'switches'); add('motion_sensor', 1); break;
        case 'blind_switch': add(wallBox, 1, 'switches'); add('blind_switch', 1); break;
        case 'thermostat': add(wallBox, 1, 'thermostats'); add('thermostat_floor', 1); break;
        case 'blind': add(p.outdoor ? 'box_surface' : wallBox, 1, 'motors of blinds'); if (!p.outdoor) add('connection_box', 1); break;
        case 'dimmer': add(wallBox, 1, 'switches'); add('dimmer', 1); break;
        case 'data': add(wallBox, 1, 'data'); add('data_outlet_2rj45', 1); break;
        case 'tv': add(wallBox, 1, 'data'); add('tv_outlet', 1); break;
        case 'ap': add('box_ceiling', 1, 'access points'); break;
        case 'doorbell': add('doorbell_button', 1); doorbells++; break;
        case 'alarm': case 'fibre': add(wallBox, 1, 'data'); break;
        case 'smoke': add((p.wired ?? s.smokeWired) ? 'smoke_alarm_230' : 'smoke_alarm', 1); if (p.wired ?? s.smokeWired) add('box_ceiling', 1); break;
        default:
      }
      if (p.smart && ['switch', 'switch2'].includes(p.type)) add('smart_relay', 1, 'smart relay behind the switch');
    }
  }
  if (doorbells) add('doorbell_chime', 1, 'one chime for all push buttons; bell transformer or battery per chime');
  // main protective bonding (skyddsutjämning): incoming metal pipes to the main earthing terminal
  const newMain = plan.boards.some((b) => b.panel.kind === 'main' && b.panel.status !== 'existing');
  if (newMain) { add(bondingSize(s.mainFuse) > 6 ? 'cable_yg_16' : 'cable_yg_6', 10, 'main protective bonding: water, district heating, gas'); add('earth_clamp', 2, 'main protective bonding'); }
  // TT: own earth electrode (jordtag) per building with a panel
  const ttBuildings = new Set(plan.boards.filter((b) => b.panel.status !== 'existing').map((b) => b.building));
  if (s.earthing === 'TT' && ttBuildings.size) {
    add('earth_rod', ttBuildings.size, 'TT: earth electrode per building with a panel; the electrician measures the earth resistance');
    add('cable_yg_16', 5 * ttBuildings.size, 'TT: earth electrode to the main earthing terminal');
  }
  // boxes → connectors (≈ 3 per box)
  const boxes = Object.entries(need).filter(([k]) => k.startsWith('box_')).reduce((t, [, v]) => t + v.qty, 0);
  add('connectors', Math.ceil((boxes * 3) / 50), 'about 3 per box');
  // junction boxes
  let jb = 0;
  for (const r of runs.circuits.values()) jb += r.junctionBoxes;
  add('box_junction', jb, 'junction boxes per room');
  // cables and conduit
  const map = cons.conduit ? CABLE_ITEM.conduit : CABLE_ITEM.surface;
  const cables = {};
  for (const r of runs.circuits.values()) cables[r.cable] = (cables[r.cable] || 0) + (r.newLength ?? r.length);
  for (const x of runs.extraCables.filter((q) => !q.kept)) cables[x.cable] = (cables[x.cable] || 0) + x.length;
  for (const [cable, L] of Object.entries(cables)) {
    // the EV cable and the main feed are cables, not pre-wired conduit
    const id = map[cable] ?? CABLE_ITEM.surface[cable];
    add(id, Math.ceil(L), `${cable}`);
  }
  if (!cons.conduit && s.installMethod !== 'C') add('cable_channel', Math.ceil(Object.values(cables).reduce((t, L) => t + L, 0) * 0.6), 'surface runs');
  // feeds to outbuildings
  for (const f of runs.feeds.filter((q) => !q.kept)) {
    add(GROUND_ITEM[f.ground] ?? `unknown_ground_${f.ground}`, Math.ceil(f.length), 'feed to outbuilding');
    add('ground_conduit_50', Math.ceil(f.trench * (s.data ? 2 : 1)), s.data ? 'power + data in the trench' : 'trench');
    add('warning_tape', Math.ceil(f.trench), 'trench');
  }
  // data
  const links = runs.data.filter((d) => !d.kept);
  if (links.length) {
    add('conduit_empty_20', Math.ceil(links.reduce((t, d) => t + d.length, 0)), 'one conduit per data box');
    add('cable_cat6', Math.ceil(links.reduce((t, d) => t + d.length * d.ports, 0)), 'one cable per port');
    const ports = links.reduce((t, d) => t + d.ports, 0);
    add('patch_panel', Math.ceil(ports / 12));
    if (links.some((d) => d.type === 'ap')) add('poe_switch', 1);
  }
  // panels
  const kept = new Set(project.buildings.flatMap((b) => b.floors.flatMap((f) => [...f.points, ...f.panels])).filter(isKept).map((o) => o.id));
  for (const board of plan.boards) {
    // an existing consumer unit has its devices: only what a group with something new needs is bought
    const old = isKept(board.panel);
    const isNew = (c) => !old || (c.kind === 'feed' ? !isKept(c.subBoard.panel) : c.points.some((id) => !kept.has(id)));
    if (!old) add(board.panel.kind === 'main' ? 'consumer_unit' : 'consumer_unit_small', 1, `${board.size} modules`);
    for (const r of board.rcds.filter((q) => q.circuits.some(isNew))) add(`rcd_4p_${r.rating}a_30ma`, 1, 'RCDs');
    if (!old && board.spd) {
      add(`spd_${board.spd}${board.phases === 1 ? '_1p' : ''}`, 1);
      if (board.spd === 'type12') add('cable_yg_16', 2, 'type 1 surge protection to the main earthing terminal: 16 mm²');
    }
    for (const c of board.circuits.filter(isNew)) {
      if (c.kind === 'feed' && c.feed?.rcd === 'rcd300s') add('rcd_4p_40a_300ma_s', 1, 'feed to the sub-panel: selective installation protection');
      if (c.kind === 'feed' && c.feed?.rcd === 'rcd30') add('rcd_4p_40a_30ma', 1, 'feed to the sub-panel');
      // the catalogue lists curve C; another curve is named on the line
      const why = c.curve && c.curve !== 'C' ? `group ${c.numberLabel}: curve ${c.curve}` : undefined;
      if (c.afdd) add(`rcbo_afdd_1pn_c${c.prot}`, 1, why);
      else if (c.rcd === 'RCBO') {
        if (c.poles === 3) { const typeB = c.rcdType.startsWith('B'); add(typeB ? 'rcd_4p_40a_30ma_b' : 'rcd_4p_40a_30ma', 1, c.kind === 'ev' ? 'EV: type B, or type A if the charger has 6 mA DC detection' : typeB ? 'inverter: type B, or type A if the manufacturer excludes DC fault current' : 'RCD for a 3-phase circuit'); add(`mcb_3p_c${c.prot}`, 1, why); }
        else if (c.rcdType === 'B') { add('rcd_4p_40a_30ma_b', 1, 'inverter: type B, or type A if the manufacturer excludes DC fault current'); add(`mcb_1p_c${c.prot}`, 1, why); }
        else add(`rcbo_1pn_${c.prot}a`, 1, why);
      } else add(c.poles === 3 ? `mcb_3p_c${c.prot}` : `mcb_1p_c${c.prot}`, 1, why);
    }
    if (board.layout.some((l) => l.what === 'timer') && board.circuits.some((c) => c.kind === 'window' && isNew(c))) { add('timer_din', 1); add('contactor_din', 1); }
  }
  for (const b of project.buildings) for (const f of b.floors) if (f.panels.some((p) => p.kind === 'media' && !isKept(p))) add('media_cabinet', 1);
  return need;
}

function isOnExteriorWall(floor, p) {
  if (!p.wallId) return false;
  return !!floor.walls.find((w) => w.id === p.wallId)?.exterior;
}

/** Cheapest combination of pack lengths covering L (small brute force). */
function packsFor(L, sizes, prices) {
  let best = null;
  const max = sizes.map((s) => Math.ceil(L / s) + 1);
  const rec = (i, counts) => {
    if (i === sizes.length) {
      const len = counts.reduce((t, c, k) => t + c * sizes[k], 0);
      if (len < L) return;
      const cost = counts.reduce((t, c, k) => t + c * (prices[k] ?? 1e6), 0);
      if (!best || cost < best.cost || (cost === best.cost && len < best.len)) best = { counts: counts.slice(), cost, len };
      return;
    }
    for (let c = 0; c <= Math.min(max[i], 40); c++) { counts[i] = c; rec(i + 1, counts); }
  };
  rec(0, []);
  return best;
}

/** Price the counts per store. Returns { lines, totals: {store: {sum, missing}}, unknown: [ids] }. */
export function priceMaterials(need, catalog, stores) {
  const lines = [];
  const unknown = [];
  const totals = Object.fromEntries(stores.map((st) => [st, { sum: 0, missing: 0 }]));
  for (const [id, n] of Object.entries(need)) {
    const item = catalog.items[id];
    if (!item) { unknown.push(id); continue; }
    const line = { id, name: item.name, name_sv: item.name_sv, name_nl: item.name_nl, group: item.group ?? 'other', unit: item.unit, qty: n.qty, size: n.size, why: [...n.why], per: {} };
    for (const st of stores) {
      const offers = (item.offers ?? []).filter((o) => o.store === st);
      if (!offers.length) { line.per[st] = null; continue; }
      const priced = offers.filter((o) => o.price != null);
      let res = null;
      if (item.unit === 'roll' && offers.some((o) => o.pack_m)) {
        const ok = priced.filter((o) => o.pack_m);
        if (ok.length) {
          const unitPrice = (o) => o.ord ?? o.price;
          const b = packsFor(n.qty, ok.map((o) => o.pack_m), ok.map(unitPrice));
          res = { text: ok.map((o, k) => (b.counts[k] ? `${b.counts[k]} × ${o.pack_m} m` : '')).filter(Boolean).join(' + '), price: b.cost, offers: ok };
        } else {
          const sz = offers[0].pack_m;
          res = { text: `${Math.ceil(n.qty / sz)} × ${sz} m`, price: null, offers };
        }
      } else if (item.unit === 'pack') {
        const o = priced[0] ?? offers[0];
        res = { text: `${n.qty} × ${item.pack_qty}`, price: o.price != null ? n.qty * (o.ord ?? o.price) : null, offers };
      } else {
        const o = priced.slice().sort((a, b) => (a.ord ?? a.price) - (b.ord ?? b.price))[0] ?? offers[0];
        res = { text: `${n.qty}${item.unit === 'm' ? ' m' : ''}`, price: o.price != null ? n.qty * (o.ord ?? o.price) : null, offers: [o] };
      }
      line.per[st] = res;
      if (res.price != null) totals[st].sum += res.price; else totals[st].missing++;
    }
    lines.push(line);
  }
  const order = ['panel', 'cable', 'boxes', 'devices', 'data', 'safety', 'earthing', 'outdoor', 'other'];
  lines.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group) || a.name.localeCompare(b.name));
  for (const t of Object.values(totals)) t.sum = Math.round(t.sum);
  return { lines, totals, unknown };
}

// IFC4 export (ISO 10303-21) of the whole project for BIM software: storeys, walls with doors and windows, rooms, points, panels
// and conduits, with the groups as circuits. Units: metres; y up (the plan's y is flipped). No DOM.
import { ceilingOf } from '../core/model.js';
import { POINT_TYPES, ROOM_TYPES, FIXTURE_TYPES } from '../core/types.js';
import { signedArea } from '../core/geom.js';
import { wallParts, objectBox, fixtureBox, runLines, levelZ } from './solid.js';
import { panelName } from './drawing.js';

const n = (v) => { const s = (Math.round(v * 10000) / 10000 || 0).toString(); return /[.e]/.test(s) ? s : `${s}.`; };
/** A string of the exchange file: only printable ASCII, the rest as \X2\…\X0\ (UTF-16). */
export const ifcText = (s) => `'${String(s).replace(/[\r\n\t]+/g, ' ').replace(/\\/g, '\\\\').replace(/'/g, "''").replace(/[^\x20-\x7e]+/g, (m) => `\\X2\\${Array.from({ length: m.length }, (_, i) => m.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0')).join('')}\\X0\\`)}'`;

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';
/** The same object keeps the same id in every export: 128 bits from its own id, in the 22 characters of IFC. */
export function globalId(key) {
  const h = [0x811c9dc5, 0x9e3779b9, 0x7f4a7c15, 0x85ebca6b];
  for (const c of String(key)) for (let i = 0; i < 4; i++) { h[i] = Math.imul(h[i] ^ (c.codePointAt(0) + i * 131), 0x01000193 + i * 2); h[i] ^= h[i] >>> 13; }
  let v = h.reduce((a, x) => (a << 32n) | BigInt(x >>> 0), 0n), out = '';
  for (let i = 0; i < 22; i++) { out = DIGITS[Number(v & 63n)] + out; v >>= 6n; }
  return out;
}

const box = (cls, kind) => ({ cls, kind });
const LIGHT = box('IFCLIGHTFIXTURE', '.NOTDEFINED.'), POWER = box('IFCOUTLET', '.POWEROUTLET.'), DATA = box('IFCOUTLET', '.DATAOUTLET.'), SPUR = box('IFCJUNCTIONBOX', '.POWER.'), EMPTY = box('IFCJUNCTIONBOX', '.DATA.');
const CLASS = {
  outlet: POWER, window_outlet: POWER, worktop_outlet: POWER, outdoor_outlet: POWER, appliance: POWER, cee: POWER, ev_charger: POWER, fixed: SPUR, hob: SPUR,
  heat_pump_out: box('IFCSWITCHINGDEVICE', '.SWITCHDISCONNECTOR.'), ceiling: LIGHT, wall_light: LIGHT, outdoor_light: LIGHT, under_cabinet: LIGHT,
  switch: box('IFCSWITCHINGDEVICE', '.TOGGLESWITCH.'), switch2: box('IFCSWITCHINGDEVICE', '.TOGGLESWITCH.'), dimmer: box('IFCSWITCHINGDEVICE', '.DIMMERSWITCH.'),
  blind_switch: box('IFCSWITCHINGDEVICE', '.MOMENTARYSWITCH.'), doorbell: box('IFCSWITCHINGDEVICE', '.MOMENTARYSWITCH.'), motion: box('IFCSENSOR', '.MOVEMENTSENSOR.'), smoke: box('IFCSENSOR', '.SMOKESENSOR.'),
  thermostat: box('IFCUNITARYCONTROLELEMENT', '.THERMOSTAT.'), blind: box('IFCELECTRICMOTOR', '.NOTDEFINED.'), data: DATA, tv: box('IFCOUTLET', '.AUDIOVISUALOUTLET.'), ap: box('IFCCOMMUNICATIONSAPPLIANCE', '.NETWORKAPPLIANCE.'),
  alarm: EMPTY, fibre: EMPTY, meter: box('IFCFLOWMETER', '.ENERGYMETER.'),
};

/** The IFC file as text. date: for the header. */
export function projectIfc(project, analysis, { t = (s) => s, date = new Date().toISOString().slice(0, 19) } = {}) {
  const out = [];
  const add = (s) => { out.push(`#${out.length + 1}=${s};`); return `#${out.length}`; };
  const list = (a) => `(${a.join(',')})`, gid = (k) => `'${globalId(k)}'`;
  const pt3 = (x, y, z) => add(`IFCCARTESIANPOINT((${n(x)},${n(-y)},${n(z)}))`), pt2 = (p) => add(`IFCCARTESIANPOINT((${n(p.x)},${n(-p.y)}))`);
  const place = (parent, x = 0, y = 0, z = 0) => add(`IFCLOCALPLACEMENT(${parent ?? '$'},${add(`IFCAXIS2PLACEMENT3D(${pt3(x, y, z)},$,$)`)})`);

  const world = add(`IFCAXIS2PLACEMENT3D(${pt3(0, 0, 0)},$,$)`), up = add('IFCDIRECTION((0.,0.,1.))');
  const context = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-5,${world},$)`), body = add(`IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,${context},$,.MODEL_VIEW.,$)`);
  const units = add(`IFCUNITASSIGNMENT(${list([add('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)'), add('IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)'), add('IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)'), add('IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)')])})`);
  const root = add(`IFCPROJECT(${gid(`project:${project.buildings[0]?.id}`)},$,${ifcText(t(project.name))},$,$,$,$,${list([context])},${units})`);
  const sitePlace = place(null), site = add(`IFCSITE(${gid(`site:${project.buildings[0]?.id}`)},$,${ifcText(t('Site'))},$,$,${sitePlace},$,$,.ELEMENT.,$,$,$,$,$)`);
  const under = (key, parent, kids) => { if (kids.length) add(`IFCRELAGGREGATES(${gid(`agg:${key}`)},$,$,$,${parent},${list(kids)})`); };
  under('project', root, [site]);

  /** An upright solid with the outline `corners` from z0 to z1. */
  const prism = ({ corners, z0, z1 }) => {
    const pts = (signedArea(corners) > 0 ? [...corners].reverse() : corners).map(pt2);
    const profile = add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${add(`IFCPOLYLINE(${list([...pts, pts[0]])})`)})`);
    return add(`IFCEXTRUDEDAREASOLID(${profile},${add(`IFCAXIS2PLACEMENT3D(${pt3(0, 0, z0)},$,$)`)},${up},${n(z1 - z0)})`);
  };
  const shape = (items, type = 'SweptSolid') => add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${add(`IFCSHAPEREPRESENTATION(${body},'Body','${type}',${list(items)})`)}))`);
  const props = (key, of, values) => {
    const v = Object.entries(values).filter(([, x]) => x != null && x !== '');
    if (!v.length) return;
    const set = add(`IFCPROPERTYSET(${gid(`pset:${key}`)},$,'HomeElectricalPlans',$,${list(v.map(([k, x]) => add(`IFCPROPERTYSINGLEVALUE(${ifcText(k)},$,${typeof x === 'number' ? `IFCREAL(${n(x)})` : `IFCTEXT(${ifcText(x)})`},$)`)))})`);
    add(`IFCRELDEFINESBYPROPERTIES(${gid(`rel:${key}`)},$,$,$,${list([of])},${set})`);
  };

  const members = new Map(), storeys = new Map(), buildings = [];
  for (const b of project.buildings) {
    const bPlace = place(sitePlace, b.offset?.x ?? 0, b.offset?.y ?? 0), building = add(`IFCBUILDING(${gid(b.id)},$,${ifcText(t(b.name))},$,$,${bPlace},$,$,.ELEMENT.,$,$,$)`), floors = [];
    buildings.push(building);
    for (const f of b.floors) {
      const H = ceilingOf(project, f), fPlace = place(bPlace, 0, 0, levelZ(f)), storey = add(`IFCBUILDINGSTOREY(${gid(f.id)},$,${ifcText(t(f.name))},$,$,${fPlace},$,$,.ELEMENT.,${n(levelZ(f))})`), inside = [], spaces = [];
      floors.push(storey);
      const element = (cls, o, name, geometry, tail) => { const e = add(`${cls}(${gid(o.id)},$,${ifcText(name)},$,$,${place(fPlace)},${geometry},${ifcText(o.id)}${tail ? `,${tail}` : ''})`); inside.push(e); return e; };
      storeys.set(f.id, { storey, fPlace, inside, b, f });
      for (const w of f.walls) {
        const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
        if (L < 0.01) continue;
        const { openings } = wallParts(f, w, H), whole = wallParts({ openings: [] }, w, H).solids;
        const wall = element('IFCWALL', w, w.exterior ? t('Exterior wall') : t('Wall'), shape(whole.map(prism)), w.exterior ? '.SOLIDWALL.' : '.PARTITIONING.');
        props(w.id, wall, { IsExternal: w.exterior ? 'yes' : 'no', FireSeparating: w.fire ? 'yes' : null });
        for (const { o, corners: c, z0, z1 } of openings) {
          // the hole goes a little further than the wall on both sides
          const far = (i, j) => ({ x: c[i].x + (c[i].x - c[j].x) * 0.1, y: c[i].y + (c[i].y - c[j].y) * 0.1 }), thin = (i, j) => ({ x: c[i].x + (c[j].x - c[i].x) * 0.4, y: c[i].y + (c[j].y - c[i].y) * 0.4 });
          const hole = add(`IFCOPENINGELEMENT(${gid(`hole:${o.id}`)},$,$,$,$,${place(fPlace)},${shape([prism({ corners: [far(0, 3), far(1, 2), far(2, 1), far(3, 0)], z0, z1 })])},$,.OPENING.)`);
          add(`IFCRELVOIDSELEMENT(${gid(`void:${o.id}`)},$,$,$,${wall},${hole})`);
          const leaf = shape([prism({ corners: [thin(0, 3), thin(1, 2), thin(2, 1), thin(3, 0)], z0, z1 })]);
          const door = o.kind === 'door', e = element(door ? 'IFCDOOR' : 'IFCWINDOW', o, t(door ? 'Door' : 'Window'), leaf, `${n(z1 - z0)},${n(o.width)},${door ? '.DOOR.' : '.WINDOW.'},.NOTDEFINED.,$`);
          add(`IFCRELFILLSELEMENT(${gid(`fill:${o.id}`)},$,$,$,${hole},${e})`);
        }
      }
      for (const r of f.rooms) if (Math.abs(signedArea(r.poly)) > 0.01) spaces.push(add(`IFCSPACE(${gid(r.id)},$,${ifcText(r.name || t(ROOM_TYPES[r.type] ?? 'Room'))},$,$,${place(fPlace)},${shape([prism({ corners: r.poly, z0: 0, z1: H })])},${ifcText(t(ROOM_TYPES[r.type] ?? 'Room'))},.ELEMENT.,.INTERNAL.,$)`));
      for (const x of f.fixtures) element('IFCFURNITURE', x, t(FIXTURE_TYPES[x.type]?.label ?? x.type), shape([prism(fixtureBox(x))]), '.NOTDEFINED.');
      for (const p of f.points) {
        const k = CLASS[p.type] ?? SPUR, c = analysis?.plan.byPoint.get(p.id), e = element(k.cls, p, t(POINT_TYPES[p.type]?.label ?? p.type), shape([prism(objectBox(p, 'points', H))]), k.kind);
        props(p.id, e, { Group: c?.numberLabel, HeightAboveFloor: p.h, Sockets: k === POWER ? p.sockets ?? 2 : null, Status: p.status, Lumens: p.lumens });
        if (c) members.set(c.key, [...(members.get(c.key) ?? []), e]);
      }
      for (const p of f.panels) element('IFCELECTRICDISTRIBUTIONBOARD', p, panelName(p, t), shape([prism(objectBox(p, 'panels', H))]), p.kind === 'media' ? '.NOTDEFINED.' : '.CONSUMERUNIT.');
      under(f.id, storey, spaces);
    }
    under(b.id, building, floors);
  }
  under('site', site, buildings);

  // conduits: a round bar along the line, in the storey they start on
  runLines(project, analysis).forEach((r, i) => {
    const s = storeys.get(r.floorIds[0]), dx = s.b.offset?.x ?? 0, dy = s.b.offset?.y ?? 0;
    const bar = add(`IFCSWEPTDISKSOLID(${add(`IFCPOLYLINE(${list(r.path.map((q) => pt3(q.x - dx, q.y - dy, q.z - levelZ(s.f))))})`)},0.008,$,$,$)`);
    const e = add(`IFCCABLECARRIERSEGMENT(${gid(`run:${i}:${r.key}:${r.from}>${r.to}`)},$,${ifcText(t('Conduit'))},$,$,${place(s.fPlace)},${shape([bar], 'AdvancedSweptSolid')},$,.CONDUITSEGMENT.)`);
    s.inside.push(e);
    members.set(r.key, [...(members.get(r.key) ?? []), e]);
  });
  for (const { storey, inside, f } of storeys.values()) if (inside.length) add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${gid(`in:${f.id}`)},$,$,$,${list(inside)},${storey})`);
  for (const board of analysis?.plan.boards ?? []) for (const c of board.circuits) {
    if (!members.has(c.key)) continue;
    const g = add(`IFCDISTRIBUTIONCIRCUIT(${gid(`circuit:${c.key}`)},$,${ifcText(`${c.numberLabel} ${t(c.label)}`)},${ifcText(`${c.cable}, ${c.curve}${c.prot}`)},$,$,.ELECTRICAL.)`);
    add(`IFCRELASSIGNSTOGROUP(${gid(`group:${c.key}`)},$,$,$,${list(members.get(c.key))},$,${g})`);
  }
  return `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('ViewDefinition [ReferenceView]'),'2;1');\nFILE_NAME(${ifcText(`${t(project.name)}.ifc`)},'${date}',(''),(''),'Home electrical plans','Home electrical plans','');\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n${out.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
}

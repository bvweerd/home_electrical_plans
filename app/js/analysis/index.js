// The analysis pipeline after the suggestions: circuits → runs → load → checks → shopping list.
// rules = { rooms, placement, catalog, why, labour } (the YAML data).
import { planCircuits } from './circuits.js';
import { computeRuns } from './runs.js';
import { loadEstimate } from './load.js';
import { runChecks } from './checks.js';
import { countMaterials, priceMaterials } from './bom.js';
import { labourEstimate } from './labour.js';
import { tradeNotes } from './trades.js';
import { measurements } from './measure.js';
import { lightChecks } from './light.js';

/** The project without what is to be removed (renovation): those points are drawn, not planned or bought. */
export function withoutRemoved(project) {
  const keep = (o) => o.status !== 'remove';
  if (!project.buildings.some((b) => b.floors.some((f) => !f.points.every(keep) || !f.panels.every(keep)))) return project;
  return { ...project, buildings: project.buildings.map((b) => ({ ...b, floors: b.floors.map((f) => ({ ...f, points: f.points.filter(keep), panels: f.panels.filter(keep) })) })) };
}

export function analyse(full, rules) {
  const project = withoutRemoved(full);
  const plan = planCircuits(project, rules);
  const runs = computeRuns(project, plan, rules);
  const load = loadEstimate(project, plan, rules);
  const checks = runChecks(project, plan, runs, load, rules);
  const tests = measurements(project, plan, rules);
  checks.push(...tests.messages, ...lightChecks(project, rules));
  const need = countMaterials(project, plan, runs);
  const stores = (project.settings.stores ?? []).filter((s) => rules.catalog.stores[s]);
  const bom = priceMaterials(need, rules.catalog, stores.length ? stores : Object.keys(rules.catalog.stores));
  const labour = labourEstimate(project, need, runs, plan, rules);
  const trades = tradeNotes(project, runs);
  return { plan, runs, load, checks, bom, labour, trades, tests };
}

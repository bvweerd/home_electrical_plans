// The analysis pipeline after the suggestions: circuits → runs → load → checks → shopping list.
// rules = { rooms, placement, catalog } (the YAML data).
import { planCircuits } from './circuits.js';
import { computeRuns } from './runs.js';
import { loadEstimate } from './load.js';
import { runChecks } from './checks.js';
import { countMaterials, priceMaterials } from './bom.js';

export function analyse(project, rules) {
  const plan = planCircuits(project, rules);
  const runs = computeRuns(project, plan, rules);
  const load = loadEstimate(project, plan, rules);
  const checks = runChecks(project, plan, runs, load, rules);
  const need = countMaterials(project, plan, runs);
  const stores = (project.settings.stores ?? []).filter((s) => rules.catalog.stores[s]);
  const bom = priceMaterials(need, rules.catalog, stores.length ? stores : Object.keys(rules.catalog.stores));
  return { plan, runs, load, checks, bom };
}

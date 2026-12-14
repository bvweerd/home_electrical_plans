// Rough load estimate and main fuse check. A simplified diversity method (sum of demand per phase); the
// standard method is SS 437 01 02 § 8, to be done by the electrician. EV chargers with load balancing are
// limited to the capacity left over.
export function loadEstimate(project, plan, rules = null) {
  const s = project.settings;
  const main = plan.boards.find((b) => b.panel.kind === 'main');
  if (!main) return null;
  const ph = { L1: 0, L2: 0, L3: 0 };
  let evW = 0;
  const addC = (c) => {
    if (c.kind === 'feed') { for (const x of c.subBoard.circuits) addC(x); return; }
    if (c.kind === 'ev') { evW += c.loadW; return; }
    if (c.phase === 'L1-L3') { for (const k in ph) ph[k] += c.demandW / 3; return; }
    ph[c.phase ?? 'L1'] += c.demandW;
  };
  for (const c of main.circuits) addC(c);
  // not every group at its demand at the same time (practice, verify)
  const k = rules?.placement?.limits?.simultaneity ?? 1;
  for (const p in ph) ph[p] *= k;
  const amps = Object.fromEntries(Object.entries(ph).map(([k, w]) => [k, Math.round((w / 230) * 10) / 10]));
  const worst = Math.max(...Object.values(amps));
  const evA = evW / (3 * 230);
  const leftA = Math.max(0, s.mainFuse - worst);
  return {
    phaseW: ph, amps, worst, mainFuse: s.mainFuse, evA: Math.round(evA * 10) / 10,
    evWithBalancingA: s.evLoadBalancing ? Math.min(Math.round(evA * 10) / 10, Math.round(leftA * 10) / 10) : Math.round(evA * 10) / 10,
    totalA: Math.round((worst + (s.evLoadBalancing ? 0 : evA)) * 10) / 10,
    imbalancePct: Math.round(((Math.max(...Object.values(ph)) - Math.min(...Object.values(ph))) / Math.max(1, Math.max(...Object.values(ph)))) * 100),
  };
}

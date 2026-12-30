// Rough load estimate and main fuse check. A simplified diversity method (sum of demand per phase); the
// standard method is SS 437 01 02 § 8, to be done by the electrician. EV chargers with load balancing are
// limited to the capacity left over.
import { heatingNeed } from './safety.js';

export function loadEstimate(project, plan, rules = null) {
  const s = project.settings;
  const main = plan.boards.find((b) => b.panel.kind === 'main');
  if (!main) return null;
  const ph = { L1: 0, L2: 0, L3: 0 };
  const fixed = { L1: 0, L2: 0, L3: 0 }; // heating: all on together on a cold day
  const ev = { L1: 0, L2: 0, L3: 0 };
  const addC = (c, phase = null) => {
    if (c.kind === 'feed') {
      // a 1-phase feed puts the whole sub-panel on the feed's phase
      for (const x of c.subBoard.circuits) addC(x, c.poles === 3 ? null : c.phase);
      return;
    }
    const target = c.kind === 'ev' ? ev : ph;
    const W = c.kind === 'ev' ? c.loadW : c.demandW;
    const firm = c.kind === 'ev' ? 0 : Math.min(c.firmW ?? 0, W);
    const add = (p, share) => { target[p] += (W - firm) * share; fixed[p] += firm * share; };
    if (!phase && c.on) { for (const p of c.on) add(p, 1 / c.on.length); return; }
    if (!phase && c.phase === 'L1-L3') { for (const p in target) add(p, 1 / 3); return; }
    add(phase ?? c.phase ?? 'L1', 1);
  };
  for (const c of main.circuits) addC(c);
  // not every group at its demand at the same time (practice, verify); heating is
  const k = rules?.placement?.limits?.simultaneity ?? 1;
  // a house heated with electricity: what the drawn heaters do not cover counts too, spread over the phases
  const heat = rules && s.heating === 'electric' ? heatingNeed(project, rules) : null;
  const extra = heat ? Math.max(0, heat.needW - heat.plannedW) : 0;
  if (extra) for (const p of s.phases === 1 ? ['L1'] : ['L1', 'L2', 'L3']) fixed[p] += extra / (s.phases === 1 ? 1 : 3);
  for (const p in ph) ph[p] = ph[p] * k + fixed[p];
  const amps = Object.fromEntries(Object.entries(ph).map(([k, w]) => [k, Math.round((w / 230) * 10) / 10]));
  const worst = Math.max(...Object.values(amps));
  const evA = Math.max(...Object.values(ev)) / 230;
  const leftA = Math.max(0, s.mainFuse - worst);
  return {
    phaseW: ph, amps, worst, mainFuse: s.mainFuse, evA: Math.round(evA * 10) / 10,
    evWithBalancingA: s.evLoadBalancing ? Math.min(Math.round(evA * 10) / 10, Math.round(leftA * 10) / 10) : Math.round(evA * 10) / 10,
    totalA: Math.round((worst + (s.evLoadBalancing ? 0 : evA)) * 10) / 10,
    phases: s.phases, heat: heat && { ...heat, extraW: Math.round(extra) },
    imbalancePct: Math.round(((Math.max(...Object.values(ph)) - Math.min(...Object.values(ph))) / Math.max(1, Math.max(...Object.values(ph)))) * 100),
  };
}

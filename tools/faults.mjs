// 故障注入与横风场景的无头回归：node tools/faults.mjs
import { Simulator, DT, fmtTime } from '../js/sim.js';
function run(type, fault, tInj, dur, setup) {
  const sim = new Simulator(type);
  if (setup) setup(sim);
  let injected = false, gMin = 1, gMax = 0, latMax = 0;
  for (let i = 0; i < dur / DT; i++) {
    sim.stepOnce(DT);
    if (!injected && sim.t > tInj) { fault && sim.injectFault(fault); injected = true; }
    if (sim.t > tInj) { gMin = Math.min(gMin, sim.train.agg.gapMin); gMax = Math.max(gMax, sim.train.agg.gapMax);
      for (const c of sim.train.cars) latMax = Math.max(latMax, Math.abs(c.lat.y - 0)); }
  }
  const T = sim.train;
  console.log(`[${type} ${fault||'none'}] t=${fmtTime(sim.t)} phase=${sim.phase} v=${(T.v*3.6).toFixed(1)} s=${T.s.toFixed(0)} gap=[${(gMin*1e3).toFixed(1)},${(gMax*1e3).toFixed(1)}] latMax=${(latMax*1e3).toFixed(2)}mm emerg=${sim.emergency}`);
  for (const e of sim.events.slice(0, 5).reverse()) console.log('   ', fmtTime(e.t), e.msg);
}
run('EMS', 'magHalf', 100, 160);
run('EMS', 'magFull', 100, 200);
run('EMS', 'power', 100, 260);
run('EDS', 'quench', 150, 260);
run('EDS', 'power', 150, 360);
run('EMS', null, 60, 200, (s) => { s.wind = 25; });
run('EDS', null, 60, 200, (s) => { s.wind = 25; });

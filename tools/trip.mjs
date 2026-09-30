// 无头运行一次完整区间：node tools/trip.mjs [EMS|EDS] [秒数]
import { Simulator, DT, fmtTime } from '../js/sim.js';

const type = process.argv[2] || 'EMS';
const dur = Number(process.argv[3] || 600);
const sim = new Simulator(type);
const T = sim.train;
const t0 = Date.now();
let next = 0;
let gMin = 1, gMax = 0, azMax = 0;
const steps = Math.round(dur / DT);
for (let i = 0; i < steps; i++) {
  sim.stepOnce(DT);
  if (sim.phase === 'RUN' && T.agg) { gMin = Math.min(gMin, T.agg.gapMin); gMax = Math.max(gMax, T.agg.gapMax); }
  if (sim.t >= next) {
    next += 20;
    const L = sim.lsm.out;
    console.log(
      `${fmtTime(sim.t).padStart(6)} ${sim.phase.padEnd(6)} ${sim.ato.phase.padEnd(5)} s=${(T.s / 1000).toFixed(2).padStart(6)}km ` +
      `v=${(Math.abs(T.v) * 3.6).toFixed(1).padStart(6)} a=${T.a.toFixed(2).padStart(5)} F=${(L.F / 1e3).toFixed(0).padStart(5)}kN ` +
      `f=${L.f.toFixed(0).padStart(3)}Hz U=${(L.U / 1e3).toFixed(2)}kV I=${L.I.toFixed(0)}A ${L.limit} P=${(L.Pgrid / 1e6).toFixed(1)}MW ` +
      `gap=[${(T.agg.gapMin * 1e3).toFixed(1)},${(T.agg.gapMax * 1e3).toFixed(1)}]mm az=${sim.azWin.value.toFixed(3)} ` +
      (type === 'EDS' ? `gear=${T.gear.toFixed(2)} air=${T.agg.airborne} Fd=${(T.agg.Fdmag / 1e3).toFixed(1)}kN` : `I=${T.cars[0].mods[0].mag.I.toFixed(0)}A`)
    );
  }
}
console.log('--- events ---');
for (const e of sim.events.slice().reverse()) console.log(fmtTime(e.t), e.msg);
console.log(`vmax=${sim.vMax.toFixed(1)} km/h  run-gap range=[${(gMin * 1e3).toFixed(2)}, ${(gMax * 1e3).toFixed(2)}] mm  E_trac=${(sim.energy.trac / 3.6e6).toFixed(0)} kWh regen=${(sim.energy.regen / 3.6e6).toFixed(0)} kWh`);
console.log(`plan time: +1 ${fmtTime(sim.profile.planTime[1])}  -1 ${fmtTime(sim.profile.planTime[-1])}; wall ${(Date.now() - t0) / 1000}s`);

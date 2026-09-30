// 物理模型无头测试：node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { G, rng } from '../js/core/util.js';
import { Line } from '../js/core/line.js';
import { LSM } from '../js/physics/lsm.js';
import { EmsMagnet } from '../js/physics/ems.js';
import { edsForces, edsLiftoffSpeed } from '../js/physics/eds.js';
import { PRESETS } from '../js/config/presets.js';
import { Simulator, DT } from '../js/sim.js';

test('线路：圆曲线转角 = 弧长/半径，限速公式', () => {
  const line = new Line({
    elements: [{ type: 'straight', L: 500 }, { type: 'curve', R: 2000, L: 1000, Lt: 200, cant: 0.1, dir: 1 }, { type: 'straight', L: 500 }],
    pvi: [[0, 10], [-1, 10]], Rv: 30000, stations: [{ name: 'A', s: 50 }, { name: 'B', s: -50 }],
  });
  const dpsi = line.heading(line.length) - line.heading(0);
  // 回旋线段转角 = Lt/(2R)×2，圆曲线 = L/R
  assert.ok(Math.abs(dpsi - (1000 / 2000 + 200 / 2000)) < 1e-3, `转角 ${dpsi}`);
  const s = 500 + 200 + 500;
  const v = line.staticLimit(s, { aqMax: 1.0, avMax: 0.6 }, 200);
  assert.ok(Math.abs(v - Math.sqrt(2000 * (G * Math.tan(0.1) + 1.0))) < 0.1);
});

test('LSM：同步频率 f = v/2τ，功率守恒，高速进入电压受限区', () => {
  const P = PRESETS.EMS.lsm;
  const lsm = new LSM(P);
  const o = lsm.run(100, 1e5, 1, true);
  assert.ok(Math.abs(o.f - 100 / (2 * P.polePitch)) < 1e-9);
  assert.ok(Math.abs(o.Pmech - 1e5 * 100) < 1);
  assert.ok(o.Pgrid > o.Pmech, '电网功率应大于机械功率（铜损+变流损耗）');
  const low = lsm.envelope(20, 1), high = lsm.envelope(145, 1);
  assert.equal(low.limMot, 'I');
  assert.ok(high.mot < low.mot, '高速可用推力下降');
  const regen = lsm.run(100, -8e4, 1, true);
  assert.ok(regen.Pgrid < 0, '再生制动向电网回馈');
});

test('EMS：开环负刚度（本质不稳定），闭环稳定悬浮于 10 mm', () => {
  const L = PRESETS.EMS.lev;
  const F0 = 150e3;
  const mag = new EmsMagnet(L, F0, rng(1));
  const k = -2 * F0 / L.g0; // ∂F/∂g
  const Fa = mag.forceAt(L.Inom, L.g0 * 0.99), Fb = mag.forceAt(L.Inom, L.g0 * 1.01);
  assert.ok((Fb - Fa) / (0.0002 * L.g0 * 100) < 0, '间隙增大吸力减小 → 负刚度');
  assert.ok(k < 0);
  // 单质量块闭环：m ÿ = F − m g
  const m = F0 / G;
  let y = -(L.gRest - L.g0), vy = 0, gPrev = NaN;
  const cmd = { on: true, gRef: L.gRest, Fff: F0 };
  for (let i = 0; i < 12000; i++) {
    const t = i * DT;
    cmd.gRef = L.gRest + (L.g0 - L.gRest) * Math.min(1, t / 2);
    const g = L.g0 - y;
    const gd = isNaN(gPrev) ? 0 : (g - gPrev) / DT; gPrev = g;
    let F = mag.step(g, gd, DT, cmd);
    if (g > L.gRest) F += 5e7 * (g - L.gRest);
    vy += (F / m - G) * DT; y += vy * DT;
  }
  const g = L.g0 - y;
  assert.ok(Math.abs(g - L.g0) < 3e-4, `稳态间隙 ${(g * 1e3).toFixed(3)} mm`);
});

test('EDS：起浮速度处 K(v)·Δz_w = W；升阻比随速度增大', () => {
  const E = PRESETS.EDS.eds;
  const W = 160e3, Kinf = W / E.dzInf;
  const vl = edsLiftoffSpeed(W, E, Kinf);
  const f = edsForces(vl, E.dzWheel, E, Kinf);
  assert.ok(Math.abs(f.Fz - W) / W < 1e-6);
  const ld = (v) => { const dz = W / edsForces(v, 1, E, Kinf).K; const r = edsForces(v, dz, E, Kinf); return r.Fz / r.Fd; };
  assert.ok(ld(140) > ld(60) && ld(60) > ld(40));
});

for (const type of ['EMS', 'EDS']) {
  test(`${type}：ATO 完整区间运行 —— 精确停车、无 ATP 介入、悬浮稳定`, () => {
    const sim = new Simulator(type);
    let gMin = 1, gMax = 0;
    const tMax = type === 'EMS' ? 460 : 560;
    for (let i = 0; i < tMax / DT && sim.phase !== 'DWELL' || i < 20 / DT; i++) {
      sim.stepOnce(DT);
      if (sim.phase === 'RUN' && Math.abs(sim.train.v) > 60) { gMin = Math.min(gMin, sim.train.agg.gapMin); gMax = Math.max(gMax, sim.train.agg.gapMax); }
      if (sim.t > tMax) break;
    }
    assert.equal(sim.emergency, null, '不应触发紧急制动');
    assert.equal(sim.phase, 'DWELL', '应已到站');
    const stop = sim.line.stations[1].s;
    assert.ok(Math.abs(sim.train.s - stop) < 0.3, `停车误差 ${(sim.train.s - stop).toFixed(2)} m`);
    if (type === 'EMS') assert.ok(gMin > 0.008 && gMax < 0.012, `间隙 ${gMin * 1e3}~${gMax * 1e3} mm`);
    else assert.ok(gMin > 0.05, `悬浮高度 ${gMin * 1e3} mm`);
  });
}

// =============================================================
//  原理示意图（与仿真实时数据联动）
// =============================================================
import { ctx2d, Axes, COL, legend, arrow, text, MONO, FONT } from './canvas.js';
import { G, RHO_AIR } from '../core/util.js';
import { edsForces, edsLiftoffSpeed } from '../physics/eds.js';

// ---------------- EMS 截面：定子 / 磁隙 / 悬浮电磁铁 / 磁通 ----------------
function drawEMS(g, sim, t) {
  const W = g.W, H = g.H;
  const car = sim.train.cars[sim.selCar] || sim.train.cars[0];
  const md = car.mods[0], mag = md.mag, L = sim.P.lev;
  const gap = md.gap;
  const B = mag.nAct > 0 ? (mag.I / Math.max(gap, 1e-3)) / (L.Inom / L.g0) : 0;
  const cx = W * 0.44, w = Math.min(W * 0.56, 220);
  const kGap = 3.2; // px / mm（示意放大）
  const sy = 26, sh = 30;                         // 定子
  const gy = sy + sh, gpx = gap * 1000 * kGap;    // 磁隙
  const my = gy + gpx, mh = 58;                   // 磁铁
  // 定子叠片 + 齿槽 + 三相电缆
  g.fillStyle = '#4a525c'; g.fillRect(cx - w / 2, sy, w, sh);
  const nSl = 12, pitch = w / nSl;
  const phaseCol = ['#e05050', '#e0c040', '#4d8dff'];
  for (let k = 0; k < nSl; k++) {
    const x = cx - w / 2 + k * pitch;
    g.fillStyle = '#20252b'; g.fillRect(x + pitch * 0.3, sy + sh - 12, pitch * 0.4, 12);
    const on = sim.lsm.out.I > 1;
    g.fillStyle = on ? phaseCol[k % 3] : '#555';
    g.beginPath(); g.arc(x + pitch * 0.5, sy + sh - 6, 3.2, 0, 7); g.fill();
  }
  text(g, '长定子铁芯 + 三相电缆', cx - w / 2, sy - 6, COL.text);
  // 磁隙
  g.fillStyle = 'rgba(53,208,255,0.08)'; g.fillRect(cx - w / 2, gy, w, gpx);
  // U 型电磁铁（两极）
  const pw = w * 0.2;
  g.fillStyle = '#6b4a36';
  g.fillRect(cx - w / 2 + 10, my, pw, mh); g.fillRect(cx + w / 2 - 10 - pw, my, pw, mh);
  g.fillRect(cx - w / 2 + 10, my + mh - 16, w - 20, 16);
  g.fillStyle = mag.nAct > 0 ? '#d08a2c' : '#666';
  g.fillRect(cx - w / 2 + 10 + pw + 4, my + 8, w - 28 - 2 * pw, mh - 28);
  text(g, `线圈 ×${mag.nAct}/${mag.nCirc} 回路`, cx, my + mh / 2 - 2, '#241300', 'center', 'bold 11px sans-serif');
  // 磁通回路
  const nLines = Math.round(Math.min(6, B * 4));
  g.save(); g.setLineDash([6, 4]); g.lineDashOffset = -t * 40;
  for (let k = 0; k < nLines; k++) {
    const inset = 6 + k * 5;
    g.strokeStyle = `rgba(53,208,255,${0.85 - k * 0.1})`; g.lineWidth = 1.4;
    const x0 = cx - w / 2 + 10 + pw / 2 + (k - nLines / 2) * 2.5, x1 = cx + w / 2 - 10 - pw / 2 - (k - nLines / 2) * 2.5;
    g.beginPath();
    g.moveTo(x0, my + mh - 8 - k * 1.2);
    g.lineTo(x0, sy + sh - 18 + k * 2);
    g.lineTo(x1, sy + sh - 18 + k * 2);
    g.lineTo(x1, my + mh - 8 - k * 1.2);
    g.closePath(); g.stroke();
    if (inset > 40) break;
  }
  g.restore();
  // 间隙标注
  g.strokeStyle = '#fff'; g.lineWidth = 1;
  const ax = cx + w / 2 + 12;
  g.beginPath(); g.moveTo(ax - 6, gy); g.lineTo(ax + 6, gy); g.moveTo(ax - 6, my); g.lineTo(ax + 6, my); g.moveTo(ax, gy); g.lineTo(ax, my); g.stroke();
  text(g, `g = ${(gap * 1000).toFixed(2)} mm`, ax + 8, (gy + my) / 2 + 4, gap < 0.008 || gap > 0.012 ? COL.amber : COL.cyan, 'left', 'bold 12px "Cascadia Mono",monospace');
  // 间隙传感器
  g.fillStyle = '#9aa'; g.fillRect(cx - w / 2 - 22, my, 12, 14);
  g.strokeStyle = 'rgba(74,222,128,0.8)'; g.setLineDash([2, 2]); g.beginPath(); g.moveTo(cx - w / 2 - 16, my); g.lineTo(cx - w / 2 - 16, gy); g.stroke(); g.setLineDash([]);
  text(g, '传感器', cx - w / 2 - 26, my + 28, COL.green, 'left');
  // 电磁力箭头
  const Fw = (car.m * G) / car.mods.length;
  const fl = Math.min(34, (md.Fm / Fw) * 26);
  arrow(g, cx + w / 2 + 16, my + mh, cx + w / 2 + 16, my + mh - fl, COL.pink, 3);
  text(g, `F ${(md.Fm / 1e3).toFixed(0)} kN`, cx + w / 2 + 22, my + mh - 4, COL.pink);
  // 数值（底部三列）
  const rows = [
    ['电流 I', `${mag.I.toFixed(1)} A`], ['指令 I*', `${mag.Iref.toFixed(1)} A`], ['斩波电压', `${mag.U.toFixed(0)} V`],
    ['B/B₀', `${B.toFixed(2)}`], ['铜耗', `${(mag.Pcu / 1e3).toFixed(1)} kW`], ['状态', mag.sat ? '电流饱和' : md.Fc > 0 ? '滑橇支承' : mag.nAct < mag.nCirc ? '冗余运行' : '闭环悬浮'],
  ];
  const cw = (W - 12) / 3, y0 = H - 34;
  g.fillStyle = 'rgba(255,255,255,0.04)'; g.fillRect(4, y0 - 14, W - 8, 42);
  rows.forEach(([k, v], i) => {
    const x = 8 + (i % 3) * cw, y = y0 + Math.floor(i / 3) * 18;
    text(g, k, x, y, COL.text, 'left');
    text(g, v, x + cw - 10, y, '#fff', 'right', MONO);
  });
}

// ---------------- EDS 侧视：零磁通 8 字线圈 + 超导磁体 ----------------
function drawEDS(g, sim, t) {
  const W = g.W, H = g.H, E = sim.P.eds, T = sim.train;
  const car = T.cars[sim.selCar] || T.cars[0];
  const md = car.mods[0];
  const v = Math.abs(T.v);
  const kz = 1.6; // px/mm
  const cy = H * 0.46;
  const pitch = 64;
  const scroll = ((T.s * 12) % pitch + pitch) % pitch;
  // 线圈（地面）
  const x = (v / E.vc), cur = md.dz * x / Math.sqrt(1 + x * x) * md.health;
  const Iv = Math.min(1, Math.abs(cur) / 0.05);
  for (let k = -1; k < W / pitch + 1; k++) {
    const x0 = k * pitch - scroll * Math.sign(T.v || 1) + 8;
    g.strokeStyle = '#c98b4a'; g.lineWidth = 2;
    g.strokeRect(x0, cy - 58, pitch - 12, 54);
    g.strokeRect(x0, cy + 4, pitch - 12, 54);
    // 与磁体重叠处电流
    const dx = x0 + (pitch - 12) / 2 - W * 0.45;
    const near = Math.exp(-(dx * dx) / (2 * 60 * 60));
    if (Iv * near > 0.05) {
      g.fillStyle = `rgba(255,80,60,${0.5 * Iv * near})`; g.fillRect(x0, cy - 58, pitch - 12, 54);
      g.fillStyle = `rgba(60,120,255,${0.5 * Iv * near})`; g.fillRect(x0, cy + 4, pitch - 12, 54);
    }
  }
  g.setLineDash([5, 4]); g.strokeStyle = 'rgba(255,255,255,0.5)';
  g.beginPath(); g.moveTo(0, cy); g.lineTo(W, cy); g.stroke(); g.setLineDash([]);
  text(g, '零磁通线', 6, cy - 4, COL.text);
  // 超导磁体（车载），位于零磁通线下方 Δz
  const mw = 150, mh = 46;
  const my = cy + md.dz * 1000 * kz - mh / 2;
  const mx = W * 0.45 - mw / 2;
  g.fillStyle = 'rgba(160,190,215,0.85)'; g.fillRect(mx, my, mw, mh);
  g.fillStyle = md.health > 0.5 ? '#1c3b5a' : '#5a1c1c';
  for (let k = 0; k < 4; k++) g.fillRect(mx + 6 + k * 36, my + 6, 30, mh - 12);
  text(g, md.health < 0.99 ? `失超 ${(md.health * 100).toFixed(0)}%` : '超导磁体 N S N S', mx + mw / 2, my + mh / 2 + 4, '#fff', 'center', 'bold 11px sans-serif');
  // Δz 标注
  g.strokeStyle = COL.cyan;
  g.beginPath(); g.moveTo(mx + mw + 10, cy); g.lineTo(mx + mw + 10, my + mh / 2); g.stroke();
  text(g, `Δz = ${(md.dz * 1000).toFixed(1)} mm`, mx + mw + 16, (cy + my + mh / 2) / 2 + 4, COL.cyan, 'left', 'bold 12px monospace');
  // 力
  const Wb = (car.m * G) / car.mods.length;
  arrow(g, mx + mw / 2, my + mh + 40, mx + mw / 2, my + mh + 40 - Math.min(60, (md.Fz / Wb) * 40), COL.pink, 3);
  text(g, `悬浮力 ${(md.Fz / 1e3).toFixed(0)} kN`, mx + mw / 2 + 8, my + mh + 36, COL.pink);
  const dl = Math.min(80, (md.Fd / Wb) * 400);
  arrow(g, mx - 6, my + mh / 2, mx - 6 - dl * Math.sign(T.v || 1), my + mh / 2, COL.amber, 3);
  text(g, `磁阻力 ${(md.Fd / 1e3).toFixed(1)} kN`, 6, H - 8, COL.amber);
  text(g, T.gear > 0.5 ? (md.Fw > 0 ? '车轮支承' : '车轮放下（未着地）') : '车轮收起', W - 8, H - 8, T.gear > 0.5 ? COL.amber : COL.green, 'right');
  text(g, `v/v꜀ = ${x.toFixed(2)}   K = ${(md.K / 1e6).toFixed(2)} MN/m`, W - 8, 14, '#fff', 'right', MONO);
}

export function drawLev(cv, sim, t) {
  const g = ctx2d(cv); if (!g) return;
  if (sim.type === 'EMS') drawEMS(g, sim, t); else drawEDS(g, sim, t);
}

// ---------------- 特性曲线 ----------------
export function drawLevCurve(cv, sim) {
  const g = ctx2d(cv); if (!g) return;
  const box = { x: 44, y: 18, w: g.W - 54, h: g.H - 36 };
  const T = sim.train;
  const car = T.cars[sim.selCar] || T.cars[0];
  if (sim.type === 'EMS') {
    const md = car.mods[0], mag = md.mag, L = sim.P.lev;
    const Wm = (car.m * G) / car.mods.length / 1e3;
    const ax = new Axes(g, box, [4, 24], [0, Wm * 2.6]);
    ax.grid({ xLabel: '磁隙 g / mm', yLabel: '力 kN', yStep: Math.ceil(Wm / 50) * 50 });
    const I = Math.max(mag.I, 1);
    ax.line(81, (i) => 4 + i * 0.25, (i) => mag.forceAt(I, (4 + i * 0.25) / 1000) / 1e3, COL.pink, { width: 2 });
    ax.line(2, (i) => (i ? 24 : 4), () => Wm, 'rgba(255,255,255,0.5)', { dash: [4, 3], width: 1 });
    // 控制器“等效弹簧”：F* = F_ff + Kp·(g − g_ref)
    ax.line(2, (i) => (i ? 24 : 4), (i) => (Wm * 1e3 + L.Kp * (((i ? 24 : 4) - L.g0 * 1000) / 1000)) / 1e3, COL.green, { width: 1.2, dash: [2, 3] });
    const gx = md.gap * 1000, fy = md.Fm / 1e3;
    g.fillStyle = '#fff'; g.beginPath(); g.arc(ax.X(gx), ax.Y(fy), 4, 0, 7); g.fill();
    const k = (-2 * md.Fm) / Math.max(md.gap, 1e-3) / 1e6; // kN/mm
    legend(g, box.x + box.w * 0.3, box.y + 12, [[`F(g), I=${I.toFixed(0)}A`, COL.pink], ['载荷', 'rgba(255,255,255,0.5)', [4, 3]], ['控制刚度', COL.green, [2, 3]]]);
    text(g, `开环 ∂F/∂g = ${k.toFixed(1)} kN/mm < 0 → 本质不稳定`, box.x + box.w - 4, box.y + box.h - 6, COL.amber, 'right');
  } else {
    const E = sim.P.eds, Kinf = T.Kinf;
    const Wb = (car.m * G) / car.mods.length;
    const vTop = sim.P.ops.vDesign * 3.6;
    const ax = new Axes(g, box, [0, vTop], [0, 1.6]);
    ax.grid({ xLabel: 'v km/h', yLabel: 'F / W', yStep: 0.4 });
    const n = 160;
    const V = (i) => (i / n) * vTop;
    ax.line(n + 1, V, (i) => edsForces(V(i) / 3.6, E.dzWheel - T.tireDefl, E, Kinf).Fz / Wb, COL.pink, { width: 1.8 });
    // 平衡状态下的磁阻力（悬浮时 Δz = W/K，着轮时 Δz = Δz_w）
    const drag = (v) => {
      const f = edsForces(v, 1, E, Kinf);
      const dzEq = f.K > 0 ? Wb / f.K : Infinity;
      const dz = Math.min(E.dzWheel - T.tireDefl, dzEq);
      return (edsForces(v, dz, E, Kinf).Fd / Wb) * 10;
    };
    ax.line(n + 1, V, (i) => drag(V(i) / 3.6), COL.amber, { width: 1.8 });
    ax.line(2, (i) => (i ? vTop : 0), () => 1, 'rgba(255,255,255,0.5)', { dash: [4, 3], width: 1 });
    const vl = edsLiftoffSpeed(Wb, { ...E, dzWheel: E.dzWheel - T.tireDefl }, Kinf) * 3.6;
    if (isFinite(vl)) { g.strokeStyle = COL.green; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(ax.X(vl), box.y); g.lineTo(ax.X(vl), box.y + box.h); g.stroke(); g.setLineDash([]); text(g, `起浮 ${vl.toFixed(0)} km/h`, ax.X(vl) + 4, box.y + 12, COL.green); }
    const v = Math.abs(T.v) * 3.6;
    g.fillStyle = '#fff'; g.beginPath(); g.arc(ax.X(v), ax.Y(drag(v / 3.6)), 4, 0, 7); g.fill();
    legend(g, box.x + box.w * 0.3, box.y + 12, [['轮上最大悬浮力', COL.pink], ['磁阻力×10', COL.amber], ['车重', 'rgba(255,255,255,0.5)', [4, 3]]]);
  }
}

// ---------------- LSM 车体坐标系示意 ----------------
//  地面坐标 X = x + s(t)，同步时 ωt = π·s/τ → B = cos(πx/τ − δ)：在车体坐标系中静止
export function drawLsmStrip(cv, sim, dt) {
  const g = ctx2d(cv); if (!g) return;
  const W = g.W, H = g.H, L = sim.lsm.out, P = sim.P.lsm;
  const T = sim.train;
  const tauPx = 46, slot = tauPx / 3;
  const vdir = Math.sign(T.v);
  // 慢放：定子相对车体以 −v 移动，显示速度限制在 1.5 极距/s
  const vis = (Math.min(Math.abs(T.v), 1.5 * P.polePitch) / P.polePitch) * tauPx;
  sim._stripOff = (((sim._stripOff || 0) + vis * vdir * dt) % (tauPx * 6) + tauPx * 6) % (tauPx * 6);
  const off = sim._stripOff;
  const sy = 26, sh = 30;
  g.fillStyle = '#3b424b'; g.fillRect(0, sy, W, sh);
  const on = L.I > 1;
  const cols = ['#e05050', '#e0c040', '#4d8dff'];
  const delta = (L.delta || 0) * (vdir || 1);
  for (let k = -3; k < W / slot + 21; k++) {
    const x = k * slot - off;
    if (x < -slot || x > W + slot) continue;
    const ph = ((k % 3) + 3) % 3;
    const val = on ? Math.cos((Math.PI * (x + slot / 2 - W / 2)) / tauPx - delta - Math.PI / 2) : 0;
    g.fillStyle = '#1d2227'; g.fillRect(x + slot * 0.25, sy + sh - 14, slot * 0.5, 14);
    g.fillStyle = on ? cols[ph] : '#555';
    g.globalAlpha = on ? 0.25 + 0.75 * Math.abs(val) : 0.6;
    g.beginPath(); g.arc(x + slot * 0.5, sy + sh - 7, 3.5, 0, 7); g.fill();
    if (on && Math.abs(val) > 0.5) text(g, val > 0 ? '⊙' : '⊗', x + slot * 0.5, sy + 12, '#fff', 'center', '10px sans-serif');
    g.globalAlpha = 1;
  }
  // 行波磁场（车体坐标系中静止，滞后 δ）
  g.strokeStyle = COL.cyan; g.lineWidth = 2;
  g.beginPath();
  const amp = on ? 0.35 + 0.65 * Math.min(1, L.I / P.Imax) : 0.25;
  for (let x = 0; x <= W; x += 3) {
    const y = sy + sh + 16 - 12 * amp * Math.cos((Math.PI * (x - W / 2)) / tauPx - delta);
    if (x === 0) g.moveTo(x, y); else g.lineTo(x, y);
  }
  g.stroke();
  // 车载励磁磁极
  const ry = sy + sh + 34;
  for (let k = -2; k < W / tauPx + 2; k++) {
    const x = W / 2 + (k - 0.5) * tauPx;
    const N = ((k % 2) + 2) % 2 === 0;
    g.fillStyle = N ? '#c0392b' : '#2d6cdf';
    g.fillRect(x + 3, ry, tauPx - 6, 22);
    text(g, N ? 'N' : 'S', x + tauPx / 2, ry + 15, '#fff', 'center', 'bold 11px sans-serif');
  }
  text(g, '定子电流 ⊙⊗（地面，相对车体后移）', 4, sy - 6, COL.text);
  text(g, sim.type === 'EMS' ? '励磁 = 悬浮电磁铁（车体坐标系·慢放）' : '励磁 = 超导磁体（车体坐标系·慢放）', 4, H - 6, COL.text);
  text(g, `δ = ${((delta * 180) / Math.PI).toFixed(1)}°  f = ${L.f.toFixed(1)} Hz`, W - 6, sy - 6, COL.cyan, 'right', MONO);
  if (on && Math.abs(L.F) > 1) {
    const s = Math.sign(L.F);
    arrow(g, W - 70, H - 22, W - 70 + 50 * s, H - 22, s * (vdir || sim.dir) >= 0 ? COL.green : COL.amber, 2.5);
    text(g, s * (vdir || sim.dir) >= 0 ? '推力' : '制动力', W - 45, H - 30, COL.text, 'center');
  }
}

// ---------------- 相量图 ----------------
export function drawPhasor(cv, sim) {
  const g = ctx2d(cv); if (!g) return;
  const W = g.W, H = g.H, L = sim.lsm.out, P = sim.P.lsm;
  const I = L.I * (L.mode === '再生制动' ? -1 : 1);
  const E = L.E, R = sim.lsm.R, X = L.X;
  const Umax = P.Umax;
  const k = (W * 0.72) / Umax;
  const ox = 16, oy = H - 30;
  g.strokeStyle = 'rgba(255,255,255,0.1)'; g.beginPath(); g.arc(ox, oy, Umax * k, -Math.PI / 2, 0); g.stroke();
  text(g, `U_max ${(Umax / 1e3).toFixed(1)} kV`, ox + Umax * k * 0.72, oy - Umax * k * 0.72, COL.text, 'left');
  const e = [ox + E * k, oy];
  arrow(g, ox, oy, e[0], e[1], COL.green, 2);
  const r = [e[0] + R * I * k, e[1]];
  arrow(g, e[0], e[1], r[0], r[1], COL.amber, 2, 5);
  const x = [r[0], r[1] - X * I * k];
  arrow(g, r[0], r[1], x[0], x[1], COL.violet, 2, 5);
  arrow(g, ox, oy, x[0], x[1], COL.cyan, 2.5);
  text(g, 'E', e[0] - 4, e[1] + 14, COL.green, 'center');
  text(g, 'U', (ox + x[0]) / 2 - 8, (oy + x[1]) / 2 - 4, COL.cyan);
  text(g, 'jX·I', x[0] + 4, (r[1] + x[1]) / 2, COL.violet);
  text(g, '相量图（每相）', 6, 14, COL.white);
  text(g, `E ${(E / 1e3).toFixed(2)} kV  U ${(L.U / 1e3).toFixed(2)} kV`, 6, 28, COL.text, 'left', MONO);
  text(g, `cosφ ${L.pf.toFixed(3)}  δ ${((L.delta * 180) / Math.PI).toFixed(1)}°`, 6, 42, COL.text, 'left', MONO);
}

// ---------------- 牵引特性 ----------------
export function drawTraction(cv, sim) {
  const g = ctx2d(cv); if (!g) return;
  const P = sim.P, T = sim.train, lsm = sim.lsm;
  const vTop = P.ops.vDesign * 3.6 * 1.05;
  const box = { x: 36, y: 18, w: g.W - 42, h: g.H - 36 };
  const F0 = P.lsm.kF * P.lsm.Imax / 1e3;
  const ax = new Axes(g, box, [0, vTop], [0, F0 * 1.15]);
  ax.grid({ xLabel: 'km/h', yLabel: '牵引特性 kN', xStep: 200 });
  const ex = sim.type === 'EMS' ? Math.max(0.5, T.agg ? T.agg.excit : 1) : 1;
  const n = 120, V = (i) => (i / n) * vTop;
  ax.line(n + 1, V, (i) => lsm.envelope(V(i) / 3.6, ex).mot / 1e3, COL.cyan, { width: 1.8 });
  ax.line(n + 1, V, (i) => lsm.envelope(V(i) / 3.6, ex).gen / 1e3, COL.violet, { width: 1, dash: [3, 3] });
  const res = (v) => {
    let r = 0.5 * RHO_AIR * P.resist.CdA * v * v;
    if (sim.type === 'EMS') r += P.resist.eddyRef * Math.sqrt(v / P.resist.eddyVref) + (v > P.power.lgOn ? (P.power.auxPerCar * T.cars.length * 1.6) / (v * P.power.lgEta) : 0);
    return r / 1e3;
  };
  ax.line(n + 1, V, (i) => res(V(i) / 3.6), COL.amber, { width: 1.4 });
  const v = Math.abs(T.v) * 3.6;
  g.fillStyle = '#fff'; g.beginPath(); g.arc(ax.X(v), ax.Y(Math.abs(lsm.out.F) / 1e3), 4, 0, 7); g.fill();
  legend(g, box.x + 6, box.y + box.h * 0.42, [['F_max', COL.cyan]]);
  legend(g, box.x + 6, box.y + box.h * 0.42 + 14, [['明线阻力', COL.amber]]);
}

// ---------------- 纵向力分解 ----------------
export function drawForceBars(cv, sim) {
  const g = ctx2d(cv); if (!g) return;
  const l = sim.last, d = sim.dir, ems = sim.type === 'EMS';
  const sv = Math.sign(sim.train.v) || d;
  const along = (F) => F * d;         // 沿运行方向
  const items = [
    ['LSM 推力/再生', along(l.Flsm || 0), COL.cyan],
    ['气动阻力', -sv * d * l.Faero, COL.amber],
    [ems ? '涡流阻力' : '零磁通磁阻力', -sv * d * l.Fmag, COL.pink],
    [ems ? '直线发电机阻力' : '车轮滚动阻力', -sv * d * (ems ? l.Flg : l.Froll), COL.violet],
    [ems ? '滑橇摩擦' : '紧急滑橇', -sv * d * l.Fskid, COL.red],
    [ems ? '涡流制动' : '车轮制动', -sv * d * l.Fbrake, COL.red],
    ['坡道分力', along(l.Fgrade || 0), COL.green],
  ];
  const net = items.reduce((a, it) => a + it[1], 0);
  items.push(['合力', net, '#fff']);
  let m = 20e3;
  for (const it of items) m = Math.max(m, Math.abs(it[1]));
  const lw = 104, x0 = lw + (g.W - lw - 60) / 2, half = (g.W - lw - 60) / 2;
  const rh = (g.H - 10) / items.length;
  g.strokeStyle = 'rgba(255,255,255,0.3)'; g.beginPath(); g.moveTo(x0, 4); g.lineTo(x0, g.H - 4); g.stroke();
  items.forEach(([name, F, col], i) => {
    const y = 6 + i * rh;
    text(g, name, 6, y + rh / 2 + 4, COL.text);
    const w = (F / m) * half;
    g.fillStyle = col; g.globalAlpha = 0.85;
    g.fillRect(Math.min(x0, x0 + w), y + 3, Math.abs(w), rh - 7);
    g.globalAlpha = 1;
    text(g, `${(F / 1e3).toFixed(1)}`, g.W - 4, y + rh / 2 + 4, '#fff', 'right', MONO);
  });
}

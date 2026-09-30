// =============================================================
//  实时曲线：v-s 运行曲线、悬浮间隙-时间、力/功率-时间、速度表、线路纵断面条
// =============================================================
import { ctx2d, Axes, COL, legend, text, MONO, FONT } from './canvas.js';

const KM = 3.6;

// ---------------- v–s 运行曲线 ----------------
export function drawVS(cv, sim) {
  const g = ctx2d(cv); if (!g) return;
  const pr = sim.profile, L = sim.line.length, d = sim.dir;
  const vTop = Math.ceil((sim.P.ops.vDesign * KM) / 100) * 100;
  const box = { x: 36, y: 16, w: g.W - 44, h: g.H - 34 };
  const ax = new Axes(g, box, [0, L / 1000], [0, vTop]);
  ax.grid({ xLabel: '里程 km', yLabel: '速度 km/h', yStep: 100 });
  const N = pr.N, step = Math.max(1, Math.floor(N / box.w));
  const X = (i) => (i * 2) / 1000;
  ax.line(N, X, (i) => pr.ssp[i] * KM, COL.grey, { width: 1.2, step });
  ax.line(N, X, (i) => pr.atp[d][i] * KM, COL.red, { width: 1, dash: [4, 3], step });
  if (pr.plan && pr.plan[d]) ax.line(N, X, (i) => (pr.plan[d][i] > 0 ? pr.plan[d][i] * KM : NaN), COL.amber, { width: 1, dash: [2, 3], step });
  const tr = sim.trip;
  if (tr.s.length > 1) ax.line(tr.s.length, (i) => tr.s[i] / 1000, (i) => tr.v[i] * KM, COL.cyan, { width: 2 });
  // 当前点
  const px = ax.X(sim.train.s / 1000), py = ax.Y(Math.abs(sim.train.v) * KM);
  g.fillStyle = '#fff'; g.beginPath(); g.arc(px, py, 3.5, 0, 7); g.fill();
  // 车站
  for (const st of sim.line.stations) {
    const x = ax.X(st.s / 1000);
    g.fillStyle = COL.text; g.fillRect(x - 0.5, box.y + box.h - 6, 1, 6);
  }
  legend(g, box.x + 80, 8, [['SSP 限速', COL.grey], ['ATP 防护', COL.red, [4, 3]], ['计划曲线', COL.amber, [2, 3]], ['实际', COL.cyan]]);
}

// ---------------- 悬浮间隙–时间 ----------------
export function drawGap(cv, sim) {
  const g = ctx2d(cv); if (!g) return;
  const rec = sim.rec, win = 20;
  const n = Math.min(rec.n, Math.round(win / 0.05));
  const box = { x: 40, y: 16, w: g.W - 48, h: g.H - 34 };
  const ch = rec.ch;
  const ems = sim.type === 'EMS';
  const keys = ['g0', 'g1', 'g2', 'g3'].slice(0, sim.P.vehicle.nMod);
  let lo = Infinity, hi = -Infinity;
  const idx = [];
  rec.forEach((i) => idx.push(i), n);
  for (const i of idx) for (const k of keys) { const v = ch[k][i] * 1000; if (isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }
  if (!isFinite(lo)) { lo = 0; hi = 1; }
  if (ems) { lo = Math.min(lo, 9.5); hi = Math.max(hi, 10.5); } else { lo = Math.min(lo, 30); hi = Math.max(hi, 90); }
  const pad = (hi - lo) * 0.12;
  const t1 = idx.length ? ch.t[idx[idx.length - 1]] : 0;
  const ax = new Axes(g, box, [t1 - win, t1], [lo - pad, hi + pad]);
  ax.grid({ xLabel: '时间 s', yLabel: ems ? `第${sim.selCar + 1}车 各模块磁隙 mm` : `第${sim.selCar + 1}车 各转向架离地高度 mm`, xFmt: (v) => v.toFixed(0), yFmt: (v) => (hi - lo > 5 ? v.toFixed(0) : v.toFixed(1)) });
  if (ems) ax.line(2, (i) => (i ? t1 : t1 - win), () => sim.P.lev.g0 * 1000, 'rgba(255,255,255,0.35)', { dash: [3, 3], width: 1 });
  const cols = [COL.cyan, COL.amber, COL.green, COL.pink];
  keys.forEach((k, j) => ax.line(idx.length, (i) => ch.t[idx[i]], (i) => ch[k][idx[i]] * 1000, cols[j], { width: 1.4 }));
  legend(g, box.x + 150, 8, keys.map((k, j) => [ems ? `M${j + 1}` : `B${j + 1}`, cols[j]]));
}

// ---------------- 力 / 功率–时间 ----------------
export function drawForce(cv, sim) {
  const g = ctx2d(cv); if (!g) return;
  const rec = sim.rec, win = 60;
  const n = Math.min(rec.n, Math.round(win / 0.05));
  const idx = [];
  rec.forEach((i) => idx.push(i), n);
  const ch = rec.ch;
  let fm = 50, pm = 5;
  for (const i of idx) { fm = Math.max(fm, Math.abs(ch.Flsm[i]) / 1e3, Math.abs(ch.Fres[i]) / 1e3); pm = Math.max(pm, Math.abs(ch.Pgrid[i]) / 1e6); }
  fm = Math.ceil(fm / 50) * 50; pm = Math.ceil(pm / 5) * 5;
  const box = { x: 40, y: 16, w: g.W - 78, h: g.H - 34 };
  const t1 = idx.length ? ch.t[idx[idx.length - 1]] : 0;
  const ax = new Axes(g, box, [t1 - win, t1], [-fm, fm]);
  ax.grid({ xLabel: '时间 s', yLabel: '力 kN', xFmt: (v) => v.toFixed(0), yRight: [-pm, pm, (v) => v + ' MW'] });
  ax.line(idx.length, (i) => ch.t[idx[i]], (i) => ch.Flsm[idx[i]] / 1e3, COL.cyan, { width: 1.6 });
  ax.line(idx.length, (i) => ch.t[idx[i]], (i) => -ch.Fres[idx[i]] / 1e3, COL.amber, { width: 1.3 });
  ax.line(idx.length, (i) => ch.t[idx[i]], (i) => (ch.Pgrid[idx[i]] / 1e6) * (fm / pm), COL.violet, { width: 1.3 });
  legend(g, box.x + 36, 8, [['LSM 推力', COL.cyan], ['−总阻力', COL.amber], ['电网功率', COL.violet]]);
}

// ---------------- 速度表 ----------------
export function drawSpeedo(cv, sim) {
  const g = ctx2d(cv); if (!g) return;
  const W = g.W, cx = W / 2, cy = W / 2 + 6, R = W * 0.42;
  const vTop = Math.ceil((sim.P.ops.vDesign * KM) / 50) * 50;
  const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
  const A = (v) => a0 + (a1 - a0) * Math.min(1, Math.max(0, v / vTop));
  const T = sim.train, v = Math.abs(T.v) * KM;
  g.save();
  g.beginPath(); g.arc(cx, cy, R + 14, 0, 7); g.fillStyle = 'rgba(8,14,24,0.78)'; g.fill();
  g.strokeStyle = 'rgba(120,190,230,0.25)'; g.lineWidth = 1; g.stroke();
  g.lineCap = 'round';
  g.lineWidth = 9; g.strokeStyle = 'rgba(255,255,255,0.08)';
  g.beginPath(); g.arc(cx, cy, R, a0, a1); g.stroke();
  // ATP 以上红区
  const vAtp = (sim.vAtp || 0) * KM;
  if (vAtp > 0) { g.strokeStyle = 'rgba(255,90,90,0.45)'; g.beginPath(); g.arc(cx, cy, R, A(vAtp), a1); g.stroke(); }
  const grad = g.createLinearGradient(cx - R, 0, cx + R, 0);
  grad.addColorStop(0, '#1b8fc0'); grad.addColorStop(1, '#35d0ff');
  g.strokeStyle = grad;
  g.beginPath(); g.arc(cx, cy, R, a0, A(v)); g.stroke();
  // 刻度
  g.lineCap = 'butt';
  for (let k = 0; k <= vTop; k += 25) {
    const a = A(k), big = k % 100 === 0;
    const r0 = R - (big ? 18 : 12), r1 = R - 7;
    g.strokeStyle = big ? '#cfe3f0' : 'rgba(200,220,235,0.4)'; g.lineWidth = big ? 2 : 1;
    g.beginPath(); g.moveTo(cx + r0 * Math.cos(a), cy + r0 * Math.sin(a)); g.lineTo(cx + r1 * Math.cos(a), cy + r1 * Math.sin(a)); g.stroke();
    if (big) text(g, String(k), cx + (R - 30) * Math.cos(a), cy + (R - 30) * Math.sin(a) + 4, COL.text, 'center', FONT);
  }
  const mark = (val, col, len = 16) => {
    if (!isFinite(val) || val <= 0) return;
    const a = A(val);
    g.strokeStyle = col; g.lineWidth = 3;
    g.beginPath(); g.moveTo(cx + (R + 6) * Math.cos(a), cy + (R + 6) * Math.sin(a)); g.lineTo(cx + (R - len + 6) * Math.cos(a), cy + (R - len + 6) * Math.sin(a)); g.stroke();
  };
  mark(sim.profile.sspAt(T.s) * KM, COL.amber);
  mark(vAtp, COL.red);
  if (sim.mode === 'ATO' && sim.phase === 'RUN') mark((sim.ato.vRef || 0) * KM, COL.green, 12);
  text(g, String(Math.round(v)), cx, cy + 10, '#fff', 'center', 'bold 44px "Segoe UI",sans-serif');
  text(g, 'km/h', cx, cy + 30, COL.cyan, 'center', FONT);
  text(g, `${(Math.abs(T.v)).toFixed(1)} m/s`, cx, cy - 34, COL.text, 'center', MONO);
  // 加速度条
  const a = sim.dir * T.a, bw = R * 1.1, by = cy + R * 0.62;
  g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(cx - bw / 2, by, bw, 6);
  const ka = Math.max(-1, Math.min(1, a / 1.5));
  g.fillStyle = ka >= 0 ? COL.cyan : COL.amber;
  g.fillRect(cx, by, (bw / 2) * ka, 6);
  g.fillStyle = '#fff'; g.fillRect(cx - 0.5, by - 2, 1, 10);
  text(g, `${a >= 0 ? '+' : ''}${a.toFixed(2)} m/s²`, cx, by + 20, COL.text, 'center', MONO);
  g.restore();
}

// ---------------- 线路纵断面条 ----------------
export function drawLineMap(cv, sim) {
  const g = ctx2d(cv); if (!g) return;
  const line = sim.line, L = line.length;
  const box = { x: 4, y: 12, w: g.W - 8, h: g.H - 16 };
  const X = (s) => box.x + (s / L) * box.w;
  let zmin = Infinity, zmax = -Infinity;
  for (let i = 0; i < line.N; i += 50) { zmin = Math.min(zmin, line.z[i]); zmax = Math.max(zmax, line.z[i]); }
  zmin = Math.min(0, zmin); zmax += 10;
  const Y = (z) => box.y + box.h - ((z - zmin) / (zmax - zmin)) * box.h * 0.8;
  // 隧道
  for (const [a, b] of line.tunnels) { g.fillStyle = 'rgba(120,95,60,0.35)'; g.fillRect(X(a), box.y, X(b) - X(a), box.h); }
  // 曲线段
  for (const sg of line.segs) if (sg.kind === '圆曲线') { g.fillStyle = 'rgba(177,140,255,0.18)'; g.fillRect(X(sg.s0), box.y + box.h - 4, X(sg.s1) - X(sg.s0), 4); }
  // 纵断面
  g.beginPath(); g.moveTo(X(0), box.y + box.h);
  for (let i = 0; i < line.N; i += 20) g.lineTo(X(i * line.ds), Y(line.z[i]));
  g.lineTo(X(L), box.y + box.h); g.closePath();
  g.fillStyle = 'rgba(120,170,200,0.18)'; g.fill();
  g.strokeStyle = 'rgba(160,200,230,0.6)'; g.lineWidth = 1; g.stroke();
  // 通电定子分段
  const secs = sim.activeSections(), Ls = sim.P.lsm.sectionLen;
  if (sim.lsm.out.I > 1) for (const k of secs) { g.fillStyle = 'rgba(53,208,255,0.35)'; g.fillRect(X(k * Ls), box.y, Math.max(2, X(Ls) - X(0)), box.h); }
  // 车站
  g.font = FONT;
  for (const st of line.stations) {
    const x = X(st.s);
    g.fillStyle = '#fff'; g.fillRect(x - 1, box.y, 2, box.h);
    g.textAlign = st.s < L / 2 ? 'left' : 'right';
    g.fillStyle = COL.white; g.fillText(st.name, x + (st.s < L / 2 ? 5 : -5), box.y + 10);
  }
  // 公里标
  g.fillStyle = COL.text; g.textAlign = 'center';
  for (let km = 5; km * 1000 < L; km += 5) { g.fillRect(X(km * 1000), box.y + box.h - 3, 1, 3); g.fillText(km, X(km * 1000), box.y + box.h - 5); }
  // 列车
  const T = sim.train;
  const x0 = X(T.s - T.length / 2), x1 = X(T.s + T.length / 2);
  const ty = Y(line.elev(T.s));
  g.fillStyle = COL.amber;
  g.fillRect(x0 - 1, ty - 5, Math.max(4, x1 - x0 + 2), 6);
  g.beginPath();
  const xh = sim.dir > 0 ? x1 + 2 : x0 - 2;
  g.moveTo(xh + sim.dir * 7, ty - 2); g.lineTo(xh, ty - 7); g.lineTo(xh, ty + 3); g.fill();
}

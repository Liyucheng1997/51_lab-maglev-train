// =============================================================
//  列车运行控制：静态限速曲线(SSP) / 常用制动包络 / ATP 防护曲线 / ATO 速度控制
//  SSP：曲线限速 v ≤ √((g·tanφ + a_q)/κ)，竖曲线 v ≤ √(a_v/κ_v)，按车长取窗口最小并向下取整到 5 km/h
//  包络：自停车点反推 v(s) = min(SSP, √(v(s+Δs)² + 2bΔs))
// =============================================================
import { G, clamp } from '../core/util.js';

const DS = 2;   // 曲线离散步长 m

export class SpeedProfile {
  constructor(line, P, trainLen, vCap) {
    this.line = line; this.P = P; this.trainLen = trainLen; this.vCap = vCap;
    const N = Math.floor(line.length / DS) + 1;
    this.N = N;
    const raw = new Float32Array(N);
    for (let i = 0; i < N; i++) raw[i] = line.staticLimit(i * DS, P.ops, vCap);
    // 列车长度窗口取最小（整列车离开限速区前不得提速）
    const half = Math.ceil((trainLen / 2 + 10) / DS);
    const ssp = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      let m = Infinity;
      const a = Math.max(0, i - half), b = Math.min(N - 1, i + half);
      for (let k = a; k <= b; k++) if (raw[k] < m) m = raw[k];
      ssp[i] = Math.floor((m * 3.6) / 5 + 1e-6) * 5 / 3.6;
    }
    this.raw = raw;
    this.ssp = ssp;
    const st = line.stations;
    this.stops = { 1: st[st.length - 1].s, [-1]: st[0].s };
    const ops = P.ops;
    this.env = { 1: this._envelope(1, this.stops[1], ops.bService, ssp, 0) };
    this.env[-1] = this._envelope(-1, this.stops[-1], ops.bService, ssp, 0);
    // ATP：超速容许 +5% 且紧急制动率打折，危险点 = 停车点外 60 m
    const atpSsp = ssp.map((v) => v * 1.05 + 8 / 3.6);
    const bA = ops.bEmergency * 0.85;
    this.atp = { 1: this._envelope(1, this.stops[1] + 60, bA, atpSsp, 3), [-1]: this._envelope(-1, this.stops[-1] - 60, bA, atpSsp, 3) };
  }

  _envelope(dir, sStop, b, ssp, vEnd) {
    const N = this.N;
    const env = new Float32Array(N);
    const iS = clamp(Math.round(sStop / DS), 0, N - 1);
    if (dir > 0) {
      for (let i = iS; i < N; i++) env[i] = vEnd;
      env[iS] = vEnd;
      for (let i = iS - 1; i >= 0; i--) env[i] = Math.min(ssp[i], Math.sqrt(env[i + 1] ** 2 + 2 * b * DS));
    } else {
      for (let i = 0; i <= iS; i++) env[i] = vEnd;
      for (let i = iS + 1; i < N; i++) env[i] = Math.min(ssp[i], Math.sqrt(env[i - 1] ** 2 + 2 * b * DS));
    }
    return env;
  }

  _at(arr, s) {
    const x = clamp(s, 0, this.line.length) / DS;
    const i = Math.min(this.N - 2, Math.floor(x));
    return arr[i] + (arr[i + 1] - arr[i]) * (x - i);
  }
  sspAt(s) { return this._at(this.ssp, s); }
  envAt(dir, s) { return this._at(this.env[dir], s); }
  atpAt(dir, s) { return this._at(this.atp[dir], s); }

  /** 以牵引能力 aCap(v) 前推，得到计划运行曲线与预计运行时分 */
  buildPlan(dir, aCap) {
    const N = this.N, env = this.env[dir];
    const plan = new Float32Array(N);
    const i0 = clamp(Math.round(this.stops[-dir] / DS), 0, N - 1);
    const i1 = clamp(Math.round(this.stops[dir] / DS), 0, N - 1);
    let v = 0, t = 0;
    const step = dir > 0 ? 1 : -1;
    for (let i = i0; i !== i1 + step; i += step) {
      const a = aCap(v);
      const vn = Math.min(env[i], Math.sqrt(v * v + 2 * Math.max(0, a) * DS));
      if (i !== i0) t += (2 * DS) / Math.max(0.3, v + vn);
      v = i === i0 ? 0 : vn;
      plan[i] = v;
    }
    this.plan = this.plan || {};
    this.plan[dir] = plan;
    this.planTime = this.planTime || {};
    this.planTime[dir] = t;
    return t;
  }
  planAt(dir, s) { return this.plan && this.plan[dir] ? this._at(this.plan[dir], s) : 0; }
}

// -------------------------------------------------------------
export class ATO {
  constructor(P) {
    this.P = P;
    this.aCmd = 0;
    this.Kv = 0.45;          // 速度误差增益 1/s
    this.phase = '—';
  }
  reset() { this.aCmd = 0; }

  /**
   * @returns 沿运行方向的期望加速度 aCmd 与参考速度 vRef
   */
  control(dt, st) {
    const ops = this.P.ops;
    const { s, v, dir, profile } = st;
    const u = dir * v;
    const dStop = dir * (profile.stops[dir] - s);
    const vEnv = profile.envAt(dir, s);
    const la = Math.max(4, u * 0.6);
    const vAhead = profile.envAt(dir, s + dir * la);
    let margin = Math.min(0.8, 0.008 * vEnv + 0.15);
    margin *= clamp(dStop / 60, 0, 1);
    const vRef = Math.max(0, vEnv - margin);
    const aff = ((vAhead - vEnv) / la) * Math.max(u, 0.5);
    let a = aff + this.Kv * (vRef - u);
    let jerk = ops.jerk;
    // 精确停车：以“恰好停于停车点”所需减速度 a = −u²/(2d) 为前馈
    const final = dStop < 40 && u > 0;
    if (final) {
      const d = Math.max(dStop, 0.02);
      const vS = Math.sqrt(2 * ops.bService * d);
      a = -(u * u) / (2 * d) + 0.6 * (vS - u);
      if (dStop < 0.03) a = -ops.bService;
      jerk = ops.jerk * 3;
    }
    a = clamp(a, -ops.bService * 1.2, ops.aMax);
    // 冲击率限制（舒适度）
    const dj = jerk * dt;
    this.aCmd += clamp(a - this.aCmd, -dj * 1.5, dj);
    this.vRef = vRef;
    this.dStop = dStop;
    if (dStop < 120 && u < 12) this.phase = '精确停车';
    else if (this.aCmd > 0.06) this.phase = '牵引加速';
    else if (this.aCmd < -0.06) this.phase = '制动减速';
    else this.phase = '恒速巡航';
    return this.aCmd;
  }
}

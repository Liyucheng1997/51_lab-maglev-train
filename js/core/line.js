// =============================================================
//  线路几何：平面（直线 + 缓和曲线(回旋线) + 圆曲线）、超高、纵断面（坡段 + 竖曲线）
//  以 1 m 步长离散积分，所有量为 SI 单位。
//  坐标：x 东、y 北、z 高程；three.js 中映射为 (X=x, Y=z, Z=-y)
// =============================================================
import { G, sampleArr } from './util.js';

export class Line {
  constructor(def, ds = 1) {
    this.def = def;
    this.name = def.name;
    this.ds = ds;
    this._buildPlan(def.elements);
    this._buildProfile(def.pvi, def.Rv);
    this.tunnels = (def.tunnels || []).map(([a, b]) => [a, b]);
    this.stations = def.stations.map((st) => ({ name: st.name, s: st.s >= 0 ? st.s : this.length + st.s }));
    this.span = def.span || 25;
  }

  // ---------- 平面线形 ----------
  _buildPlan(elements) {
    // 曲率/超高分段线性描述
    const segs = [];
    let s = 0;
    for (const e of elements) {
      if (e.type === 'straight') {
        segs.push({ s0: s, s1: s + e.L, k0: 0, k1: 0, c0: 0, c1: 0, kind: '直线' });
        s += e.L;
      } else {
        const k = e.dir / e.R, c = e.dir * e.cant;
        segs.push({ s0: s, s1: s + e.Lt, k0: 0, k1: k, c0: 0, c1: c, kind: '缓和曲线', R: e.R });
        s += e.Lt;
        segs.push({ s0: s, s1: s + e.L, k0: k, k1: k, c0: c, c1: c, kind: '圆曲线', R: e.R });
        s += e.L;
        segs.push({ s0: s, s1: s + e.Lt, k0: k, k1: 0, c0: c, c1: 0, kind: '缓和曲线', R: e.R });
        s += e.Lt;
      }
    }
    this.segs = segs;
    this.length = s;
    const ds = this.ds;
    const N = Math.floor(s / ds) + 1;
    this.N = N;
    const kap = new Float64Array(N), cant = new Float64Array(N);
    let j = 0;
    for (let i = 0; i < N; i++) {
      const si = i * ds;
      while (j < segs.length - 1 && si > segs[j].s1) j++;
      const g = segs[j];
      const t = g.s1 > g.s0 ? Math.min(1, Math.max(0, (si - g.s0) / (g.s1 - g.s0))) : 0;
      kap[i] = g.k0 + (g.k1 - g.k0) * t;
      cant[i] = g.c0 + (g.c1 - g.c0) * t;
    }
    const psi = new Float64Array(N), x = new Float64Array(N), y = new Float64Array(N);
    for (let i = 1; i < N; i++) {
      const dpsi = 0.5 * (kap[i - 1] + kap[i]) * ds;
      const pm = psi[i - 1] + 0.5 * dpsi;
      psi[i] = psi[i - 1] + dpsi;
      x[i] = x[i - 1] + Math.cos(pm) * ds;
      y[i] = y[i - 1] + Math.sin(pm) * ds;
    }
    Object.assign(this, { kap, cant, psi, x, y });
  }

  // ---------- 纵断面 ----------
  _buildProfile(pviIn, Rv) {
    const L = this.length, ds = this.ds, N = this.N;
    const pvi = pviIn.map(([s, z]) => [s < 0 ? L : s, z]);
    const grades = [];
    for (let k = 0; k < pvi.length - 1; k++) grades.push((pvi[k + 1][1] - pvi[k][1]) / (pvi[k + 1][0] - pvi[k][0]));
    // 坡度函数：各变坡点处以长度 Lv = Rv·|Δi| 的线性过渡（即抛物线竖曲线）
    const grade = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const s = i * ds;
      let k = 0;
      while (k < pvi.length - 2 && s > pvi[k + 1][0]) k++;
      let g = grades[k];
      // 检查相邻变坡点的竖曲线
      for (const m of [k, k + 1]) {
        if (m <= 0 || m >= pvi.length - 1) continue;
        const gi = grades[m - 1], go = grades[m];
        let Lv = Rv * Math.abs(go - gi);
        const lim = 0.9 * Math.min(pvi[m][0] - pvi[m - 1][0], pvi[m + 1][0] - pvi[m][0]);
        Lv = Math.min(Lv, lim);
        const a = pvi[m][0] - Lv / 2, b = pvi[m][0] + Lv / 2;
        if (Lv > 0 && s >= a && s <= b) g = gi + (go - gi) * (s - a) / Lv;
      }
      grade[i] = g;
    }
    const z = new Float64Array(N), kapV = new Float64Array(N);
    z[0] = pvi[0][1];
    for (let i = 1; i < N; i++) z[i] = z[i - 1] + 0.5 * (grade[i - 1] + grade[i]) * ds;
    for (let i = 0; i < N; i++) {
      const a = grade[Math.max(0, i - 1)], b = grade[Math.min(N - 1, i + 1)];
      kapV[i] = (b - a) / (2 * ds);
    }
    Object.assign(this, { z, grade, kapV });
  }

  // ---------- 查询 ----------
  clampS(s) { return Math.min(this.length, Math.max(0, s)); }
  kappa(s) { return sampleArr(this.kap, this.ds, this.clampS(s)); }
  cantAt(s) { return sampleArr(this.cant, this.ds, this.clampS(s)); }
  gradeAt(s) { return sampleArr(this.grade, this.ds, this.clampS(s)); }
  kappaV(s) { return sampleArr(this.kapV, this.ds, this.clampS(s)); }
  elev(s) {
    // 线路两端外延（用于渲染尽头）
    if (s < 0) return this.z[0] + this.grade[0] * s;
    if (s > this.length) return this.z[this.N - 1] + this.grade[this.N - 1] * (s - this.length);
    return sampleArr(this.z, this.ds, s);
  }
  heading(s) {
    if (s < 0) return this.psi[0];
    if (s > this.length) return this.psi[this.N - 1];
    return sampleArr(this.psi, this.ds, s);
  }
  xy(s, out) {
    if (s < 0 || s > this.length) {
      const e = s < 0 ? 0 : this.N - 1;
      const d = s < 0 ? s : s - this.length;
      out[0] = this.x[e] + Math.cos(this.psi[e]) * d;
      out[1] = this.y[e] + Math.sin(this.psi[e]) * d;
      return out;
    }
    out[0] = sampleArr(this.x, this.ds, s);
    out[1] = sampleArr(this.y, this.ds, s);
    return out;
  }
  inTunnel(s) {
    for (const [a, b] of this.tunnels) if (s >= a && s <= b) return true;
    return false;
  }
  segmentAt(s) {
    for (const g of this.segs) if (s <= g.s1) return g;
    return this.segs[this.segs.length - 1];
  }

  /**
   * 线路局部坐标系（three.js 坐标）
   * P：位置；T：切向；L：左向；U：法向（含超高旋转 if banked）
   */
  frame(s, banked = true, o = {}) {
    const xy = this.xy(s, [0, 0]);
    const psi = this.heading(s);
    const gr = s < 0 || s > this.length ? 0 : this.gradeAt(s);
    const gam = Math.atan(gr);
    const cg = Math.cos(gam), sg = Math.sin(gam), cp = Math.cos(psi), sp = Math.sin(psi);
    const T = [cp * cg, sg, -sp * cg];
    const L0 = [-sp, 0, -cp];
    // U0 = T × L0
    const U0 = [T[1] * L0[2] - T[2] * L0[1], T[2] * L0[0] - T[0] * L0[2], T[0] * L0[1] - T[1] * L0[0]];
    let L = L0, U = U0;
    if (banked) {
      const phi = s < 0 || s > this.length ? 0 : this.cantAt(s);
      const c = Math.cos(phi), sn = Math.sin(phi);
      U = [U0[0] * c + L0[0] * sn, U0[1] * c + L0[1] * sn, U0[2] * c + L0[2] * sn];
      L = [L0[0] * c - U0[0] * sn, L0[1] * c - U0[1] * sn, L0[2] * c - U0[2] * sn];
    }
    o.P = [xy[0], this.elev(s), -xy[1]];
    o.T = T; o.L = L; o.U = U;
    return o;
  }

  /** 线路静态限速（未计列车长度）m/s */
  staticLimit(s, ops, vCap) {
    let v = vCap;
    const k = Math.abs(this.kappa(s));
    if (k > 1e-7) {
      const phi = Math.abs(this.cantAt(s));
      v = Math.min(v, Math.sqrt((G * Math.tan(phi) + ops.aqMax) / k));
    }
    const kv = Math.abs(this.kappaV(s));
    if (kv > 1e-8) v = Math.min(v, Math.sqrt(ops.avMax / kv));
    return v;
  }
}

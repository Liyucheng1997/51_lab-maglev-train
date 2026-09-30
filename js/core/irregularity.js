// =============================================================
//  轨道（功能件）不平顺：随机谱 + 梁跨挠度 + 梁缝错台
//  r_v(s)：定子/零磁通线竖向偏差（+ 向上），r_l(s)：导向面横向偏差（+ 向左）
// =============================================================
import { rng, gauss } from './util.js';

export class Irregularity {
  constructor(length, P, ds = 0.25) {
    this.ds = ds;
    this.level = 1;
    const N = Math.floor(length / ds) + 2;
    this.N = N;
    this.v = new Float32Array(N);
    this.l = new Float32Array(N);
    const rand = rng(P.seed || 1);
    this._random(this.v, P.vertRms, rand);
    this._random(this.l, P.latRms, rand);
    // 梁跨挠度（残余徐变/温度拱度）与梁缝错台
    const span = P.span;
    const nSpan = Math.ceil(length / span) + 1;
    const off = new Float32Array(nSpan), offL = new Float32Array(nSpan);
    for (let k = 0; k < nSpan; k++) {
      off[k] = gauss(rand) * P.jointStep;
      offL[k] = gauss(rand) * P.jointStep * 0.7;
    }
    const ramp = 0.3;
    for (let i = 0; i < N; i++) {
      const s = i * ds;
      const k = Math.floor(s / span);
      const f = s / span - k;
      this.v[i] += -P.spanSag * Math.sin(Math.PI * f);
      const u = f * span;
      // 在梁缝后 ramp 米内线性过渡
      const kPrev = Math.max(0, k - 1);
      const w = Math.min(1, u / ramp);
      this.v[i] += off[kPrev] + (off[k] - off[kPrev]) * w;
      this.l[i] += offL[kPrev] + (offL[k] - offL[kPrev]) * w;
    }
  }

  _random(arr, rms, rand) {
    // 位移谱幅值 A(λ) ∝ λ^0.9（1~150 m），随机相位
    const n = 48;
    const comps = [];
    let sumSq = 0;
    for (let k = 0; k < n; k++) {
      const lam = Math.exp(Math.log(1.2) + (Math.log(150) - Math.log(1.2)) * (k + rand() * 0.8) / n);
      const a = Math.pow(lam / 10, 0.9);
      comps.push({ w: (2 * Math.PI) / lam, a, p: rand() * Math.PI * 2 });
      sumSq += a * a / 2;
    }
    const scale = rms / Math.sqrt(sumSq);
    const ds = this.ds;
    for (const c of comps) {
      const A = c.a * scale;
      // 递推正弦，避免大量 Math.sin
      const cw = Math.cos(c.w * ds), sw = Math.sin(c.w * ds);
      let sn = Math.sin(c.p), cs = Math.cos(c.p);
      for (let i = 0; i < arr.length; i++) {
        arr[i] += A * sn;
        const s2 = sn * cw + cs * sw;
        cs = cs * cw - sn * sw;
        sn = s2;
      }
    }
  }

  vert(s) { return this._at(this.v, s) * this.level; }
  lat(s) { return this._at(this.l, s) * this.level; }
  _at(arr, s) {
    const x = s / this.ds;
    let i = Math.floor(x);
    if (i < 0) return arr[0];
    if (i >= this.N - 1) return arr[this.N - 1];
    const f = x - i;
    return arr[i] + (arr[i + 1] - arr[i]) * f;
  }
}

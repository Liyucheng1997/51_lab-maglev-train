// =============================================================
//  通用数学工具（无 three.js 依赖，可在 Node 中做无头测试）
// =============================================================
export const G = 9.80665;          // 标准重力加速度 m/s²
export const RHO_AIR = 1.225;      // 海平面空气密度 kg/m³
export const KMH = 3.6;

export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const sign = (x) => (x > 0 ? 1 : x < 0 ? -1 : 0);
export function smoothstep(a, b, x) {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

/** 可复现的伪随机数 (mulberry32) */
export function rng(seed = 1) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** 标准正态分布 (Box–Muller) */
export function gauss(rand) {
  let u = 0, v = 0;
  while (u === 0) u = rand();
  while (v === 0) v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** 等间距采样数组的线性插值 */
export function sampleArr(arr, ds, s) {
  const x = s / ds;
  const i = Math.floor(x);
  if (i <= 0) return x <= 0 ? arr[0] : arr[0] + (arr[1] - arr[0]) * x;
  const n = arr.length - 1;
  if (i >= n) return arr[n];
  return arr[i] + (arr[i + 1] - arr[i]) * (x - i);
}

/** 求 a·x² + b·x + c = 0 的较大实根，无实根返回 NaN */
export function quadMaxRoot(a, b, c) {
  const d = b * b - 4 * a * c;
  if (d < 0) return NaN;
  return (-b + Math.sqrt(d)) / (2 * a);
}

/** 多通道环形缓冲：遥测数据记录 */
export class Recorder {
  constructor(channels, cap = 4096) {
    this.cap = cap;
    this.n = 0;
    this.head = 0;
    this.ch = {};
    for (const c of channels) this.ch[c] = new Float64Array(cap);
  }
  push(rec) {
    const i = this.head;
    for (const k in this.ch) this.ch[k][i] = rec[k] ?? NaN;
    this.head = (i + 1) % this.cap;
    if (this.n < this.cap) this.n++;
  }
  clear() { this.n = 0; this.head = 0; }
  /** 按时间顺序遍历最近 count 条: fn(getter) */
  forEach(fn, count = this.n) {
    const m = Math.min(count, this.n);
    let i = (this.head - m + this.cap) % this.cap;
    for (let k = 0; k < m; k++) {
      fn(i);
      i = (i + 1) % this.cap;
    }
  }
  last(c) { return this.n ? this.ch[c][(this.head - 1 + this.cap) % this.cap] : NaN; }
}

/** 滑动窗口均方根 */
export class RmsWindow {
  constructor(n) { this.buf = new Float64Array(n); this.i = 0; this.sum = 0; this.filled = 0; }
  push(x) {
    const x2 = x * x;
    this.sum += x2 - this.buf[this.i];
    this.buf[this.i] = x2;
    this.i = (this.i + 1) % this.buf.length;
    if (this.filled < this.buf.length) this.filled++;
  }
  get value() { return this.filled ? Math.sqrt(Math.max(0, this.sum) / this.filled) : 0; }
  reset() { this.buf.fill(0); this.sum = 0; this.filled = 0; this.i = 0; }
}

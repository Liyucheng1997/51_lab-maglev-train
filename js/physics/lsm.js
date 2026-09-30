// =============================================================
//  长定子直线同步电机（LSM）稳态 d-q 模型（i_d = 0 控制）
//
//  同步条件   f = v / (2τ_p)                （行波磁场速度 = 车速）
//  反电势     E = k_e·v,   k_e = k_F/3      （每相有效值，P_em = 3·E·I_q = F·v）
//  推力       F = k_F · I_q
//  相电压     U = |E + (R + jωL_s)·I_q|  ≤ U_max
//  限制       恒流区（I_max）→ 电压受限区（功率/推力随速度下降）
//  定子只在列车所在的分段通电；分段越长，电阻/电抗越大 → 效率越低、电压越紧张。
// =============================================================
import { quadMaxRoot } from '../core/util.js';

export class LSM {
  constructor(P) {
    this.P = P;
    const Lk = P.sectionLen / 1000;
    this.R = P.rPerKm * Lk + P.Rfeed;
    this.Ls = P.lPerKm * Lk + P.Lfeed;
    this.out = {
      F: 0, I: 0, E: 0, U: 0, f: 0, X: 0, delta: 0, pf: 1,
      Pmech: 0, Pcu: 0, Pgrid: 0, eta: 0, mode: '空闲', limit: '', FmaxMot: 0, FmaxGen: 0,
    };
  }

  /** 给定速度与励磁系数下的可用推力包络 */
  envelope(v, excit = 1) {
    const P = this.P;
    const kF = P.kF * excit;
    if (kF <= 0) return { mot: 0, gen: 0, kF: 0, E: 0, X: 0 };
    const av = Math.abs(v);
    const E = (kF / 3) * av;
    const w = (Math.PI * av) / P.polePitch;       // ω = 2πf = πv/τ
    const X = w * this.Ls, R = this.R;
    const a = R * R + X * X;
    const c = E * E - P.Umax * P.Umax;
    const iMot = E >= P.Umax ? 0 : quadMaxRoot(a, 2 * E * R, c);
    const iGen = quadMaxRoot(a, -2 * E * R, c);
    const Im = Math.min(P.Imax, isNaN(iMot) ? 0 : iMot);
    const Ig = Math.min(P.Imax, isNaN(iGen) ? 0 : iGen);
    return { mot: kF * Im, gen: kF * Ig, kF, E, X, limMot: Im < P.Imax ? 'U' : 'I' };
  }

  /**
   * @param v     车速 m/s（带符号）
   * @param Fcmd  期望推力 N（带符号，与 s 同向为正）
   * @param excit 励磁系数（EMS 由悬浮磁铁 I/g 决定；EDS 为超导磁体健康度）
   * @param on    变流器是否有电
   */
  run(v, Fcmd, excit, on) {
    const P = this.P, o = this.out;
    const env = this.envelope(v, excit);
    const av = Math.abs(v);
    o.f = av / (2 * P.polePitch);
    o.FmaxMot = on ? env.mot : 0;
    o.FmaxGen = on ? env.gen : 0;
    let F = 0;
    let motoring = true;
    if (on && env.kF > 0 && Fcmd !== 0) {
      motoring = av < 0.05 || Math.sign(Fcmd) === Math.sign(v);
      const lim = motoring ? env.mot : env.gen;
      F = Math.max(-lim, Math.min(lim, Fcmd));
      o.limit = Math.abs(Fcmd) > lim + 1 ? (motoring ? (env.limMot === 'U' ? '电压受限' : '电流受限') : '再生受限') : '';
    } else o.limit = on ? '' : '失电';
    const I = env.kF > 0 ? Math.abs(F) / env.kF : 0;
    const Is = motoring ? I : -I;                 // 相对反电势的有功电流方向
    const E = env.E, R = this.R, X = env.X;
    const ur = E + R * Is, ux = X * Is;
    o.F = F; o.I = I; o.E = E; o.X = X;
    o.U = Math.hypot(ur, ux);
    o.delta = Math.atan2(ux, ur);               // 负载角（U 超前 E）
    o.pf = o.U > 1 ? Math.abs(ur) / o.U : 1;
    o.Pmech = F * v;
    o.Pcu = 3 * I * I * R;
    const Pel = o.Pmech + o.Pcu;                // 定子端电功率
    o.Pgrid = Pel >= 0 ? Pel / P.etaConv : Pel * P.etaConv;
    o.eta = o.Pgrid > 1 && o.Pmech > 0 ? o.Pmech / o.Pgrid : o.Pmech < 0 && o.Pgrid < 0 ? o.Pgrid / o.Pmech : 0;
    o.mode = !on ? '失电' : F === 0 ? '空闲' : motoring ? '牵引' : '再生制动';
    return o;
  }

  sectionIndex(s) { return Math.floor(s / this.P.sectionLen); }
}

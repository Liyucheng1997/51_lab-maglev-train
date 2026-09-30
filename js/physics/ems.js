// =============================================================
//  EMS 常导电磁悬浮 —— 单个集总悬浮模块（两路冗余励磁回路）
//
//  电磁力    F = n·k_h·(I/g)²                （吸引力，向上，g 为磁隙）
//  电感      L(g) = L_σ + 2k_h/g             （由能量法 F = ½I²|dL/dg| 反推）
//  电压方程  U = R·I + L(g)·dI/dt + I·(dL/dg)·ġ
//  控制      外环：间隙 PID → 期望力 F*；反馈线性化 I* = g·√(F*/(n·k_h))
//            内环：电流前馈+比例（受斩波器电压 ±U_max 限幅）
//  负刚度    ∂F/∂g = -2F/g  —— 开环本质不稳定，必须闭环主动控制
// =============================================================
import { clamp, gauss } from '../core/util.js';

export class EmsMagnet {
  /**
   * @param P   lev 参数
   * @param Fdesign 额定载荷力 (N)，在 g0、Inom 时达到 → 反推 k_m
   */
  constructor(P, Fdesign, rand) {
    this.P = P;
    this.km = (Fdesign * P.g0 * P.g0) / (P.Inom * P.Inom); // 整模块力常数
    this.nCirc = P.nCirc || 2;
    this.kh = this.km / this.nCirc;                          // 每一路回路
    this.nAct = this.nCirc;  // 正常全部回路工作；单路故障 n-1；完全失效 0
    this.rand = rand;
    this.reset();
  }
  reset() {
    this.I = 0; this.U = 0; this.F = 0; this.Pcu = 0;
    this.integ = 0;
    this.gm = this.P.gRest; this.gmPrev = this.P.gRest; this.gd = 0;
    this.Fdes = 0; this.Iref = 0; this.sat = false;
    this.nAct = this.nCirc;
  }
  inductance(g) { return this.P.Lsigma + (2 * this.kh) / Math.max(g, 1e-3); }

  /**
   * 推进一个控制/电气周期
   * @param g       真实磁隙 m
   * @param gdot    真实磁隙变化率 m/s
   * @param cmd     { on, gRef, Fff }
   */
  step(g, gdot, dt, cmd) {
    const P = this.P;
    const n = this.nAct;
    if (n === 0) { this.I = 0; this.U = 0; this.F = 0; this.Pcu = 0; return 0; }
    // --- 传感器：带噪声的间隙测量 + 滤波微分 ---
    const gm = g + gauss(this.rand) * P.sensorNoise;
    const raw = (gm - this.gmPrev) / dt;
    this.gmPrev = gm;
    const a = dt / (P.tauD + dt);
    this.gd += (raw - this.gd) * a;
    this.gm = gm;
    const gMeas = Math.max(gm, 1e-3);

    let U;
    if (cmd.on) {
      const e = gMeas - cmd.gRef;                 // 间隙偏大 → e>0 → 增大吸力
      let Fdes = cmd.Fff + P.Kp * e + P.Kd * this.gd + P.Ki * this.integ;
      Fdes = Math.max(0, Fdes);
      let Iref = gMeas * Math.sqrt(Fdes / (n * this.kh));
      this.sat = Iref > P.Imax;
      if (!this.sat) {
        const iLim = (0.6 * cmd.Fff) / P.Ki;
        this.integ = clamp(this.integ + e * dt, -iLim, iLim);
      }
      Iref = Math.min(P.Imax, Iref);
      const L = this.inductance(gMeas);
      const dLdg = (-2 * this.kh) / (gMeas * gMeas);
      U = P.R * Iref + (L * (Iref - this.I)) / P.Tc + this.I * dLdg * this.gd;
      U = clamp(U, -P.Umax, P.Umax);
      this.Fdes = Fdes; this.Iref = Iref;
    } else {
      // 断开励磁：反压快速灭磁
      this.integ = 0;
      U = this.I > 0.5 ? -0.5 * P.Umax : 0;
      this.Fdes = 0; this.Iref = 0;
    }
    // --- 电气动态（以真实磁隙计算）---
    const gc = Math.max(g, 1e-3);
    const L = this.inductance(gc);
    const dLdg = (-2 * this.kh) / (gc * gc);
    this.I = Math.max(0, this.I + ((U - P.R * this.I - this.I * dLdg * gdot) / L) * dt);
    this.U = U;
    this.F = n * this.kh * (this.I / gc) ** 2;
    this.Pcu = n * this.I * this.I * P.R;
    return this.F;
  }

  /** 静态力-间隙特性（用于示意图）：给定电流 I 下的 F(g) */
  forceAt(I, g) { return this.nAct * this.kh * (I / g) ** 2; }
}

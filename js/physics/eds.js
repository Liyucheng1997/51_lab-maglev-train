// =============================================================
//  EDS 超导电动悬浮 —— 侧壁“8”字形零磁通线圈
//
//  超导磁体以速度 v 掠过线圈，线圈中感应电动势 ∝ v·Δz（Δz：磁体中心低于零磁通线的距离）。
//  线圈为 R-L 回路，激励角频率 ω = πv/τ_p，令 x = ωL/R = v/v_c：
//    悬浮刚度  K(v) = K∞ · x²/(1+x²)          → 悬浮力 F_z = K(v)·Δz（线性于偏移，即“零磁通”）
//    磁阻力    F_d = K∞ · x/(1+x²) · Δz²/ℓ    → 升阻比 L/D = x·ℓ/Δz，高速时很大，低速出现阻力峰
//  低速时 K(v) 太小无法托起车体 → 必须用橡胶轮支撑滑行，达到起浮速度后收起车轮。
// =============================================================

export function edsForces(v, dz, P, Kinf, health = 1) {
  const x = Math.abs(v) / P.vc;
  const x2 = x * x;
  const K = (Kinf * health * x2) / (1 + x2);
  const Fz = K * dz;
  const Fd = (Kinf * health * x * dz * dz) / ((1 + x2) * P.ell);
  return { K, Fz, Fd, x };
}

/** 线圈感应电流相对幅值（示意用）：∝ Δz·x/√(1+x²) */
export function edsCoilCurrent(v, dz, P) {
  const x = Math.abs(v) / P.vc;
  return (dz * x) / Math.sqrt(1 + x * x);
}

/** 静态平衡下沉量：K(v)·Δz = W → Δz = W/K(v) */
export function edsSag(v, W, P, Kinf) {
  const x = Math.abs(v) / P.vc;
  const K = (Kinf * x * x) / (1 + x * x);
  return K > 0 ? W / K : Infinity;
}

/** 起浮速度：K(v)·Δz_w = W */
export function edsLiftoffSpeed(W, P, Kinf) {
  const r = W / (Kinf * P.dzWheel);
  if (r >= 1) return Infinity;
  return P.vc * Math.sqrt(r / (1 - r));
}

// =============================================================
//  列车多体动力学
//  每节车：车体(浮沉 z_b + 点头 θ) + n 个悬浮模块/转向架(浮沉 y_j) + 横向 1 自由度
//  模块与车体之间为二系空气弹簧（k2, c2），模块由电磁/电动悬浮力支撑。
//  纵向：整列刚性耦合，单自由度。
//  竖向有效重力（线路坐标系内）：g_n = g·cosφ + v²κ·sinφ + v²κ_v
//  横向未平衡：a_L = g·sinφ − v²κ·cosφ
// =============================================================
import { G, RHO_AIR, clamp } from '../core/util.js';
import { EmsMagnet } from './ems.js';
import { edsForces } from './eds.js';

export class Train {
  constructor(P, line, irr, rand) {
    this.P = P;
    this.type = P.id;
    this.line = line;
    this.irr = irr;
    this.rand = rand;
    const V = P.vehicle;
    const n = V.nCars;
    let total = 0;
    for (let i = 0; i < n; i++) total += V.carLen[i] + (i < n - 1 ? V.carGap : 0);
    this.length = total;
    this.cars = [];
    let pos = -total / 2;
    for (let i = 0; i < n; i++) {
      const len = V.carLen[i];
      const car = {
        i, len, offset: pos + len / 2,
        mEmpty: V.massEmpty[i], payloadMax: V.payloadMax[i],
        zb: 0, vzb: 0, th: 0, vth: 0, azb: 0,
        lat: { y: 0, vy: 0, ay: 0, F: 0, integ: 0, gapL: 0, gapR: 0 },
        mods: [],
      };
      pos += len + V.carGap;
      for (let j = 0; j < V.nMod; j++) {
        car.mods.push({ j, x: V.modPos[j] * len, y: 0, vy: 0, gap: 0, gapPrev: NaN, Fc: 0, Fm: 0, Fs: 0, r: 0, touch: false });
      }
      this.cars.push(car);
    }
    // 二系悬挂按半载设计
    for (const c of this.cars) {
      const mb = c.mEmpty + 0.5 * c.payloadMax - V.nMod * V.modMass;
      const kTot = mb * (2 * Math.PI * V.secFreq) ** 2;
      c.k2 = kTot / V.nMod;
      c.c2 = (2 * V.secZeta * Math.sqrt(kTot * mb)) / V.nMod;
    }
    // 悬浮子系统
    if (this.type === 'EMS') {
      const Lp = P.lev;
      // 以最重车满载时每模块载荷为额定设计力
      let Fd = 0;
      for (const c of this.cars) Fd = Math.max(Fd, ((c.mEmpty + c.payloadMax) * G) / V.nMod);
      this.Fdesign = Fd;
      for (const c of this.cars) for (const m of c.mods) m.mag = new EmsMagnet(Lp, Fd, rand);
    } else {
      const E = P.eds;
      let W = 0;
      for (const c of this.cars) W = Math.max(W, ((c.mEmpty + c.payloadMax) * G) / V.nMod);
      this.Kinf = W / E.dzInf;          // 每转向架（两侧磁体合计）
      this.Wdesign = W;
      this.tireDefl = W / P.wheel.kTire;
      for (const c of this.cars) for (const m of c.mods) { m.health = 1; m.quench = false; m.dz = 0; m.K = 0; m.Fz = 0; m.Fd = 0; m.Fw = 0; m.Fsk = 0; }
    }
    this.setLoad(0.6);
    this.s = 0; this.v = 0; this.a = 0;
    this.gear = 1;          // EDS 起落架位置 1=放下
    this.resetVertical(true);
  }

  setLoad(f) {
    this.loadFactor = clamp(f, 0, 1);
    const V = this.P.vehicle;
    let M = 0;
    for (const c of this.cars) {
      c.m = c.mEmpty + this.loadFactor * c.payloadMax;
      c.mb = c.m - V.nMod * V.modMass;
      c.Ib = (c.mb * c.len * c.len) / 12;
      c.pre = (c.mb * G) / V.nMod;   // 空气弹簧静压（高度阀自动调平）
      M += c.m;
    }
    this.M = M;
  }

  /** 竖向状态复位：landed=true 时落在滑橇/车轮上 */
  resetVertical(landed) {
    const V = this.P.vehicle;
    for (const c of this.cars) {
      let y0 = 0;
      if (this.type === 'EMS') {
        const L = this.P.lev;
        y0 = landed ? -(L.gRest - L.g0) : 0;
        for (const m of c.mods) { m.mag.reset(); m.mag.I = landed ? 0 : L.Inom; m.mag.gmPrev = L.g0 - y0; }
      }
      c.zb = y0; c.vzb = 0; c.th = 0; c.vth = 0;
      for (const m of c.mods) { m.y = y0; m.vy = 0; m.gapPrev = NaN; }
      c.lat.y = 0; c.lat.vy = 0; c.lat.F = 0; c.lat.integ = 0;
    }
  }

  totalLength() { return this.length; }

  // -----------------------------------------------------------
  /**
   * 竖向+横向动力学一步
   * @param ctl { levOn, gRef, windL (横风速度 m/s, +向左吹) }
   * 返回纵向相关的汇总量（写入 this.agg）
   */
  step(dt, ctl) {
    const P = this.P, V = P.vehicle, line = this.line, irr = this.irr;
    const v = this.v, v2 = v * v;
    const agg = this.agg || (this.agg = {});
    agg.Nskid = 0; agg.Nwheel = 0; agg.Fdmag = 0; agg.Plev = 0; agg.excit = 0; agg.gapMin = 1; agg.gapMax = 0; agg.touch = false;
    agg.gradeF = 0; agg.airborne = 0;
    let excitSum = 0, excitN = 0;
    const isEMS = this.type === 'EMS';
    for (const c of this.cars) {
      const sc = this.s + c.offset;
      const phi = line.cantAt(sc), kap = line.kappa(sc), kv = line.kappaV(sc);
      const cphi = Math.cos(phi), sphi = Math.sin(phi);
      const gN = G * cphi + v2 * kap * sphi + v2 * kv;
      const aL = G * sphi - v2 * kap * cphi;
      c.gN = gN; c.aL = aL;
      agg.gradeF += c.m * G * Math.sin(Math.atan(line.gradeAt(sc)));
      const nm = c.mods.length;
      const mbShare = c.mb / nm;
      let sumF = 0, sumM = 0;
      for (const m of c.mods) {
        const sj = sc + m.x;
        const r = irr.vert(sj);
        m.r = r;
        const Fs = c.k2 * (m.y - (c.zb + m.x * c.th)) + c.c2 * (m.vy - (c.vzb + m.x * c.vth));
        m.Fs = Fs;
        let Fup = 0;
        if (isEMS) {
          const L = P.lev;
          const gap = L.g0 + r - m.y;
          const gdot = Number.isNaN(m.gapPrev) ? 0 : (gap - m.gapPrev) / dt;
          m.gapPrev = gap;
          m.gap = gap;
          const cmd = { on: ctl.levOn, gRef: ctl.gRef, Fff: (V.modMass + mbShare) * gN };
          m.Fm = m.mag.step(gap, gdot, dt, cmd);
          // 滑橇接触（落车）
          const pen = gap - L.gRest;
          m.Fc = pen > 0 ? Math.max(0, L.kContact * pen + L.cContact * gdot) : 0;
          // 磁铁触碰定子（极端情况）
          m.touch = gap < 0.002;
          if (m.touch) m.Fc -= L.kContact * (0.002 - gap) - L.cContact * gdot;
          Fup = m.Fm + m.Fc;
          agg.Nskid += Math.max(0, m.Fc);
          agg.Plev += m.mag.Pcu;
          if (gap < agg.gapMin) agg.gapMin = gap;
          if (gap > agg.gapMax) agg.gapMax = gap;
          if (m.touch) agg.touch = true;
          excitSum += m.mag.nAct > 0 ? (m.mag.I / Math.max(gap, 1e-3)) / (L.Inom / L.g0) : 0;
          excitN++;
        } else {
          const E = P.eds, W = P.wheel;
          if (m.quench) m.health = Math.max(0, m.health - (m.health / E.quenchTau) * dt);
          const dz = E.dzWheel - m.y + r;
          const f = edsForces(v, dz, E, this.Kinf, m.health);
          m.dz = dz; m.K = f.K; m.Fz = f.Fz; m.Fd = f.Fd;
          const mEff = V.modMass + mbShare;
          const cMag = 2 * E.zetaMag * Math.sqrt(Math.max(f.K, 0) * mEff);
          // 车轮（可收放）
          const yW = this.tireDefl - W.travel * (1 - this.gear);
          const penW = yW - m.y;
          m.Fw = penW > 0 ? Math.max(0, W.kTire * penW - W.cTire * m.vy) : 0;
          // 紧急支撑滑橇
          const penS = -0.07 - m.y;
          m.Fsk = penS > 0 ? Math.max(0, 5e7 * penS - 3e5 * m.vy) : 0;
          Fup = f.Fz - cMag * m.vy + m.Fw + m.Fsk;
          agg.Nwheel += m.Fw;
          agg.Nskid += m.Fsk;
          agg.Fdmag += f.Fd;
          if (m.Fw <= 0 && m.Fsk <= 0) agg.airborne++;
          const clr = E.clearanceWheel + m.y;
          m.gap = clr;
          if (clr < agg.gapMin) agg.gapMin = clr;
          if (clr > agg.gapMax) agg.gapMax = clr;
          excitSum += m.health; excitN++;
        }
        const acc = (Fup - V.modMass * gN - Fs - c.pre) / V.modMass;
        m.vy += acc * dt;
        m.y += m.vy * dt;
        sumF += Fs;
        sumM += m.x * Fs;
      }
      // 车体
      const azb = (sumF + c.pre * nm - c.mb * gN) / c.mb;
      const ath = sumM / c.Ib;
      c.azb = azb;
      c.vzb += azb * dt; c.zb += c.vzb * dt;
      c.vth += ath * dt; c.th += c.vth * dt;

      // ---------- 横向 ----------
      this._lateral(c, dt, ctl, sc, aL);
    }
    agg.excit = excitN ? excitSum / excitN : 0;
    return agg;
  }

  _lateral(c, dt, ctl, sc, aL) {
    const P = this.P, lt = c.lat;
    const rl = this.irr.lat(sc);
    const e = lt.y - rl;
    // 横风：相对风偏航角 β = atan(w/v)，侧力 F = ½ρ·A_f·(v²+w²)·C_s(β)
    //   C_s(β) = k·4sinβcosβ + (A_side/A_f)·sin²β，头车 k=1，其余 k≈0.35
    const w = ctl.windL || 0;
    let Fw = 0;
    if (w !== 0) {
      const beta = Math.atan2(Math.abs(w), Math.abs(this.v) + 1e-3);
      const sb = Math.sin(beta), cb = Math.cos(beta);
      const Af = P.resist.side.Af;
      const Aside = c.len * P.vehicle.height * 0.85;
      const lead = (this.v >= 0 ? c.i === this.cars.length - 1 : c.i === 0) ? 1 : 0.35;
      const Cs = lead * 4 * sb * cb + (Aside / Af) * sb * sb;
      Fw = Math.sign(w) * 0.5 * RHO_AIR * Af * (this.v * this.v + w * w) * Cs;
    }
    lt.Fwind = Fw;
    const m = c.m;
    let Fg;
    if (this.type === 'EMS') {
      const Gd = P.guid, g0 = Gd.g0;
      const wn = 2 * Math.PI * Gd.freq;
      const Kp = m * wn * wn, Kd = 2 * Gd.zeta * m * wn;
      lt.integ = clamp(lt.integ + e * dt, -0.004, 0.004);
      let Fdes = -(Kp * e + Kd * lt.vy + Kp * Gd.Ki * lt.integ) - Gd.ff * m * aL;
      const Fmax = m * Gd.aMax;
      Fdes = clamp(Fdes, -Fmax, Fmax);
      lt.F += ((Fdes - lt.F) * dt) / Gd.tau;
      Fg = lt.F;
      lt.gapL = g0 - e; lt.gapR = g0 + e;
      // 导向磁铁由车载电源供电，落车时仍保持导向；间隙耗尽时侧向滑橇接触
      if (lt.gapL < 0.001) Fg -= 2e8 * (0.001 - lt.gapL);
      if (lt.gapR < 0.001) Fg += 2e8 * (0.001 - lt.gapR);
    } else {
      const E = P.eds, W = P.wheel, Gd = P.guid;
      let Ky = 0;
      for (const md of c.mods) Ky += md.K;
      Ky *= Gd.kRatio;
      const cAct = 2 * Gd.zeta * Math.sqrt(Math.max(Ky, 1e5) * m);
      Fg = -Ky * e - cAct * lt.vy;
      // 导向轮（起落架放下时）
      if (this.gear > 0.99) {
        const ex = Math.abs(e) - W.latClear;
        if (ex > 0) Fg -= Math.sign(e) * (W.kLat * ex) + 2e5 * lt.vy;
      }
      // 侧向紧急限位
      const ex2 = Math.abs(e) - 0.04;
      if (ex2 > 0) Fg -= Math.sign(e) * 5e7 * ex2;
      lt.gapL = 0.10 - e; lt.gapR = 0.10 + e;   // 超导磁体与侧壁线圈名义间隙 ~100 mm
      lt.F = Fg;
    }
    const ay = (Fg + m * aL + Fw) / m;
    lt.ay = ay;
    lt.vy += ay * dt;
    lt.y += lt.vy * dt;
  }
}

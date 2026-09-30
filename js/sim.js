// =============================================================
//  仿真调度器：固定步长 (0.5 ms) 积分，线路/列车/推进/运行控制/故障/能量/遥测
//  纯逻辑，无渲染依赖 —— 可在 Node 下无头运行（见 tests/ 与 tools/trip.mjs）
// =============================================================
import { G, RHO_AIR, clamp, smoothstep, rng, gauss, Recorder, RmsWindow } from './core/util.js';
import { Line } from './core/line.js';
import { Irregularity } from './core/irregularity.js';
import { Train } from './physics/train.js';
import { LSM } from './physics/lsm.js';
import { edsLiftoffSpeed } from './physics/eds.js';
import { SpeedProfile, ATO } from './control/ato.js';
import { PRESETS } from './config/presets.js';

export const DT = 0.0005;

const TELE = ['t', 's', 'v', 'a', 'Flsm', 'Fres', 'Faero', 'Fmag', 'Fgrade', 'Pgrid', 'Pmech',
  'g0', 'g1', 'g2', 'g3', 'gMin', 'gMax', 'I', 'U', 'latG', 'azRms', 'ayFelt', 'vRef', 'vAtp', 'vSsp', 'freq', 'lsmI', 'lsmU'];

export class Simulator {
  constructor(presetId = 'EMS', opts = {}) {
    this.opts = opts;
    this.load(presetId);
  }

  // -----------------------------------------------------------
  load(presetId) {
    const P = PRESETS[presetId];
    this.P = P;
    this.type = P.id;
    this.rand = rng(12345);
    this.line = new Line(P.line);
    this.irr = new Irregularity(this.line.length, P.irregularity);
    this.train = new Train(P, this.line, this.irr, this.rand);
    this.lsm = new LSM(P.lsm);
    this.ato = new ATO(P);
    this.vCap = P.ops.vDefault;
    this.mode = 'ATO';
    this.lever = 0;               // 手动主控手柄 −1..1
    this.timeScale = 1;
    this.paused = false;
    this.wind = 0; this.gust = 0;
    this.selCar = 0;
    this.faults = { power: false, magHalf: null, magFull: null, quench: null };
    this.t = 0;
    this.dwellTime = P.ops.dwell;
    this.energy = { trac: 0, regen: 0, aux: 0, lev: 0 };
    this.bat = { cap: P.power.batteryKWh * 3.6e6 * P.vehicle.nCars, E: 0 };
    this.bat.E = this.bat.cap * 0.85;
    this.rec = new Recorder(TELE, 3600);
    this.trip = { s: [], v: [], lastS: -1e9 };
    this.recTimer = 0;
    this.azWin = new RmsWindow(Math.round(2 / DT / 8));
    this.ayWin = new RmsWindow(Math.round(2 / DT / 8));
    this.vMax = 0;
    this.odo = 0;
    this.events = [];
    this.levState = 'DOWN'; this.levT = 0;
    this.aeroBrake = 0; this.wheelBrake = 0; this.eddyCmd = 0;
    this.emergency = null;       // 紧急制动原因
    this.last = { Faero: 0, Fmag: 0, Flg: 0, Froll: 0, Fskid: 0, Fbrake: 0, Fgrade: 0, Pdem: 0, Plg: 0 };
    // 起始：停在第 1 站
    this.dir = 1;
    this.train.s = this.line.stations[0].s;
    this.train.v = 0;
    this.train.resetVertical(true);
    this.train.gear = 1;
    if (this.type === 'EDS') {
      this.levState = 'UP';
      this.train.resetVertical(true);
    }
    this.buildProfile();
    this.phase = 'DWELL';
    this.phaseT = 0;
    this.dwellLeft = 6;
    this.log(`载入 ${P.short}：${this.line.name}，全长 ${(this.line.length / 1000).toFixed(1)} km`);
    this._settle();
  }

  /** 静置若干秒使竖向系统进入静平衡 */
  _settle() {
    const ctl = this._levCtl();
    for (let i = 0; i < 3000; i++) this.train.step(DT, ctl);
  }

  buildProfile() {
    this.profile = new SpeedProfile(this.line, this.P, this.train.length, this.vCap);
    const aCap = (v) => {
      const env = this.lsm.envelope(v, 1);
      const res = 0.5 * RHO_AIR * this.P.resist.CdA * v * v;
      return Math.min(this.P.ops.aMax, (env.mot - res) / this.train.M);
    };
    this.profile.buildPlan(1, aCap);
    this.profile.buildPlan(-1, aCap);
  }

  setVCap(v) { this.vCap = clamp(v, 80 / 3.6, this.P.ops.vDesign); this.buildProfile(); }
  setLoad(f) { this.train.setLoad(f); this.buildProfile(); }
  setIrregularity(k) { this.irr.level = k; }

  log(msg, level = 'info') {
    this.events.unshift({ t: this.t, msg, level });
    if (this.events.length > 60) this.events.pop();
  }

  // -----------------------------------------------------------
  //  故障注入
  // -----------------------------------------------------------
  injectFault(kind) {
    const T = this.train;
    const pickCar = () => Math.floor(T.cars.length / 2);
    if (kind === 'power') {
      this.faults.power = true;
      this.log('⚠ 牵引供电中断：LSM 失去推力，转入安全制动', 'warn');
      this._emergency('牵引失电');
    } else if (kind === 'magHalf' && this.type === 'EMS') {
      const c = T.cars[pickCar()], m = c.mods[1];
      m.mag.nAct = m.mag.nCirc - 1; this.faults.magHalf = [c.i, m.j];
      const up = (Math.sqrt(m.mag.nCirc / m.mag.nAct) - 1) * 100;
      this.log(`⚠ 第${c.i + 1}车 ${m.j + 1}号悬浮模块 1 路励磁回路失效：其余 ${m.mag.nAct} 路接管（电流↑${up.toFixed(0)}%）`, 'warn');
    } else if (kind === 'magFull' && this.type === 'EMS') {
      const c = T.cars[pickCar()], m = c.mods[0];
      m.mag.nAct = 0; this.faults.magFull = [c.i, m.j];
      this.log(`⛔ 第${c.i + 1}车 ${m.j + 1}号悬浮模块完全失效：该处落至滑橇`, 'err');
      this._emergency('悬浮模块失效');
    } else if (kind === 'quench' && this.type === 'EDS') {
      const c = T.cars[pickCar()], m = c.mods[0];
      m.quench = true; this.faults.quench = [c.i, m.j];
      this.log(`⛔ 第${c.i + 1}车 ${m.j + 1}号转向架超导磁体失超：悬浮力衰减`, 'err');
      this._emergency('超导磁体失超');
    }
  }

  setMode(mode) {
    if (mode === this.mode) return;
    this.mode = mode;
    this.lever = 0;
    if (mode === 'MAN') {
      if (['DWELL', 'ARRIVE', 'LIFT', 'READY'].includes(this.phase)) this._setPhase('RUN');
      this.log('切换为手动驾驶（ATP 仍在防护）');
    } else {
      this.ato.reset();
      this.ato.aCmd = this.last.aCmd || 0;
      if (this.phase === 'RUN' && Math.abs(this.train.v) < 0.05 && this.type === 'EMS' && this.levState !== 'UP') this._setPhase('LIFT');
      this.trip.dir = this.dir;
      this.tripT0 = this.t;
      this.log('切换为 ATO 自动驾驶 → ' + this.targetStation().name);
    }
  }

  /** 手动模式下换向（须停车） */
  reverse() {
    if (Math.abs(this.train.v) > 0.05) return false;
    this.dir = -this.dir;
    this.log('换向：前进方向 → ' + this.targetStation().name);
    return true;
  }

  resetFaults() {
    const T = this.train;
    this.faults.power = false;
    for (const c of T.cars) for (const m of c.mods) {
      if (m.mag) m.mag.nAct = m.mag.nCirc;
      if (this.type === 'EDS') { m.quench = false; m.health = 1; }
    }
    this.faults.magHalf = this.faults.magFull = this.faults.quench = null;
    if (this.emergency && Math.abs(T.v) < 0.05) {
      this.emergency = null;
      this.eddyCmd = 0; this.aeroBrake = 0;
      this.log('✔ 故障已复位，恢复运行');
      if (this.mode === 'ATO') this._setPhase(this.type === 'EMS' ? 'LIFT' : 'READY');
      else this._setPhase('RUN');
    } else if (!this.emergency) this.log('✔ 故障已复位');
  }

  _emergency(reason) {
    if (this.emergency) return;
    this.emergency = reason;
    this.log(`紧急制动：${reason}`, 'err');
    if (this.phase !== 'DWELL') this._setPhase('EMERG');
  }

  // -----------------------------------------------------------
  _setPhase(p) { this.phase = p; this.phaseT = 0; }

  requestLev(up) {
    if (this.type !== 'EMS') return;
    if (up && (this.levState === 'DOWN' || this.levState === 'LANDING')) { this.levState = 'LIFTING'; this.levT = 0; }
    if (!up && (this.levState === 'UP' || this.levState === 'LIFTING')) { this.levState = 'LANDING'; this.levT = 0; }
  }

  _levCtl() {
    const T = this.train;
    const ctl = this._ctl || (this._ctl = {});
    ctl.windL = this.wind * (1 + this.gust);
    if (this.type !== 'EMS') { ctl.levOn = true; ctl.gRef = 0; return ctl; }
    const L = this.P.lev;
    const k = smoothstep(0, L.liftTime, this.levT);
    switch (this.levState) {
      case 'DOWN': ctl.levOn = false; ctl.gRef = L.gRest; break;
      case 'LIFTING': ctl.levOn = true; ctl.gRef = L.gRest + (L.g0 - L.gRest) * k; break;
      case 'UP': ctl.levOn = true; ctl.gRef = L.g0; break;
      case 'LANDING': ctl.levOn = true; ctl.gRef = L.g0 + (L.gRest + 0.0015 - L.g0) * k; break;
    }
    return ctl;
  }

  _levSequencer(dt) {
    if (this.type !== 'EMS') return;
    this.levT += dt;
    const L = this.P.lev;
    if (this.levState === 'LIFTING' && this.levT > L.liftTime + 0.6) { this.levState = 'UP'; this.log('悬浮建立：磁隙稳定于 10 mm'); }
    if (this.levState === 'LANDING' && this.levT > L.liftTime + 0.3) { this.levState = 'DOWN'; this.log('落车完成：车辆支承于滑橇'); }
  }

  // -----------------------------------------------------------
  //  主更新
  // -----------------------------------------------------------
  update(realDt, maxSteps = 500) {
    if (this.paused) return 0;
    const simDt = Math.min(realDt, 0.06) * this.timeScale;
    this._acc = (this._acc || 0) + simDt;
    let n = Math.floor(this._acc / DT);
    if (n > maxSteps) { n = maxSteps; this._acc = 0; } else this._acc -= n * DT;
    for (let i = 0; i < n; i++) this.stepOnce(DT);
    return n;
  }

  stepOnce(dt) {
    const T = this.train, P = this.P;
    this.t += dt;
    this.phaseT += dt;
    // 阵风：一阶低通白噪声
    this.gust += (-this.gust / 1.5) * dt + 0.16 * Math.sqrt(dt) * gauss(this.rand) * (this.wind !== 0 ? 1 : 0);
    this._journey(dt);
    this._levSequencer(dt);
    this._gear(dt);
    const ctl = this._levCtl();
    const agg = T.step(dt, ctl);
    this._longitudinal(dt, agg);
    this._energy(dt, agg);
    // 舒适度
    const car = T.cars[this.selCar] || T.cars[0];
    this.azWin.push(car.azb); this.ayWin.push(car.lat.ay);
    this.recTimer += dt;
    if (this.recTimer >= 0.05) { this.recTimer = 0; this._record(agg); }
  }

  // ---------- 运行流程状态机 ----------
  _journey(dt) {
    const T = this.train;
    const u = this.dir * T.v;
    switch (this.phase) {
      case 'DWELL':
        T.v = 0;
        this.dwellLeft -= dt;
        if (this.mode === 'ATO' && this.dwellLeft <= 0 && !this.emergency) {
          if (this.type === 'EMS') { this._setPhase('LIFT'); this.requestLev(true); this.log('关门 → 电磁铁励磁，起浮'); }
          else { this._setPhase('READY'); this.log('关门 → 超导磁体励磁确认，车轮支撑起步'); }
        }
        break;
      case 'LIFT':
        T.v = 0;
        if (this.levState === 'DOWN') this.requestLev(true);
        if (this.levState === 'UP' && this.phaseT > 0.5) { this._setPhase('RUN'); this.ato.reset(); this._startTrip(); }
        break;
      case 'READY':
        T.v = 0;
        if (this.phaseT > 2.5) { this._setPhase('RUN'); this.ato.reset(); this._startTrip(); }
        break;
      case 'RUN': {
        if (this.mode !== 'ATO') break;
        const dStop = this.dir * (this.profile.stops[this.dir] - T.s);
        if (dStop < 0.35 && Math.abs(u) < 0.08) {
          T.v = 0;
          const err = -dStop;
          this.log(`到站 ${this.line.stations[this.dir > 0 ? this.line.stations.length - 1 : 0].name}：停车误差 ${(err * 100).toFixed(0)} cm，用时 ${fmtTime(this.t - this.tripT0)}`);
          this._setPhase('ARRIVE');
        }
        break;
      }
      case 'ARRIVE':
        T.v = 0;
        if (this.type === 'EMS') {
          if (this.levState === 'UP') { this.requestLev(false); this.log('落车：电磁铁减励，车辆落于滑橇'); }
          if (this.levState === 'DOWN') this._toDwell();
        } else if (this.phaseT > 1) this._toDwell();
        break;
      case 'EMERG':
        if (Math.abs(T.v) < 0.02 && this.phaseT > 0.5) {
          T.v = 0;
          this._setPhase('HALT');
          this.log('列车已紧急停车，等待故障复位', 'warn');
        }
        break;
      case 'HALT':
        T.v = 0;
        break;
    }
  }

  _toDwell() {
    this._setPhase('DWELL');
    this.dwellLeft = this.dwellTime;
    this.dir = -this.dir;
    this.log('开门上下客，停站 ' + this.dwellTime + ' s');
  }

  _startTrip() {
    this.tripT0 = this.t;
    this.trip = { s: [], v: [], lastS: -1e9, dir: this.dir };
    this.log(`ATO 发车 → ${this.line.stations[this.dir > 0 ? this.line.stations.length - 1 : 0].name}（计划运行 ${fmtTime(this.profile.planTime[this.dir])}）`);
  }

  // ---------- EDS 起落架 ----------
  _gear(dt) {
    if (this.type !== 'EDS') return;
    const T = this.train, W = this.P.wheel;
    const u = Math.abs(T.v);
    let target = T.gear > 0.5 ? 1 : 0;
    const allUp = T.agg && T.agg.airborne === T.cars.length * this.P.vehicle.nMod;
    if (this.emergency || this.faults.quench) target = 1;
    else if (u > W.retractV && allUp) target = 0;
    else if (u < W.deployV) target = 1;
    if (target !== this._gearTarget) {
      if (this._gearTarget !== undefined) this.log(target ? '放下车轮（低速支撑）' : '收起车轮：进入纯磁悬浮');
      this._gearTarget = target;
    }
    T.gear = clamp(T.gear + Math.sign(target - T.gear) * dt / W.moveTime, 0, 1);
  }

  // ---------- 纵向动力学与控制分配 ----------
  _longitudinal(dt, agg) {
    const T = this.train, P = this.P, M = T.M;
    const v = T.v, av = Math.abs(v), sv = Math.sign(v);
    const line = this.line;
    // 隧道占比
    let inT = 0;
    for (const c of T.cars) if (line.inTunnel(T.s + c.offset)) inT++;
    const tf = 1 + (P.resist.tunnelFactor - 1) * (inT / T.cars.length);
    this.tunnelFrac = inT / T.cars.length;
    const CdA = P.resist.CdA * tf + (P.resist.aeroBrakeCdA || 0) * this.aeroBrake;
    const Faero = 0.5 * RHO_AIR * CdA * v * v;
    let Fmag = 0, Flg = 0, Froll = 0, Fskid = 0, Fbrake = 0;
    const isEMS = this.type === 'EMS';
    if (isEMS) {
      if (agg.excit > 0.2) Fmag = P.resist.eddyRef * Math.sqrt(av / P.resist.eddyVref) * agg.excit;
      Flg = this.last.Plg > 0 && av > 1 ? this.last.Plg / (av * P.power.lgEta) : 0;
      Fskid = P.lev.muSkid * agg.Nskid;
    } else {
      Fmag = agg.Fdmag;
      Froll = P.wheel.rolling * agg.Nwheel;
      Fskid = 0.3 * agg.Nskid;
      Fbrake = P.wheel.muBrake * agg.Nwheel * this.wheelBrake;
    }
    const Fgrade = -agg.gradeF;
    const Fres = Faero + Fmag + Flg + Froll;

    // ---- 控制指令 ----
    const u = this.dir * v;
    let aCmd = 0, FcmdLsm = 0;
    this.eddyCmd = 0; this.wheelBrake = this.type === 'EDS' && (this.phase === 'DWELL' || this.phase === 'HALT' || this.phase === 'ARRIVE') ? 1 : 0;
    const powerOn = !this.faults.power;
    const vAtp = this.profile.atpAt(this.dir, T.s);
    this.vAtp = vAtp;
    if (this.phase === 'RUN' && !this.emergency && u > vAtp) this._emergency(`ATP 超速防护（${(u * 3.6).toFixed(0)} > ${(vAtp * 3.6).toFixed(0)} km/h）`);
    const envLsm = this.lsm.envelope(v, agg.excit);

    if (this.emergency) {
      // 紧急制动：LSM 最大再生 + 涡流制动(EMS) / 气动制动板 + 车轮盘形制动(EDS)
      const Freq = M * P.ops.bEmergency;
      let rem = Freq;
      if (av > 0.05 && powerOn) { const f = Math.min(rem, envLsm.gen); FcmdLsm = -sv * f; rem -= f; }
      if (isEMS) {
        const cap = P.brake.eddyMax * (2 * (av / P.brake.eddyVm)) / (1 + (av / P.brake.eddyVm) ** 2);
        this.eddyCmd = cap > 0 ? clamp(rem / cap, 0, 1) : 0;
        Fbrake = cap * this.eddyCmd;
        if (av < 3 && this.levState === 'UP') this.requestLev(false);
        if (av < 0.3 && this.levState === 'LIFTING') this.requestLev(false);
      } else {
        this.aeroBrake = Math.min(1, this.aeroBrake + dt / 1.5);
        rem -= 0.5 * RHO_AIR * P.resist.aeroBrakeCdA * this.aeroBrake * v * v;
        const cap = P.wheel.muBrake * agg.Nwheel;
        this.wheelBrake = T.gear > 0.99 && cap > 0 ? clamp(rem / cap, av < 0.5 ? 1 : 0, 1) : 0;
        Fbrake = cap * this.wheelBrake;
      }
      this.ato.phase = '紧急制动';
    } else if (this.phase === 'RUN') {
      this.aeroBrake = Math.max(0, this.aeroBrake - dt / 3);
      if (this.mode === 'ATO') {
        aCmd = this.ato.control(dt, { s: T.s, v, dir: this.dir, profile: this.profile });
        const Fest = this.dir * (M * aCmd + Math.sign(u || 1) * (this.last.Faero + this.last.Fmag + this.last.Flg + this.last.Froll)) - Fgrade;
        FcmdLsm = Fest;
      } else {
        const lv = this.lever;
        if (lv > 0) FcmdLsm = this.dir * lv * envLsm.mot;
        else if (lv < 0 && u > 0.05) FcmdLsm = this.dir * lv * M * P.ops.bService * 1.1;
        else if (lv < 0) FcmdLsm = -Fgrade - 2e5 * v;          // 停车后 LSM 保持制动
        if (lv < 0 && u < 1 && this.type === 'EDS') this.wheelBrake = 1;   // 低速时车轮停放制动
        this.ato.phase = lv > 0 ? '手动牵引' : lv < 0 ? '手动制动' : '惰行';
        this.ato.vRef = NaN;
      }
    } else {
      this.ato.phase = { DWELL: '停站', LIFT: '起浮', READY: '准备发车', ARRIVE: '到站', HALT: '停车待命' }[this.phase] || '—';
      // 站内：静止保持（EMS 起浮后由 LSM 同步保持位置）
      if (this.phase === 'LIFT' || this.phase === 'READY' || this.phase === 'ARRIVE') FcmdLsm = -Fgrade - 2e5 * v;
    }
    const L = this.lsm.run(v, FcmdLsm, agg.excit, powerOn);
    const Flsm = L.F;

    // ---- 积分（含静摩擦） ----
    const Fopp = Fres + Fskid + Fbrake;        // 总是与运动方向相反
    let a;
    const Fdrive = Flsm + Fgrade;
    const Fhold = Fskid + Fbrake;              // 静止时的摩擦/制动保持能力
    if (av < 0.02 && Fhold > 0 && Math.abs(Fdrive) <= Fhold) {
      T.v = 0; a = 0;
    } else {
      const Fnet = Fdrive - (av < 0.02 ? Math.sign(Fdrive) : sv) * Fopp;
      a = Fnet / M;
      const vn = v + a * dt;
      // 摩擦/阻力不能使速度反向；制动（含 LSM 反向推力）只能把车停住，不会倒车
      if (av > 0 && Math.sign(vn) !== sv && Math.sign(Fdrive) !== Math.sign(vn)) T.v = 0;
      else if (this.dir * v >= 0 && this.dir * vn < 0 && this.dir * FcmdLsm <= 0) T.v = 0;
      else T.v = vn;
    }
    if (this.phase === 'DWELL' || this.phase === 'HALT' || this.phase === 'LIFT' || this.phase === 'READY') { T.v = 0; a = 0; }
    T.a = a;
    T.s = clamp(T.s + T.v * dt, 0, this.line.length);
    this.odo += Math.abs(T.v) * dt;
    if (Math.abs(T.v) * 3.6 > this.vMax) this.vMax = Math.abs(T.v) * 3.6;
    Object.assign(this.last, { Faero, Fmag, Flg, Froll, Fskid, Fbrake, Fgrade, Fres, Flsm, aCmd, u });
    // 行程轨迹
    if (this.phase === 'RUN' || this.phase === 'EMERG') {
      if (Math.abs(T.s - this.trip.lastS) >= 10) {
        this.trip.s.push(T.s); this.trip.v.push(Math.abs(T.v)); this.trip.lastS = T.s;
      }
    }
  }

  // ---------- 车载电源与能耗 ----------
  _energy(dt, agg) {
    const P = this.P, T = this.train, n = T.cars.length;
    const av = Math.abs(T.v);
    const L = this.lsm.out;
    if (L.Pgrid > 0) this.energy.trac += L.Pgrid * dt; else this.energy.regen += -L.Pgrid * dt;
    let Pdem = P.power.auxPerCar * n;
    if (this.type === 'EMS') {
      const Plev = agg.Plev * (1 + P.lev.guidPowerFactor);
      Pdem += Plev;
      this.energy.lev += Plev * dt;
      const Plg = P.power.lgRated * n * smoothstep(P.power.lgOn, P.power.lgFull, av);
      const chg = this.bat.E < this.bat.cap ? P.power.chargeMax * n : 0;
      const used = Math.min(Plg, Pdem + chg);
      this.last.Plg = used;
      let Pbat = used - Pdem;                                // + 充电
      if (this.phase === 'DWELL') Pbat = P.power.chargeMax * n;   // 站内由地面电源供电并充电
      this.bat.E = clamp(this.bat.E + Pbat * dt, 0, this.bat.cap);
      this.last.Pbat = Pbat;
    } else {
      // 感应集电（地面线圈非接触供电），失电时由蓄电池供电
      const Pbat = this.faults.power ? -Pdem : (this.bat.E < this.bat.cap ? P.power.chargeMax * n * 0.3 : 0);
      this.bat.E = clamp(this.bat.E + Pbat * dt, 0, this.bat.cap);
      this.last.Pbat = Pbat;
      if (!this.faults.power) this.energy.trac += Pdem * dt;
      this.last.Plg = 0;
    }
    this.energy.aux += P.power.auxPerCar * n * dt;
    this.last.Pdem = Pdem;
  }

  _record(agg) {
    const T = this.train, L = this.lsm.out, car = T.cars[this.selCar] || T.cars[0];
    const g = car.mods.map((m) => m.gap);
    let Im = 0, Um = 0;
    if (this.type === 'EMS') { for (const m of car.mods) { Im += m.mag.I; Um += m.mag.U; } Im /= car.mods.length; Um /= car.mods.length; }
    const sspV = this.profile.sspAt(T.s);
    this.rec.push({
      t: this.t, s: T.s, v: Math.abs(T.v), a: this.dir * T.a,
      Flsm: this.dir * L.F, Fres: this.last.Fres + this.last.Fskid + this.last.Fbrake, Faero: this.last.Faero, Fmag: this.last.Fmag, Fgrade: this.dir * this.last.Fgrade,
      Pgrid: L.Pgrid, Pmech: L.Pmech * this.dir * Math.sign(T.v || 1),
      g0: g[0], g1: g[1], g2: g[2] ?? NaN, g3: g[3] ?? NaN, gMin: agg.gapMin, gMax: agg.gapMax,
      I: Im, U: Um, latG: car.lat.gapL, azRms: this.azWin.value, ayFelt: car.lat.ay - car.aL,
      vRef: this.ato.vRef ?? NaN, vAtp: this.vAtp, vSsp: sspV, freq: L.f, lsmI: L.I, lsmU: L.U,
    });
  }

  // ---------- 便捷查询 ----------
  get stationNames() { return this.line.stations.map((s) => s.name); }
  targetStation() { return this.line.stations[this.dir > 0 ? this.line.stations.length - 1 : 0]; }
  liftoffSpeed() {
    if (this.type !== 'EDS') return 0;
    const T = this.train;
    let W = 0;
    for (const c of T.cars) W = Math.max(W, (c.m * G) / c.mods.length);
    return edsLiftoffSpeed(W, { ...this.P.eds, dzWheel: this.P.eds.dzWheel - T.tireDefl }, T.Kinf);
  }
  activeSections() {
    const T = this.train, L = this.P.lsm.sectionLen;
    const a = Math.floor((T.s - T.length / 2) / L), b = Math.floor((T.s + T.length / 2) / L);
    const r = [];
    for (let k = a; k <= b; k++) r.push(k);
    return r;
  }
}

export function fmtTime(t) {
  if (!isFinite(t)) return '--:--';
  const m = Math.floor(t / 60), s = Math.floor(t % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

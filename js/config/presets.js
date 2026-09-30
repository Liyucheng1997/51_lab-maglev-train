// =============================================================
//  系统预设参数
//  EMS：常导电磁吸引悬浮 + 长定子直线同步电机（参考 Transrapid TR08 / 上海示范线公开参数）
//  EDS：低温超导电动悬浮 + 侧壁零磁通线圈 + 空芯长定子 LSM（参考 JR 中央 SCMaglev L0 系公开参数）
//  注：公开资料未给出的电磁细节参数（线圈电感、控制增益等）采用“量级合理”的等效参数，
//      并在界面“原理/参数”页中列出，便于对照与修改。
// =============================================================
const deg = Math.PI / 180;
const kmh = 1 / 3.6;

export const PRESETS = {
  // ------------------------------------------------------------------
  EMS: {
    id: 'EMS',
    name: 'EMS 常导电磁悬浮 · 长定子同步驱动',
    short: 'EMS（TR08 型）',
    ref: '参考 Transrapid TR08 / 上海磁浮示范线',
    vehicle: {
      nCars: 3,
      carLen: [27.2, 24.8, 27.2],       // m 端车/中间车
      carGap: 0.4,                      // 车间间隙 m
      width: 3.70, height: 4.16,
      massEmpty: [55.0e3, 51.0e3, 55.0e3],   // kg（含悬浮架）
      payloadMax: [8.0e3, 10.5e3, 8.0e3],    // kg，约 100~130 人/节
      nMod: 4,                          // 每节车集总悬浮模块数（每模块=两侧若干电磁铁的等效）
      modMass: 2.6e3,                   // kg 悬浮架+电磁铁
      modPos: [-0.37, -0.125, 0.125, 0.37],  // 相对车长的位置
      secFreq: 1.1, secZeta: 0.28,      // 二系空气弹簧：车体固有频率 Hz、阻尼比
      noseLen: 5.5,
      seats: [92, 126, 92],
    },
    lev: {                              // 悬浮电磁铁（每个集总模块）
      g0: 0.010,                        // 额定悬浮间隙 m
      gRest: 0.022,                     // 落在滑橇上时的磁隙 m
      Inom: 100,                        // 额定载荷下的线圈电流 A（用于反推 k_m）
      Imax: 300,
      nCirc: 4,                         // 每模块独立励磁回路数（冗余）
      R: 0.55,                          // Ω 每回路
      Lsigma: 0.015,                    // 漏感 H 每回路
      Umax: 440,                        // 斩波器直流电压 V
      Tc: 0.002,                        // 电流环时间常数 s
      Kp: 1.2e7, Kd: 1.6e5, Ki: 2.4e7,  // 间隙控制器（反馈线性化后，单位 N/m, N·s/m, N/(m·s)）
      sensorNoise: 2e-5,                // 间隙传感器噪声 m (1σ)
      tauD: 0.0015,                     // 微分滤波 s
      liftTime: 2.5,                    // 起浮 / 落车时间 s
      kContact: 5e7, cContact: 3e5,     // 滑橇接触刚度/阻尼
      muSkid: 0.25,                     // 滑橇摩擦系数
      guidPowerFactor: 0.25,            // 导向磁铁功耗 ≈ 悬浮功耗×系数
    },
    guid: {
      g0: 0.010,
      freq: 4.0, zeta: 0.75,            // 导向闭环带宽/阻尼
      Ki: 8.0,                          // 积分(1/s)，抵消稳态侧风
      tau: 0.005,                       // 电磁力滞后 s
      aMax: 3.0,                        // 最大导向力 = 车重量 × aMax/g
      ff: 0.85,                         // 离心力前馈比例
    },
    lsm: {
      type: '铁芯长定子 LSM',
      polePitch: 0.258,                 // m（极距）
      sectionLen: 1200,                 // m 定子分段长度
      Imax: 1200,                       // A 变流器最大相电流
      kF: 150,                          // N/A 推力常数（额定励磁）
      Umax: 7600,                       // V 相电压上限(rms)
      rPerKm: 0.22, lPerKm: 1.6e-3,     // Ω/km, H/km（定子电缆，每相）
      Rfeed: 0.08, Lfeed: 0.4e-3,       // 馈电电缆
      etaConv: 0.965,                   // 变流器+变压器效率
      excitation: 'EMS',                // 励磁来自悬浮电磁铁
    },
    resist: {
      CdA: 5.2,                         // m² 整车等效阻力面积
      tunnelFactor: 1.8,
      eddyRef: 2200, eddyVref: 120,     // 定子/导向轨涡流阻力 N @ m/s（∝√v）
      side: { Af: 10.4 },
    },
    power: {
      auxPerCar: 45e3,                  // W 空调照明等
      lgRated: 110e3,                   // W/节 直线发电机额定
      lgOn: 20, lgFull: 31,             // m/s 直线发电机起始/满功率速度
      lgEta: 0.82,
      batteryKWh: 60,                   // 每节车 kWh
      chargeMax: 60e3,                  // W/节
    },
    brake: {
      eddyMax: 260e3, eddyVm: 25,       // 涡流制动力峰值 N 及峰值速度 m/s
    },
    ops: {
      vDesign: 505 * kmh,
      vDefault: 431 * kmh,
      aMax: 1.0, bService: 0.8, bEmergency: 1.25,
      jerk: 0.6,                        // m/s³
      aqMax: 1.0,                       // 允许未平衡横向加速度
      avMax: 0.6,                       // 竖曲线允许竖向加速度
      dwell: 45,                        // 停站 s
      gearRetract: null,
    },
    irregularity: { vertRms: 0.35e-3, latRms: 0.30e-3, span: 24.768, spanSag: 0.6e-3, jointStep: 0.15e-3, seed: 7 },
    line: {
      name: '示范线 · 城区站 ⇄ 机场站',
      stations: [
        { name: '城区站', s: 140 },
        { name: '机场站', s: -140 },       // 负值 = 距终点
      ],
      elements: [
        { type: 'straight', L: 1200 },
        { type: 'curve', R: 2000, L: 500, Lt: 250, cant: 9 * deg, dir: -1 },
        { type: 'straight', L: 2400 },
        { type: 'curve', R: 7000, L: 1800, Lt: 500, cant: 12 * deg, dir: 1 },
        { type: 'straight', L: 8200 },
        { type: 'curve', R: 5500, L: 2200, Lt: 500, cant: 12 * deg, dir: -1 },
        { type: 'straight', L: 4600 },
        { type: 'curve', R: 3200, L: 1300, Lt: 450, cant: 12 * deg, dir: 1 },
        { type: 'straight', L: 3000 },
        { type: 'curve', R: 1600, L: 600, Lt: 300, cant: 10 * deg, dir: -1 },
        { type: 'straight', L: 1300 },
      ],
      // 竖向变坡点 (s, 轨面离地高度 m)
      pvi: [[0, 8], [3000, 9], [9000, 13], [15200, 12], [16800, 38], [18200, 38], [19800, 12], [26000, 10], [-1, 8]],
      Rv: 50000,
      tunnels: [],
      span: 24.768,
    },
  },

  // ------------------------------------------------------------------
  EDS: {
    id: 'EDS',
    name: 'EDS 超导电动悬浮 · 零磁通侧壁线圈',
    short: 'EDS（L0 型）',
    ref: '参考 SCMaglev L0 系 / 山梨实验线',
    vehicle: {
      nCars: 7,
      carLen: [28.0, 24.3, 24.3, 24.3, 24.3, 24.3, 28.0],
      carGap: 0.5,
      width: 2.90, height: 3.10,
      massEmpty: [31e3, 26e3, 26e3, 26e3, 26e3, 26e3, 31e3],
      payloadMax: [2.0e3, 5.4e3, 5.4e3, 5.4e3, 5.4e3, 5.4e3, 2.0e3],
      nMod: 2,                          // 每节车 2 个转向架（两侧超导磁体）
      modMass: 5.5e3,
      modPos: [-0.36, 0.36],
      secFreq: 1.0, secZeta: 0.35,      // 含主动减振
      noseLen: 15.0,
      seats: [24, 68, 68, 68, 68, 68, 24],
    },
    eds: {
      vc: 25,                           // m/s 零磁通线圈特征速度 v_c = τ_p/(π·L/R)
      dzInf: 0.045,                     // m 无穷大速度时满载下沉量
      dzWheel: 0.080,                   // m 车轮着地时超导磁体低于零磁通线的距离
      ell: 1.2,                         // m 零磁通升阻等效长度：L/D = (v/v_c)·ℓ/Δz
      zetaMag: 0.08,                    // 磁悬浮固有阻尼比（含阻尼线圈）
      quenchTau: 2.5,                   // s 失超电流衰减时间常数
      nullY: 0.55,                      // 零磁通线离底板高度 m
      clearanceWheel: 0.040,            // 轮上时车底离底板 m
    },
    wheel: {
      kTire: 2.0e7, cTire: 2.5e5,       // 每转向架（多轮合计）
      rolling: 0.013,                   // 橡胶轮滚动阻力系数
      muBrake: 0.30,                    // 盘形制动等效
      retractV: 150 * kmh, deployV: 140 * kmh,
      moveTime: 4.0,                    // 收放时间 s
      travel: 0.10,                     // 收起后行程 m
      latClear: 0.012,                  // 导向轮间隙 m
      kLat: 3e6,
    },
    guid: {
      kRatio: 1.3,                      // 横向零磁通刚度 / 竖向
      zeta: 0.30,                       // 主动横向减振
    },
    lsm: {
      type: '空芯长定子 LSM（侧壁推进线圈）',
      polePitch: 1.35,
      sectionLen: 2400,
      Imax: 1100,
      kF: 230,
      Umax: 15000,
      rPerKm: 0.11, lPerKm: 2.6e-3,
      Rfeed: 0.10, Lfeed: 0.6e-3,
      etaConv: 0.965,
      excitation: 'SC',
    },
    resist: {
      CdA: 6.4,
      tunnelFactor: 1.55,
      aeroBrakeCdA: 7.0,                // 气动制动板展开后增加
      side: { Af: 7.8 },
    },
    power: {
      auxPerCar: 35e3,                  // W（含制冷机）——感应集电供电
      batteryKWh: 40,
      chargeMax: 40e3,
    },
    brake: { },
    ops: {
      vDesign: 603 * kmh,
      vDefault: 500 * kmh,
      aMax: 0.95, bService: 0.8, bEmergency: 1.2,
      jerk: 0.6,
      aqMax: 1.0,
      avMax: 0.5,
      dwell: 45,
    },
    irregularity: { vertRms: 1.0e-3, latRms: 0.8e-3, span: 12.6, spanSag: 0.6e-3, jointStep: 0.3e-3, seed: 11 },
    line: {
      name: '试验线 · 实验中心 ⇄ 西端站',
      stations: [
        { name: '实验中心', s: 160 },
        { name: '西端站', s: -160 },
      ],
      elements: [
        { type: 'straight', L: 1500 },
        { type: 'curve', R: 8000, L: 2500, Lt: 600, cant: 10 * deg, dir: 1 },
        { type: 'straight', L: 9000 },
        { type: 'curve', R: 10000, L: 3000, Lt: 600, cant: 8 * deg, dir: -1 },
        { type: 'straight', L: 12000 },
        { type: 'curve', R: 8000, L: 3000, Lt: 600, cant: 10 * deg, dir: 1 },
        { type: 'straight', L: 7000 },
        { type: 'curve', R: 3000, L: 1200, Lt: 400, cant: 10 * deg, dir: -1 },
        { type: 'straight', L: 1500 },
      ],
      pvi: [[0, 7], [10000, 8], [12000, 10], [16000, 90], [22000, 90], [26000, 14], [30000, 14], [36000, 40], [40000, 12], [-1, 8]],
      Rv: 60000,
      tunnels: [[3500, 9500], [12600, 26500], [29500, 37000], [38500, 42600]],
      span: 30,
    },
  },
};

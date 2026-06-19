// =============================================================
//  磁悬浮列车仿真 · Maglev Simulation
//  Three.js r160  —  EDS/LSM 原理可视化 + 真实物理量级
// =============================================================
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// ---------- 全局常量（物理，SI 单位） ----------
const PHY = {
  mass: 200000,          // 列车质量 kg (≈200t)
  rho: 1.225,            // 空气密度
  CdA: 3.4,              // 阻力系数×迎风面积
  thrustMax: 460000,     // 最大推力 N (直线电机) → 加速度 ≈2.3 m/s²
  brakeMax: 720000,      // 最大制动力 N → 减速度 ≈3.6 m/s²
  vTakeoff: 27.8,        // 起浮速度 m/s (~100 km/h)
  gapMaxMM: 100,         // 最大悬浮间隙 mm (SCMaglev ~10cm)
  vLimit: 175,           // 安全限速 m/s (~630 km/h)
};
const GAP_VISUAL = 1.7;  // 悬浮间隙的视觉放大(米) —— 真实仅10cm，放大以便观察

// =============================================================
//  渲染器 / 场景 / 相机
// =============================================================
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x04070e);
scene.fog = new THREE.FogExp2(0x04070e, 0.00018);

const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 1, 8000);
camera.position.set(220, 140, 260);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.maxPolarAngle = Math.PI * 0.495;
controls.minDistance = 30;
controls.maxDistance = 1600;

// ---------- 后期：辉光 ----------
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.55, 0.4, 0.65);
composer.addPass(bloom);
composer.addPass(new OutputPass());

// =============================================================
//  灯光与环境
// =============================================================
scene.add(new THREE.HemisphereLight(0x223a55, 0x05060a, 0.6));
const key = new THREE.DirectionalLight(0x9fd8ff, 1.1);
key.position.set(400, 600, 200);
scene.add(key);
const rim = new THREE.DirectionalLight(0x19e3ff, 0.7);
rim.position.set(-300, 200, -400);
scene.add(rim);

// 星空粒子
(function stars() {
  const g = new THREE.BufferGeometry();
  const n = 1400, p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const r = 3000 + Math.random() * 2500;
    const th = Math.random() * Math.PI * 2, ph = Math.acos(Math.random() * 0.6 + 0.2);
    p[i*3] = r*Math.sin(ph)*Math.cos(th);
    p[i*3+1] = Math.abs(r*Math.cos(ph)) + 200;
    p[i*3+2] = r*Math.sin(ph)*Math.sin(th);
  }
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0x6fb7d6, size: 4, sizeAttenuation: true, transparent: true, opacity: .8 })));
})();

// 地面网格
const grid = new THREE.GridHelper(8000, 160, 0x0e4254, 0x0a2530);
grid.material.transparent = true;
grid.material.opacity = 0.55;
scene.add(grid);
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(8000, 8000),
  new THREE.MeshStandardMaterial({ color: 0x05080d, roughness: 1, metalness: 0 })
);
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.5;
scene.add(ground);

// =============================================================
//  轨道曲线（高架闭环）
// =============================================================
const RX = 460, RZ = 300, BASE_Y = 50;
const ctrl = [];
for (let i = 0; i < 28; i++) {
  const a = (i / 28) * Math.PI * 2;
  ctrl.push(new THREE.Vector3(
    Math.cos(a) * RX,
    BASE_Y + Math.sin(a * 2) * 22 + Math.cos(a * 3) * 8,
    Math.sin(a) * RZ
  ));
}
const track = new THREE.CatmullRomCurve3(ctrl, true, 'catmullrom', 0.5);
const TRACK_LEN = track.getLength();          // 轨道总长(米)
const SAMPLES = 700;                          // 几何采样数

// 沿曲线的稳定坐标系：切线 + 世界上方向
const UP = new THREE.Vector3(0, 1, 0);
function frameAt(t) {
  const pos = track.getPointAt(t % 1);
  const T = track.getTangentAt(t % 1).normalize();
  const B = new THREE.Vector3().crossVectors(UP, T).normalize();
  const N = new THREE.Vector3().crossVectors(T, B).normalize();
  return { pos, T, N, B };
}

// 沿轨道扫掠一个 2D 剖面，生成带 aLength 属性的几何体
function sweep(profile, { closed = false, addLength = false } = {}) {
  const cols = SAMPLES + 1;
  const rows = profile.length;
  const pos = [], idx = [], len = [];
  let acc = 0, prev = null;
  for (let i = 0; i <= SAMPLES; i++) {
    const t = i / SAMPLES;
    const f = frameAt(t);
    if (prev) acc += f.pos.distanceTo(prev);
    prev = f.pos.clone();
    for (let j = 0; j < rows; j++) {
      const p = profile[j];
      pos.push(
        f.pos.x + f.B.x * p.x + f.N.x * p.y,
        f.pos.y + f.B.y * p.x + f.N.y * p.y,
        f.pos.z + f.B.z * p.x + f.N.z * p.y
      );
      if (addLength) len.push(acc);
    }
  }
  const jm = closed ? rows : rows - 1;
  for (let i = 0; i < SAMPLES; i++) {
    for (let j = 0; j < jm; j++) {
      const a = i * rows + j;
      const b = i * rows + (j + 1) % rows;
      const c = (i + 1) * rows + j;
      const d = (i + 1) * rows + (j + 1) % rows;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (addLength) g.setAttribute('aLength', new THREE.Float32BufferAttribute(len, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ---- 轨道梁（封闭剖面，深色金属） ----
const beamProfile = [
  { x: -7, y: 0 }, { x: 7, y: 0 },
  { x: 8, y: -2 }, { x: 8, y: -7 },
  { x: 4, y: -11 }, { x: -4, y: -11 },
  { x: -8, y: -7 }, { x: -8, y: -2 },
];
const beam = new THREE.Mesh(sweep(beamProfile, { closed: true }),
  new THREE.MeshStandardMaterial({ color: 0x141d29, roughness: 0.55, metalness: 0.85 }));
scene.add(beam);

// ---- 定子线圈行波（直线电机推进可视化）shader ----
const statorMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide,
  uniforms: { uPhase: { value: 0 }, uPower: { value: 0 }, uOn: { value: 1 } },
  vertexShader: `
    attribute float aLength; varying float vL; varying float vX;
    void main(){ vL=aLength; vX=position.x;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `
    uniform float uPhase,uPower,uOn; varying float vL; varying float vX;
    void main(){
      float spacing=14.0;
      float wave=0.5+0.5*cos((vL-uPhase)/spacing*6.2831853);
      float bars=pow(wave,6.0);                       // 流动的亮条
      float base=0.10;                                 // 常亮底光
      float g=base+bars*(0.5+uPower*0.9);
      vec3 cyan=vec3(0.10,0.89,1.0);
      vec3 col=mix(cyan*0.5, vec3(0.8,1.0,1.0), bars);
      gl_FragColor=vec4(col*g*uOn, (0.35+bars*0.65)*uOn);
    }`
});
const stator = new THREE.Mesh(
  sweep([{ x: -6.2, y: 0.25 }, { x: 6.2, y: 0.25 }], { addLength: true }),
  statorMat
);
scene.add(stator);

// ---- 轨道两侧霓虹导引线 ----
function edgeLine(off) {
  const pts = [];
  for (let i = 0; i <= SAMPLES; i++) {
    const f = frameAt(i / SAMPLES);
    pts.push(f.pos.clone().addScaledVector(f.B, off).addScaledVector(f.N, 0.4));
  }
  const tube = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), SAMPLES, 0.5, 6, true),
    new THREE.MeshBasicMaterial({ color: 0x19e3ff })
  );
  scene.add(tube);
}
edgeLine(7.3); edgeLine(-7.3);

// ---- 轨旁密集标杆（高速时飞驰而过，制造速度感） ----
const postCyan = new THREE.MeshBasicMaterial({ color: 0x19e3ff });
const postAmber = new THREE.MeshBasicMaterial({ color: 0xffb020 });
const postGeo = new THREE.BoxGeometry(0.5, 7, 0.5);
const nPosts = Math.floor(TRACK_LEN / 22);
for (let i = 0; i < nPosts; i++) {
  const f = frameAt(i / nPosts);
  const mat = i % 5 === 0 ? postAmber : postCyan;     // 每隔几根用琥珀色做里程标
  for (const side of [1, -1]) {
    const p = new THREE.Mesh(postGeo, mat);
    p.position.copy(f.pos).addScaledVector(f.B, side * 8.8).addScaledVector(f.N, 3.5);
    p.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f.B, f.N, f.T));
    scene.add(p);
  }
}

// ---- 桥墩 ----
const pierMat = new THREE.MeshStandardMaterial({ color: 0x0d141d, roughness: 0.7, metalness: 0.5 });
for (let i = 0; i < 60; i++) {
  const f = frameAt(i / 60);
  const h = f.pos.y - 11;
  if (h < 4) continue;
  const pier = new THREE.Mesh(new THREE.CylinderGeometry(3, 5, h, 12), pierMat);
  pier.position.set(f.pos.x, h / 2, f.pos.z);
  scene.add(pier);
  const cap = new THREE.Mesh(new THREE.BoxGeometry(20, 2, 12),
    new THREE.MeshStandardMaterial({ color: 0x162232, metalness: .6, roughness: .5 }));
  cap.position.set(f.pos.x, h, f.pos.z);
  cap.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f.B, f.N, f.T));
  scene.add(cap);
}

// =============================================================
//  列车（多节子弹头车体）
// =============================================================
// 沿车长的轮廓系数：长而尖的鼻、收缩的尾（如 SCMaglev L0 / 新干线）
function profileShape(t, nose, tail) {
  if (t < nose) return Math.pow(t / nose, 0.62);
  if (t > 1 - tail) return Math.pow((1 - t) / tail, 0.7);
  return 1;
}
function carBody(length, hw, hh, nose, tail) {
  const RING = 32, SEG = 80;
  const pos = [], idx = [];
  for (let i = 0; i <= SEG; i++) {
    const t = i / SEG, s = profileShape(t, nose, tail);
    const z = (t - 0.5) * length;
    for (let j = 0; j <= RING; j++) {
      const a = (j / RING) * Math.PI * 2;
      const cs = Math.cos(a), sn = Math.sin(a);
      // 圆角矩形截面：上窄(圆顶)、下宽、整体偏扁 → 更像真实车厢
      const ex = 0.34, ey = 0.30;
      let x = hw * s * Math.sign(cs) * Math.pow(Math.abs(cs), ex);
      let y = hh * s * Math.sign(sn) * Math.pow(Math.abs(sn), ey);
      if (sn > 0) y *= 0.82;             // 压低车顶弧度
      pos.push(x, y + hh * 0.9, z);      // 抬高使底部≈0
    }
  }
  for (let i = 0; i < SEG; i++)
    for (let j = 0; j < RING; j++) {
      const a = i * (RING + 1) + j, b = a + 1, c = a + RING + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

const cars = [];   // 每节车独立沿轨道定位（铰接编组），过弯贴合
const fieldMat = new THREE.LineBasicMaterial({ color: 0x59f0ff, transparent: true, opacity: .8, blending: THREE.AdditiveBlending });

const bodyMat   = new THREE.MeshStandardMaterial({ color: 0xeef3f7, metalness: 0.6, roughness: 0.32 });
const noseMat   = new THREE.MeshStandardMaterial({ color: 0xf4f7fa, metalness: 0.55, roughness: 0.28 });
const glassMat  = new THREE.MeshStandardMaterial({ color: 0x0a1622, emissive: 0x16324a, emissiveIntensity: .5, metalness: .9, roughness: .12 });
const liveryMat = new THREE.MeshStandardMaterial({ color: 0x123a78, metalness: .7, roughness: .35 });
const lineMat   = new THREE.MeshBasicMaterial({ color: 0x19e3ff });
const magnetMat = new THREE.MeshStandardMaterial({ color: 0x0c121b, emissive: 0x0a2e3a, emissiveIntensity: .8, metalness: .8, roughness: .4 });
const headMat   = new THREE.MeshBasicMaterial({ color: 0xeaffff });
const tailMat   = new THREE.MeshBasicMaterial({ color: 0xff3344 });

const HW = 5.4, HH = 4.6, CAR_LEN = 52, GAP_CAR = 3, NCARS = 3;
const totalTrain = NCARS * CAR_LEN + (NCARS - 1) * GAP_CAR;

for (let c = 0; c < NCARS; c++) {
  const car = new THREE.Group();
  const zc = -totalTrain / 2 + CAR_LEN / 2 + c * (CAR_LEN + GAP_CAR);
  const isHead = c === NCARS - 1;            // +Z 为前进方向 → 末节为车头
  const isTail = c === 0;
  const nose = (isHead) ? 0.40 : (isTail ? 0.30 : 0.10);
  const tail = (isTail) ? 0.40 : (isHead ? 0.30 : 0.10);

  car.add(new THREE.Mesh(carBody(CAR_LEN, HW, HH, nose, tail), bodyMat));

  // 侧窗玻璃带 + 涂装腰线 + 青色光带（沿车身轮廓）
  for (const side of [1, -1]) {
    const gp = [], lp = [], cp = [];
    for (let i = 0; i <= 30; i++) {
      const t = i / 30, s = profileShape(t, nose, tail);
      const z = (t - 0.5) * CAR_LEN;
      gp.push(new THREE.Vector3(side * HW * s * 0.96, HH * 1.18, z));   // 车窗(高)
      cp.push(new THREE.Vector3(side * HW * s * 0.99, HH * 0.62, z));   // 涂装腰线(中)
      lp.push(new THREE.Vector3(side * HW * s * 1.00, HH * 0.40, z));   // 光带(低)
    }
    car.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(gp), 30, 1.5, 8, false), glassMat));
    car.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cp), 30, 1.2, 8, false), liveryMat));
    car.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(lp), 30, 0.30, 6, false), lineMat));
  }

  // 车头驾驶舱风挡 + 前照灯 / 车尾尾灯
  if (isHead) {
    const ws = new THREE.Mesh(new THREE.SphereGeometry(HW * 0.7, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.42), glassMat);
    ws.scale.set(1, 0.7, 1.3); ws.position.set(0, HH * 1.15, CAR_LEN * 0.30);
    car.add(ws);
    for (const sx of [-1, 1]) {
      const hl = new THREE.Mesh(new THREE.SphereGeometry(0.7, 12, 12), headMat);
      hl.position.set(sx * HW * 0.45, HH * 0.45, CAR_LEN * 0.46); car.add(hl);
    }
  }
  if (isTail) {
    for (const sx of [-1, 1]) {
      const tl = new THREE.Mesh(new THREE.SphereGeometry(0.6, 12, 12), tailMat);
      tl.position.set(sx * HW * 0.45, HH * 0.5, -CAR_LEN * 0.46); car.add(tl);
    }
  }

  // 转向架 / 悬浮磁铁（车底，朝向轨道）—— EMS 抱轨 / EDS 磁铁阵列
  const bogie = new THREE.Mesh(new THREE.BoxGeometry(HW * 2.05, 1.6, CAR_LEN * 0.62), magnetMat);
  bogie.position.y = -0.5; car.add(bogie);

  // 本节独立的悬浮磁力线
  const fg = new THREE.Group();
  {
    const seg = [], rows = Math.floor(CAR_LEN / 5);
    for (let i = 0; i <= rows; i++) {
      const z = -CAR_LEN / 2 + i * (CAR_LEN / rows);
      for (const x of [-3.5, 3.5]) { seg.push(x, 0, z, x, -1, z); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3));
    fg.add(new THREE.LineSegments(g, fieldMat));
  }
  fg.position.y = -1.3;
  car.add(fg);

  // 沿编组的中心偏移：从车头最前端往后量（车头 isHead 在 +Z 方向）
  const k = (NCARS - 1) - c;            // 0=车头, 递增向后
  const offset = CAR_LEN / 2 + k * (CAR_LEN + GAP_CAR);

  scene.add(car);
  cars.push({ car, fg, offset });
}

// =============================================================
//  仿真状态与物理积分
// =============================================================
const sim = {
  s: 0,            // 沿轨道里程 (m)
  v: 0,            // 速度 (m/s)
  a: 0,            // 加速度 (m/s²)
  throttle: 0,     // 0..1 油门
  accelHold: false,// 加速锁定（点一下持续加速）
  keyAccel: false, // 键盘临时加速
  braking: false,
  odo: 0,          // 总里程 (m)
  gapMM: 0,
  showField: true,
  curvature: 0,
  susType: 'EDS',  // 悬浮类型：EDS 电动排斥 / EMS 电磁吸引
};

function physics(dt) {
  // 控制 → 推/制动力
  let F = 0;
  if (!sim.showField) {
    // 磁场断电：直线电机无推力、磁悬浮失效 —— 只能靠阻力/制动减速滑行
    sim.throttle = 0; sim.accelHold = false;
    if (sim.braking) F = -PHY.brakeMax * Math.min(1, sim.v / 4 + 0.15) * (sim.v > 0 ? 1 : 0);
  } else if (sim.braking) {
    sim.throttle = 0;
    F = -PHY.brakeMax * Math.min(1, sim.v / 4 + 0.15) * (sim.v > 0 ? 1 : 0);
  } else {
    sim.throttle = (sim.accelHold || sim.keyAccel) ? 1 : 0;
    F = PHY.thrustMax * sim.throttle;
  }
  // 气动阻力
  const drag = 0.5 * PHY.rho * PHY.CdA * sim.v * sim.v;
  const Fnet = F - drag - (sim.v > 0 ? 1200 : 0); // +少量磁阻/机械
  sim.a = Fnet / PHY.mass;
  sim.v = Math.max(0, Math.min(PHY.vLimit, sim.v + sim.a * dt));
  if (sim.braking && sim.v < 0.05) { sim.v = 0; sim.braking = false; setBrakeBtn(); }

  const ds = sim.v * dt;
  sim.s = (sim.s + ds) % TRACK_LEN;
  sim.odo += ds;

  // 悬浮间隙
  if (!sim.showField) {
    sim.gapMM = 0;                 // 断电落轨
  } else if (sim.susType === 'EDS') {
    // 电动排斥：必须先滑行，超起浮速度后磁力托起，间隙大(~100mm)
    const lift = THREE.MathUtils.clamp(sim.v / PHY.vTakeoff, 0, 1);
    sim.gapMM = PHY.gapMaxMM * (lift * lift * (3 - 2 * lift));   // smoothstep
  } else {
    // 电磁吸引：静止即悬浮，间隙小而恒定(~10mm)
    sim.gapMM = sim.v >= 0 ? 10 : 0;
  }
}

// =============================================================
//  相机模式
// =============================================================
const CAMS = ['自由', '跟车', '驾驶舱', '轨旁'];
let camMode = 1;            // 默认跟车，开局即可看到列车

// 切回自由视角时把观察焦点对准当前列车位置
function focusFreeOnTrain() {
  const f = frameAt(((sim.s - totalTrain / 2) % TRACK_LEN + TRACK_LEN) % TRACK_LEN / TRACK_LEN);
  controls.target.copy(f.pos);
  camera.position.copy(f.pos)
    .addScaledVector(f.T, -120).addScaledVector(f.N, 70).addScaledVector(f.B, 90);
  controls.update();
}
function setFov(f) { if (Math.abs(camera.fov - f) > 0.05) { camera.fov = f; camera.updateProjectionMatrix(); } }

function updateCamera(frame, dt) {
  const { pos, T, N, B } = frame;
  const sf = sim.v / PHY.vLimit;            // 速度系数 0..1
  if (camMode === 0) { setFov(55); controls.enabled = true; controls.update(); return; }
  controls.enabled = false;

  if (camMode === 1) {          // 跟车：机位在编组尾后方
    setFov(52 + sf * 26);
    const target = pos.clone().addScaledVector(T, -(totalTrain + 35) - sf * 20).addScaledVector(N, 34);
    camera.position.lerp(target, 1 - Math.pow(0.0008, dt));
    camera.lookAt(pos.clone().addScaledVector(T, -totalTrain * 0.4).addScaledVector(N, 6));
  } else if (camMode === 2) {   // 驾驶舱：车头第一视角，速度感最强
    setFov(58 + sf * 30);
    const target = pos.clone().addScaledVector(T, -4).addScaledVector(N, 7);
    camera.position.lerp(target, 1 - Math.pow(0.00002, dt));
    camera.lookAt(pos.clone().addScaledVector(T, 200).addScaledVector(N, 4));
  } else {                      // 轨旁掠过：固定机位看列车冲过
    setFov(40);
    camera.position.copy(pos).addScaledVector(B, 55).addScaledVector(N, 6);
    camera.lookAt(pos);
  }

  // 高速镜头抖动（轨旁机位除外）
  if (camMode !== 3 && sf > 0.3) {
    const amp = (sf - 0.3) * 1.6;
    camera.position.x += (Math.random() - 0.5) * amp;
    camera.position.y += (Math.random() - 0.5) * amp;
  }
}

// =============================================================
//  HUD
// =============================================================
const el = (id) => document.getElementById(id);
const ui = {
  speed: el('speed'), gap: el('gap'), power: el('power'), thrust: el('thrust'),
  accel: el('accel'), gforce: el('gforce'), dist: el('dist'),
  status: el('status'), liftBar: el('liftBar'), ring: el('ringFill'),
};
const RING_LEN = 2 * Math.PI * 86 * 0.75; // 270° 弧
ui.ring.style.strokeDasharray = RING_LEN;

function updateHUD() {
  const kmh = sim.v * 3.6;
  ui.speed.textContent = Math.round(kmh);
  ui.ring.style.strokeDashoffset = RING_LEN * (1 - Math.min(kmh / (PHY.vLimit * 3.6), 1));
  ui.gap.textContent = sim.gapMM.toFixed(0);
  const gapMax = sim.susType === 'EDS' ? PHY.gapMaxMM : 15;
  ui.liftBar.style.width = Math.min(100, sim.gapMM / gapMax * 100) + '%';

  const F = sim.braking ? -PHY.brakeMax : PHY.thrustMax * sim.throttle;
  ui.thrust.textContent = (F / 1000).toFixed(0);
  ui.power.textContent = (Math.max(0, F) * sim.v / 1e6).toFixed(1);
  ui.accel.textContent = sim.a.toFixed(2);
  ui.gforce.textContent = (sim.curvature * sim.v * sim.v / 9.81).toFixed(2);
  ui.dist.textContent = (sim.odo / 1000).toFixed(2);

  let st, cls = 'value status';
  if (!sim.showField) {
    st = sim.v > 0.1 ? '断电·惯性滑行' : '系统断电';
  } else if (sim.susType === 'EDS') {
    if (sim.v < 0.1) st = '系统待机';
    else if (sim.v < PHY.vTakeoff) st = '轮式滑行';
    else { st = '磁悬浮巡航'; cls += ' lev'; }
  } else {
    if (sim.v < 0.1) { st = '悬浮待机'; cls += ' lev'; }   // EMS 静止即悬浮
    else { st = '磁悬浮巡航'; cls += ' lev'; }
  }
  if (sim.showField && sim.braking && sim.v > 0.1) st = '电磁制动';
  ui.status.textContent = st;
  ui.status.className = cls;
}

// =============================================================
//  交互
// =============================================================
function setCamBtn() { el('btnCam').textContent = '◉ 视角: ' + CAMS[camMode]; }
el('btnCam').onclick = () => { camMode = (camMode + 1) % CAMS.length; if (camMode === 0) focusFreeOnTrain(); setCamBtn(); };
el('btnThrottle').onclick = (e) => {
  if (!sim.showField) return;                       // 无磁场无动力
  sim.braking = false; setBrakeBtn();
  sim.accelHold = !sim.accelHold;                 // 点一下锁定持续加速
  e.target.classList.toggle('active', sim.accelHold);
  e.target.textContent = sim.accelHold ? '⏸ 加速中 (点击断电)' : '▶ 启动 / 加速';
};
el('btnBrake').onclick = () => toggleBrake();
function toggleBrake() {
  sim.braking = !sim.braking;
  if (sim.braking) { sim.accelHold = false; resetThrottleBtn(); }
  setBrakeBtn();
}
function setBrakeBtn() { const b = el('btnBrake'); b.classList.toggle('active', sim.braking); b.textContent = sim.braking ? '■ 制动中' : '■ 制动'; }
el('btnSus').onclick = (e) => { sim.susType = sim.susType === 'EDS' ? 'EMS' : 'EDS'; e.target.textContent = '⇅ 悬浮: ' + sim.susType; };
function resetThrottleBtn() { sim.accelHold = false; const b = el('btnThrottle'); b.classList.remove('active'); b.textContent = '▶ 启动 / 加速'; }
el('btnField').onclick = (e) => {
  sim.showField = !sim.showField;
  statorMat.uniforms.uOn.value = sim.showField ? 1 : 0;
  cars.forEach(o => o.fg.visible = sim.showField);
  if (!sim.showField) resetThrottleBtn();          // 断电：复位油门按钮
  e.target.classList.toggle('active', sim.showField);
  e.target.textContent = '⚡ 磁场: ' + (sim.showField ? '开' : '关');
};

addEventListener('keydown', (e) => {
  if ((e.code === 'KeyW' || e.code === 'ArrowUp') && sim.showField) { sim.braking = false; setBrakeBtn(); sim.keyAccel = true; }
  if ((e.code === 'KeyS' || e.code === 'ArrowDown') && !e.repeat) { toggleBrake(); }
  if (e.code === 'KeyC') { camMode = (camMode + 1) % CAMS.length; if (camMode === 0) focusFreeOnTrain(); setCamBtn(); }
});
addEventListener('keyup', (e) => {
  if (e.code === 'KeyW' || e.code === 'ArrowUp') sim.keyAccel = false;
});

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight);
});

// =============================================================
//  主循环
// =============================================================
setCamBtn();
const clock = new THREE.Clock();
let flick = 0;

function tick() {
  const dt = Math.min(clock.getDelta(), 0.05);
  physics(dt);

  // 车头帧（供相机与曲率）
  const t = sim.s / TRACK_LEN;
  const headFrame = frameAt(t);
  const f2 = frameAt((t + 0.002) % 1);
  sim.curvature = headFrame.T.angleTo(f2.T) / (0.002 * TRACK_LEN);

  const gapY = GAP_VISUAL * (sim.gapMM / PHY.gapMaxMM);
  const M = new THREE.Matrix4();

  // 每节车各自沿轨道定位 → 铰接编组贴合弯道
  for (const o of cars) {
    let sc = ((sim.s - o.offset) % TRACK_LEN + TRACK_LEN) % TRACK_LEN;
    const f = frameAt(sc / TRACK_LEN);
    o.car.position.copy(f.pos).addScaledVector(f.N, gapY);
    o.car.quaternion.setFromRotationMatrix(M.makeBasis(f.B, f.N, f.T));
    if (sim.showField) o.fg.scale.y = Math.max(0.02, gapY);
  }

  // 悬浮磁力线闪烁
  if (sim.showField) {
    flick += dt * 18;
    fieldMat.opacity = 0.35 + 0.45 * Math.abs(Math.sin(flick)) * (sim.gapMM / PHY.gapMaxMM);
  }

  // 定子行波：相位以车速推进（直线同步电机）
  statorMat.uniforms.uPhase.value += sim.v * dt;
  statorMat.uniforms.uPower.value = THREE.MathUtils.clamp(sim.throttle + sim.v / PHY.vLimit * 0.4, 0, 1);

  updateCamera(headFrame, dt);
  updateHUD();
  composer.render();
  requestAnimationFrame(tick);
}

el('loading').classList.add('hide');
tick();

// =============================================================
//  三维场景：渲染器 / 天空 / 地面 / 光照 / 浮动原点 / 相机模式
// =============================================================
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createMaterials, skyMaterial, envSkyMaterial, MAX_MAG } from './materials.js';
import { Guideway } from './guideway.js';
import { TrainView } from './trainView.js';

export const CAMERAS = [
  { id: 'chase', name: '跟车' },
  { id: 'fly', name: '伴飞' },
  { id: 'cab', name: '驾驶室' },
  { id: 'side', name: '轨旁' },
  { id: 'magnet', name: '悬浮特写' },
  { id: 'aerial', name: '航拍' },
  { id: 'orbit', name: '自由' },
];

const TOD = {
  day: { top: 0x3f7fd4, hor: 0xd5e5f1, sun: [0.45, 0.8, 0.35], sunI: 2.4, sunC: 0xfff3e0, hemiI: 0.45, hemiS: 0xd6e8ff, hemiG: 0x6d7a52, fog: 0.00020, exp: 1.0, bloom: 0 },
  dusk: { top: 0x2b3a6b, hor: 0xf09a5c, sun: [-0.85, 0.13, 0.35], sunI: 1.6, sunC: 0xffae6b, hemiI: 0.3, hemiS: 0x8fa2d8, hemiG: 0x4a3f36, fog: 0.00026, exp: 1.08, bloom: 0.25 },
  night: { top: 0x02050c, hor: 0x0c1a33, sun: [0.3, 0.6, -0.5], sunI: 0.22, sunC: 0x9db8ff, hemiI: 0.08, hemiS: 0x3a4f7a, hemiG: 0x0a0c10, fog: 0.00032, exp: 1.2, bloom: 0.9 },
};

export class View3D {
  constructor(canvas) {
    const r = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(devicePixelRatio, 2));
    r.setSize(innerWidth, innerHeight);
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer = r;
    const scene = new THREE.Scene();
    this.scene = scene;
    this.camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.02, 14000);
    this.M = createMaterials();
    // 天空
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(10000, 32, 16), skyMaterial());
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    scene.add(this.sky);
    scene.fog = new THREE.FogExp2(0xd5e5f1, 0.0002);
    // 地面
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(30000, 30000), this.M.ground);
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = true;
    this.tile = 480;
    this.M.groundTex.repeat.set(30000 / this.tile, 30000 / this.tile);
    scene.add(this.ground);
    // 光照
    this.hemi = new THREE.HemisphereLight(0xd6e8ff, 0x6d7a52, 0.9);
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff3e0, 2.6);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 10; sc.far = 600;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    scene.add(this.sun, this.sun.target);
    // 车头灯（夜间）
    this.headLight = new THREE.SpotLight(0xfff6e0, 0, 400, 0.35, 0.5, 1.2);
    scene.add(this.headLight, this.headLight.target);
    // 后期
    this.composer = new EffectComposer(r);
    this.composer.addPass(new RenderPass(scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.6, 0.5, 0.8);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    // 相机控制
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.enabled = false;
    this.controls.minDistance = 3;
    this.controls.maxDistance = 1500;
    this.camMode = 'chase';
    this._camPos = new THREE.Vector3();
    this._camLook = new THREE.Vector3();
    this._camInit = false;
    this.sideCam = null;
    this.O = [0, 0, 0];
    this.guideway = null;
    this.trainView = new TrainView(scene, this.M);
    // 环境反射（由天空渐变生成 PMREM）
    this.pmrem = new THREE.PMREMGenerator(r);
    this.envScene = new THREE.Scene();
    this.envSky = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), envSkyMaterial());
    this.envScene.add(this.envSky);
    this.setTimeOfDay('day');
    addEventListener('resize', () => this.resize());
  }

  resize() {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, innerHeight);
    this.composer.setSize(innerWidth, innerHeight);
  }

  setSim(sim) {
    this.sim = sim;
    if (!this.guideway) this.guideway = new Guideway(this.scene, sim, this.M);
    else this.guideway.setSim(sim);
    this.trainView.build(sim);
    this._camInit = false;
    this.sideCam = null;
    // 预生成列车附近分块
    const O = sim.line.frame(sim.train.s, true).P;
    for (let i = 0; i < 12; i++) this.guideway.update(sim.train.s, sim.dir, O, 3);
  }

  setTimeOfDay(k) {
    const t = TOD[k];
    this.tod = k;
    const u = this.sky.material.uniforms;
    u.uTop.value.setHex(t.top); u.uHor.value.setHex(t.hor);
    u.uSun.value.set(...t.sun).normalize();
    u.uSunCol.value.setHex(t.sunC);
    this.scene.fog.color.setHex(t.hor);
    this.fogBase = new THREE.Color(t.hor);
    this.scene.fog.density = t.fog;
    this.sun.color.setHex(t.sunC); this.sun.intensity = t.sunI; this.sunBase = t.sunI; this.hemiBase = t.hemiI;
    this.sunDir = new THREE.Vector3(...t.sun).normalize();
    this.hemi.intensity = t.hemiI; this.hemi.color.setHex(t.hemiS); this.hemi.groundColor.setHex(t.hemiG);
    this.renderer.toneMappingExposure = t.exp;
    this.bloom.strength = t.bloom;
    this.M.lamp.color.setHex(k === 'night' ? 0xfff0c8 : 0xd8d2c0);
    this.headLight.intensity = k === 'night' ? 60 : k === 'dusk' ? 20 : 0;
    const eu = this.envSky.material.uniforms;
    eu.uTop.value.setHex(t.top); eu.uHor.value.setHex(t.hor); eu.uGnd.value.setHex(t.hemiG);
    eu.uSun.value.copy(u.uSun.value); eu.uSunCol.value.setHex(t.sunC).multiplyScalar(t.sunI * 0.3);
    if (this.envRT) this.envRT.dispose();
    this.envRT = this.pmrem.fromScene(this.envScene, 0.02);
    this.scene.environment = this.envRT.texture;
  }

  setCamera(mode) {
    this.camMode = mode;
    this._camInit = false;
    this.controls.enabled = mode === 'orbit';
    if (mode === 'orbit') {
      this.controls.target.set(0, 2, 0);
      this.camera.position.set(45, 22, 60);
      this.controls.update();
    }
    if (mode === 'side') this.sideCam = null;
  }

  // -----------------------------------------------------------
  update(sim, dt, ui) {
    const T = sim.train, line = sim.line;
    const fc = line.frame(T.s, true);
    const O = fc.P;
    this.O = O;
    this.guideway.update(T.s, sim.dir, O, 2);
    // 场可视化
    const secs = sim.activeSections();
    const Ls = sim.P.lsm.sectionLen;
    const L = sim.lsm.out;
    const fu = this._fu || (this._fu = { magS: new Float32Array(MAX_MAG), magI: new Float32Array(MAX_MAG) });
    fu.sTrain = T.s; fu.on = ui.fieldOn && !sim.faults.power;
    fu.amp = Math.min(1, L.I / sim.P.lsm.Imax);
    fu.delta = L.delta * Math.sign(T.v || 1) * sim.dir;
    fu.secA = secs[0] * Ls - T.s; fu.secB = (secs[secs.length - 1] + 1) * Ls - T.s;
    if (L.I < 1) { fu.secA = 1e9; fu.secB = -1e9; fu.on = ui.fieldOn; }
    fu.tau = sim.P.lsm.polePitch;
    fu.half = T.length / 2;
    fu.dir = Math.sign(T.v) || sim.dir;
    if (sim.type === 'EDS') {
      const E = sim.P.eds;
      let k = 0;
      for (const c of T.cars) for (const m of c.mods) {
        if (k >= MAX_MAG) break;
        fu.magS[k] = c.offset + m.x;
        const x = Math.abs(T.v) / E.vc;
        fu.magI[k] = Math.min(1.4, (Math.max(0, m.dz) / 0.06) * (x / Math.sqrt(1 + x * x)) * m.health * 1.2);
        k++;
      }
      fu.nMag = k;
      const tauC = sim.P.lsm.polePitch / (Math.PI * E.vc);
      fu.wake = Math.max(0.05, Math.abs(T.v) * tauC);
    }
    this.guideway.updateFields(fu);
    this.trainView.update(sim, O, { mag: ui.gapMag, fieldOn: ui.fieldOn, night: this.tod !== 'day' });
    // 地面 & 阴影 & 天空跟随
    this.ground.position.set(0, -O[1] - 0.05, 0);
    const tx = ((O[0] / this.tile) % 1 + 1) % 1, tz = ((-O[2] / this.tile) % 1 + 1) % 1;
    this.M.groundTex.offset.set(tx, tz);
    this.sun.position.copy(this.sunDir).multiplyScalar(300);
    this.sun.target.position.set(0, 0, 0);
    this._updateCamera(sim, dt, fc);
    this.sky.position.copy(this.camera.position);
    // 隧道内：遮挡日光与天空环境光，仅隧道灯照明
    const inT = line.inTunnel(T.s) ? 1 : 0;
    this.tunnelK = (this.tunnelK || 0) + (inT - (this.tunnelK || 0)) * Math.min(1, dt * 3);
    const k = this.tunnelK;
    this.sun.intensity = this.sunBase * (1 - 0.97 * k);
    this.hemi.intensity = this.hemiBase * (1 - 0.5 * k) + 0.7 * k;
    this.scene.environment = k > 0.5 ? null : this.envRT.texture;
    this.M.tunnel.emissiveIntensity = 0.35 + 0.65 * k;
    this.scene.fog.color.copy(this.fogBase).lerp(this._tunnelFog || (this._tunnelFog = new THREE.Color(0x1a1917)), k);
    // 车头灯
    const lead = T.s + sim.dir * (T.length / 2);
    const fl = line.frame(lead, true);
    this.headLight.position.set(fl.P[0] - O[0] + fl.U[0] * 1.2, fl.P[1] - O[1] + 1.2, fl.P[2] - O[2]);
    this.headLight.target.position.set(fl.P[0] - O[0] + fl.T[0] * sim.dir * 100, fl.P[1] - O[1], fl.P[2] - O[2] + fl.T[2] * sim.dir * 100);
  }

  _rel(f, l = 0, u = 0, t = 0, out = new THREE.Vector3()) {
    const O = this.O;
    return out.set(
      f.P[0] - O[0] + f.L[0] * l + f.U[0] * u + f.T[0] * t,
      f.P[1] - O[1] + f.L[1] * l + f.U[1] * u + f.T[1] * t,
      f.P[2] - O[2] + f.L[2] * l + f.U[2] * u + f.T[2] * t,
    );
  }

  _updateCamera(sim, dt, fc) {
    const cam = this.camera, T = sim.train, line = sim.line, d = sim.dir;
    const mode = this.camMode;
    if (mode === 'orbit') { this._fov(55); this.controls.update(); return; }
    const pos = new THREE.Vector3(), look = new THREE.Vector3();
    let fov = 55, stiff = 4;
    const v = Math.abs(T.v);
    if (mode === 'chase') {
      const sT = T.s - d * (T.length / 2 + 34);
      if (line.inTunnel(sT) || line.inTunnel(T.s - d * T.length / 2)) this._rel(line.frame(sT + d * 12, true), 0, 4.2, 0, pos);
      else this._rel(line.frame(sT, false), 5, 8.5, 0, pos);
      this._rel(line.frame(T.s + d * T.length * 0.2, false), 0, 2, 0, look);
      fov = 50 + Math.min(12, v / 12);
    } else if (mode === 'fly') {
      if (line.inTunnel(T.s + d * 25)) this._rel(line.frame(T.s + d * 25, true), 3.0, 3.4, 0, pos);
      else this._rel(line.frame(T.s + d * 25, false), 34, 7, 0, pos);
      this._rel(line.frame(T.s + d * 10, false), 0, 2, 0, look);
      fov = 50;
    } else if (mode === 'cab') {
      const V = sim.P.vehicle;
      const sL = T.s + d * (T.length / 2 - V.noseLen * (sim.type === 'EDS' ? 0.62 : 0.55));
      const car = d > 0 ? T.cars[T.cars.length - 1] : T.cars[0];
      const f = line.frame(sL, true);
      const h = (sim.type === 'EMS' ? 2.55 : 2.35) + car.zb;
      this._rel(f, car.lat.y, h, 0, pos);
      this._rel(line.frame(sL + d * 300, true), 0, h - 1.2, 0, look);
      fov = 62; stiff = 1e4;
    } else if (mode === 'side') {
      if (!this.sideCam || d * (T.s - this.sideCam.s) > T.length / 2 + 220) {
        const s = T.s + d * (T.length / 2 + 420);
        const tun = line.inTunnel(s);
        this.sideCam = { s, l: (tun ? 3.2 : 16) * (Math.random() < 0.5 ? 1 : -1), u: tun ? 2.2 : 1.5 + Math.random() * 4 };
        this._camInit = false;
      }
      this._rel(line.frame(this.sideCam.s, false), this.sideCam.l, this.sideCam.u, 0, pos);
      this._rel(line.frame(T.s + d * T.length * 0.35, true), 0, 2, 0, look);
      const dist = pos.distanceTo(look);
      fov = THREE.MathUtils.clamp(2 * Math.atan(40 / dist) * 57.3, 7, 60);
      stiff = 1e4;
    } else if (mode === 'magnet') {
      // 悬浮特写：置于头车最前端悬浮模块前方、磁铁高度，沿线路回望 —— 定子(上)/磁隙/电磁铁(下)
      const lead = d > 0 ? T.cars[T.cars.length - 1] : T.cars[0];
      const car = sim.selCar > 0 ? T.cars[sim.selCar] : lead;
      const md = d > 0 ? car.mods[car.mods.length - 1] : car.mods[0];
      const modLen = (car.len / sim.P.vehicle.nMod) * 0.9;
      const sM = T.s + car.offset + md.x;
      if (sim.type === 'EMS') {
        const f = line.frame(sM, true);
        this._rel(f, 1.17 + car.lat.y, -0.43, d * (modLen / 2 + 1.1), pos);
        this._rel(f, 1.15 + car.lat.y, -0.37, -d * 3, look);
        fov = 42;
      } else {
        const f = line.frame(sM, true);
        this._rel(f, 2.25, 1.75, d * 4.2, pos);
        this._rel(f, 1.75, 0.45, -d * 0.5, look);
        fov = 50;
      }
      stiff = 1e4;
    } else if (mode === 'aerial') {
      this._rel(line.frame(T.s - d * 120, false), -160, 260, 0, pos);
      this._rel(line.frame(T.s + d * 60, false), 0, 0, 0, look);
      fov = 45;
    }
    if (!this._camInit) { this._camPos.copy(pos); this._camLook.copy(look); this._camInit = true; }
    const k = 1 - Math.exp(-stiff * dt);
    this._camPos.lerp(pos, k);
    this._camLook.lerp(look, Math.min(1, k * 1.5));
    cam.position.copy(this._camPos);
    cam.up.set(0, 1, 0);
    cam.lookAt(this._camLook);
    this._fov(fov);
  }

  _fov(f) { if (Math.abs(this.camera.fov - f) > 0.05) { this.camera.fov += (f - this.camera.fov) * 0.2; this.camera.updateProjectionMatrix(); } }

  render() {
    if (this.bloom.strength > 0.01) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }
}

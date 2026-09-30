// =============================================================
//  列车三维模型：参数化放样车体 + 悬浮模块 / 超导转向架，按仿真状态逐帧定位
// =============================================================
import * as THREE from 'three';
import { frameMatrix } from './sweep.js';

// ---------- 车体截面（超椭圆）沿车长的变化 ----------
const STYLES = {
  EMS: { W: 1.85, bot: 0.35, top: 3.75, n: 3.2, win: [0.08, 0.5], liv: [-0.25, -0.06],
    nose(t) { return { w: 1 - 0.55 * t ** 2.4, top: 3.75 - (3.75 - 1.55) * t ** 1.7, bot: 0.35 + 0.15 * t * t, n: 3.2 - 0.8 * t }; },
    shield: [0.1, 0.42, 0.62] },
  EDS: { W: 1.45, bot: 0.25, top: 3.10, n: 2.3, win: [0.12, 0.55], liv: [-0.30, -0.12],
    nose(t) {
      const top = t < 0.3 ? 3.1 - 0.5 * (t / 0.3) ** 2 : 2.6 - 1.62 * ((t - 0.3) / 0.7) ** 1.25;
      return { w: 1 - 0.72 * t ** 1.8, top, bot: 0.25 + 0.25 * t * t, n: 2.3 - 0.3 * t };
    },
    shield: [0.14, 0.3, 0.75] },
};

function section(st, len, noseF, noseR, u) {
  // u ∈ [0, len]，+z 端为 u=len
  const endTaper = 0.7;
  let t = 0, nose = null;
  const dF = len - u, dR = u;
  if (noseF > 0 && dF < noseF) { t = 1 - dF / noseF; nose = st.nose(t); }
  else if (noseR > 0 && dR < noseR) { t = 1 - dR / noseR; nose = st.nose(t); }
  if (nose) return { w: st.W * nose.w, top: nose.top, bot: nose.bot, n: nose.n, t };
  const d = Math.min(noseF > 0 ? Infinity : dF, noseR > 0 ? Infinity : dR);
  if (d < endTaper) {
    const k = 1 - d / endTaper;
    return { w: st.W * (1 - 0.06 * k * k), top: st.top - 0.25 * k * k, bot: st.bot + 0.05 * k * k, n: st.n, t: 0 };
  }
  return { w: st.W, top: st.top, bot: st.bot, n: st.n, t: 0 };
}

function secPoint(sec, th, off = 0) {
  const c = Math.cos(th), s = Math.sin(th);
  const e = 2 / sec.n;
  const h = (sec.top - sec.bot) / 2, yc = (sec.top + sec.bot) / 2;
  const x = (sec.w + off) * Math.sign(c) * Math.abs(c) ** e;
  const y = yc + (h + off) * Math.sign(s) * Math.abs(s) ** e;
  return [x, y];
}

function uSamples(len, noseF, noseR) {
  const us = new Set([0, len]);
  const nN = 28;
  if (noseR > 0) for (let i = 0; i <= nN; i++) us.add(noseR * (i / nN) ** 1.6);
  else for (let i = 0; i <= 6; i++) us.add(0.7 * (i / 6));
  if (noseF > 0) for (let i = 0; i <= nN; i++) us.add(len - noseF * (i / nN) ** 1.6);
  else for (let i = 0; i <= 6; i++) us.add(len - 0.7 * (i / 6));
  for (let i = 0; i <= 14; i++) us.add(len * (i / 14));
  return [...us].filter((u) => u >= 0 && u <= len).sort((a, b) => a - b);
}

/** 车体表面片：θ∈[th0,th1]，u∈[u0,u1]（null=全长） */
function bodyPatch(st, len, noseF, noseR, th0, th1, off, uRange, tRange) {
  const R = Math.max(4, Math.ceil(Math.abs(th1 - th0) / 0.08));
  let us = uSamples(len, noseF, noseR);
  if (uRange) us = us.filter((u) => u >= uRange[0] && u <= uRange[1]);
  const pos = [], idx = [];
  const rows = [];
  for (const u of us) {
    const sec = section(st, len, noseF, noseR, u);
    if (tRange && (sec.t < tRange[0] || sec.t > tRange[1])) continue;
    rows.push(u);
    for (let j = 0; j <= R; j++) {
      const th = th0 + ((th1 - th0) * j) / R;
      const [x, y] = secPoint(sec, th, off);
      pos.push(x, y, u - len / 2);
    }
  }
  for (let i = 0; i < rows.length - 1; i++) {
    for (let j = 0; j < R; j++) {
      const a = i * (R + 1) + j, b = a + 1, c = a + R + 1, d = c + 1;
      if (th1 > th0) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function bodyGeometry(st, len, noseF, noseR) {
  const g = bodyPatch(st, len, noseF, noseR, -Math.PI / 2, Math.PI * 1.5, 0, null);
  // 端部封盖
  const caps = [];
  const pos = Array.from(g.attributes.position.array);
  const idx = Array.from(g.index.array);
  const R = Math.ceil((Math.PI * 2) / 0.08);
  const us = uSamples(len, noseF, noseR);
  // u=0 端外法线 −z，u=len 端 +z（θ 在 xy 平面逆时针递增）
  for (const [ui, flip] of [[0, true], [us.length - 1, false]]) {
    const sec = section(st, len, noseF, noseR, us[ui]);
    const ci = pos.length / 3;
    pos.push(0, (sec.top + sec.bot) / 2, us[ui] - len / 2);
    for (let j = 0; j < R; j++) {
      const a = ui * (R + 1) + j, b = a + 1;
      if (flip) idx.push(ci, b, a); else idx.push(ci, a, b);
    }
    caps.push(ci);
  }
  const g2 = new THREE.BufferGeometry();
  g2.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g2.setIndex(idx);
  g2.computeVertexNormals();
  return g2;
}

function stripeTexture(tau) {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 8;
  const g = c.getContext('2d');
  g.fillStyle = '#c0392b'; g.fillRect(0, 0, 32, 8);
  g.fillStyle = '#2d6cdf'; g.fillRect(32, 0, 32, 8);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.userData = { tau };
  return t;
}

export class TrainView {
  constructor(scene, M) {
    this.scene = scene;
    this.M = M;
    this.root = new THREE.Group();
    scene.add(this.root);
    this.cutaway = false;
    this.gapMag = 1;
  }

  build(sim) {
    this.dispose();
    this.sim = sim;
    const P = sim.P, V = P.vehicle, T = sim.train, type = sim.type;
    const st = STYLES[type];
    this.st = st;
    const M = this.M;
    // 独立材质（剖视模式可单独透明化）
    this.mat = {
      paint: M.paint.clone(), grey: M.paintGrey.clone(), livery: M.livery.clone(), win: M.windows.clone(), skirt: M.paint.clone(),
      under: M.under, magnet: M.magnet.clone(), sc: M.scMagnet, tire: M.tire,
      head: M.head.clone(), tail: M.tail.clone(), glow: M.gapGlow.clone(),
    };
    if (type === 'EDS') this.mat.livery.color.set(0x1b5fb8);
    const tex = stripeTexture(P.lsm.polePitch);
    this.mat.magnet.map = tex;
    this.cars = [];
    for (const c of T.cars) {
      const g = new THREE.Group();
      const isFirst = c.i === 0, isLast = c.i === T.cars.length - 1;
      const noseF = isLast ? V.noseLen : 0, noseR = isFirst ? V.noseLen : 0;
      const body = new THREE.Group();
      const shell = new THREE.Mesh(bodyGeometry(st, c.len, noseF, noseR), this.mat.paint);
      shell.castShadow = true;
      body.add(shell);
      // 侧窗带、涂装条
      const inner = [noseR + (noseR ? 0.6 : 1.0), c.len - noseF - (noseF ? 0.6 : 1.0)];
      for (const side of [1, -1]) {
        const [a0, a1] = st.win;
        const th = side > 0 ? [a0, a1] : [Math.PI - a1, Math.PI - a0];
        body.add(new THREE.Mesh(bodyPatch(st, c.len, noseF, noseR, th[0], th[1], 0.012, inner), this.mat.win));
        const [l0, l1] = st.liv;
        const tl = side > 0 ? [l0, l1] : [Math.PI - l1, Math.PI - l0];
        body.add(new THREE.Mesh(bodyPatch(st, c.len, noseF, noseR, tl[0], tl[1], 0.01, [0, c.len]), this.mat.livery));
      }
      // 驾驶室风挡
      const [t0, t1, thw] = st.shield;
      if (noseF) body.add(new THREE.Mesh(bodyPatch(st, c.len, noseF, 0, thw, Math.PI - thw, 0.015, [c.len - noseF, c.len], [t0, t1]), this.mat.win));
      if (noseR) body.add(new THREE.Mesh(bodyPatch(st, c.len, 0, noseR, thw, Math.PI - thw, 0.015, [0, noseR], [t0, t1]), this.mat.win));
      // 头灯 / 尾灯
      const lamps = {};
      for (const [end, z] of [['F', c.len / 2], ['R', -c.len / 2]]) {
        if ((end === 'F' && !noseF) || (end === 'R' && !noseR)) continue;
        const sec = section(st, c.len, noseF, noseR, end === 'F' ? c.len - 0.35 : 0.35);
        const hg = new THREE.Group(), tg = new THREE.Group();
        for (const sx of [-1, 1]) {
          const y = sec.bot + (sec.top - sec.bot) * 0.35;
          const h = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8), this.mat.head);
          h.position.set(sx * sec.w * 0.55, y, z + (end === 'F' ? -0.35 : 0.35));
          const t = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 8), this.mat.tail);
          t.position.copy(h.position); t.position.y -= 0.25;
          hg.add(h); tg.add(t);
        }
        body.add(hg, tg);
        lamps[end] = { head: hg, tail: tg };
      }
      // 车下结构
      const mods = [];
      const skirts = [];
      if (type === 'EMS') {
        const skL = c.len - noseF - noseR - 0.6;
        const skZ = (noseR - noseF) / 2;
        for (const side of [1, -1]) {
          const sk = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.1, skL), this.mat.skirt);
          sk.position.set(side * 1.82, -0.18, skZ);
          const claw = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.08, skL), this.mat.grey);
          claw.position.set(side * 1.42, -0.70, skZ);
          body.add(sk, claw);
          skirts.push(sk, claw);
        }
        const modLen = (c.len / V.nMod) * 0.9;
        for (const md of c.mods) {
          const mg = new THREE.Group();
          mg.position.z = md.x;
          const parts = [];
          for (const side of [1, -1]) {
            const lev = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.175, modLen), this.mat.magnet);
            lev.position.set(side * 1.15, -0.355 - 0.0875, 0);
            const gui = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.38, modLen * 0.9), this.mat.magnet);
            gui.position.set(side * 1.525, -0.23, 0);
            const bot = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.09, modLen * 0.96), this.mat.under);
            bot.position.set(side * 1.35, -0.575, 0);
            const arm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.95, modLen * 0.96), this.mat.under);
            arm.position.set(side * 1.68, -0.15, 0);
            const glow = new THREE.Mesh(new THREE.BoxGeometry(0.34, 1, modLen), this.mat.glow);
            glow.position.set(side * 1.15, -0.35, 0);
            mg.add(lev, gui, bot, arm, glow);
            parts.push(glow);
          }
          g.add(mg);
          mods.push({ g: mg, glows: parts });
        }
        tex.repeat.set(modLen / (2 * P.lsm.polePitch), 1);
      } else {
        for (const md of c.mods) {
          const mg = new THREE.Group();
          mg.position.z = md.x;
          const frame = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.32, 4.6), this.mat.under);
          frame.position.y = 0.30;
          mg.add(frame);
          const glows = [];
          for (const side of [1, -1]) {
            const scm = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.5, 5.0), this.mat.sc);
            scm.position.set(side * 1.73, P.eds.nullY - P.eds.dzWheel, 0);
            const arm = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.14, 3.6), this.mat.under);
            arm.position.set(side * 1.42, 0.35, 0);
            const gl = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.46, 4.8), this.mat.glow);
            gl.position.set(side * 1.85, P.eds.nullY - P.eds.dzWheel, 0);
            mg.add(scm, arm, gl);
            glows.push(gl);
          }
          const wheels = new THREE.Group();
          for (const side of [1, -1]) for (const z of [-1.3, 1.3]) {
            const w = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.3, 18), this.mat.tire);
            w.rotation.z = Math.PI / 2;
            w.position.set(side * 0.9, 0.33, z);
            wheels.add(w);
          }
          mg.add(wheels);
          g.add(mg);
          mods.push({ g: mg, glows, wheels });
        }
        // 气动制动板（车顶）
        if (!isFirst && !isLast) {
          const panel = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.05, 1.1), this.mat.grey);
          const hinge = new THREE.Group();
          hinge.position.set(0, st.top + 0.02, 0.55);
          panel.position.set(0, 0, -0.55);
          hinge.add(panel);
          body.add(hinge);
          c._aero = hinge;
        }
      }
      g.add(body);
      this.root.add(g);
      this.cars.push({ g, body, mods, lamps, skirts, aero: c._aero || null });
    }
    this.setCutaway(this.cutaway);
  }

  setCutaway(on) {
    this.cutaway = on;
    for (const m of [this.mat.paint, this.mat.grey, this.mat.livery, this.mat.win, this.mat.skirt]) {
      m.transparent = on; m.opacity = on ? 0.16 : 1; m.depthWrite = !on; m.needsUpdate = true;
    }
  }

  dispose() {
    this.root.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    this.root.clear();
    this.cars = [];
  }

  /**
   * @param O 浮动原点
   * @param opts { mag, fieldOn, night }
   */
  update(sim, O, opts) {
    const T = sim.train, line = sim.line, P = sim.P;
    const mag = opts.mag;
    const m4 = new THREE.Matrix4();
    const ems = sim.type === 'EMS';
    const g0 = ems ? P.lev.g0 : 0;
    const vis = (y) => (ems ? mag * y - g0 * (mag - 1) : mag * y);
    const lead = sim.dir > 0 ? T.cars.length - 1 : 0;
    for (let i = 0; i < T.cars.length; i++) {
      const c = T.cars[i], v = this.cars[i];
      const f = line.frame(T.s + c.offset, true);
      frameMatrix(f, O, m4);
      v.g.matrixAutoUpdate = false;
      v.g.matrix.copy(m4);
      const lat = c.lat.y * mag;
      let rMean = 0;
      for (const md of c.mods) rMean += md.r;
      rMean /= c.mods.length;
      v.body.position.set(lat, vis(c.zb - (ems ? rMean : 0)), 0);
      v.body.rotation.x = -c.th * mag;
      for (let j = 0; j < c.mods.length; j++) {
        const md = c.mods[j], mv = v.mods[j];
        mv.g.position.set(lat, vis(md.y - (ems ? md.r : 0)), md.x);
        if (ems) {
          const gapVis = Math.max(0.0005, md.gap * mag);
          const B = md.mag.nAct > 0 ? (md.mag.I / Math.max(md.gap, 1e-3)) / (P.lev.Inom / P.lev.g0) : 0;
          for (const gl of mv.glows) {
            gl.scale.y = gapVis;
            gl.position.y = -0.355 + gapVis / 2;
            gl.visible = opts.fieldOn && B > 0.05;
          }
        } else {
          for (const gl of mv.glows) gl.visible = opts.fieldOn;
          const lift = P.wheel.travel * (1 - T.gear);
          mv.wheels.position.y = lift;
        }
      }
      if (v.aero) v.aero.rotation.x = -sim.aeroBrake * 1.0;
      for (const end of ['F', 'R']) {
        const l = v.lamps[end];
        if (!l) continue;
        const isLead = i === lead && ((end === 'F') === (sim.dir > 0));
        l.head.visible = isLead;
        l.tail.visible = !isLead;
      }
    }
    if (ems) {
      this.mat.glow.opacity = 0.85;
    } else {
      this.mat.glow.opacity = 0.35 + 0.4 * Math.min(1, Math.abs(T.v) / 60);
    }
    this.mat.win.emissive.setHex(opts.night ? 0x5a4a30 : 0x000000);
  }
}

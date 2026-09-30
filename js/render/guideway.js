// =============================================================
//  轨道梁 / 功能件 / 桥墩 / 隧道 / 车站 / 沿线景物 —— 按 300 m 分块动态生成与回收
// =============================================================
import * as THREE from 'three';
import { sweepGeometry, frameMatrix } from './sweep.js';
import { statorFieldMaterial, coilWallMaterial } from './materials.js';
import { rng } from '../core/util.js';

const CHUNK = 300;
const STEP = 4;

// ---------------- 剖面（x=左, y=上；逆时针） ----------------
export const PROFILES = {
  EMS: {
    beam: [{ closed: true, pts: [[-0.85, -2.2], [0.85, -2.2], [0.85, -2.0], [0.62, -1.85], [0.62, -0.62], [0.95, -0.30], [1.40, -0.30], [1.40, 0.0], [-1.40, 0.0], [-1.40, -0.30], [-0.95, -0.30], [-0.62, -0.62], [-0.62, -1.85], [-0.85, -2.0]] }],
    // 长定子铁芯（机翼下方）
    stator: [
      { closed: true, pts: [[0.98, -0.345], [1.32, -0.345], [1.32, -0.30], [0.98, -0.30]] },
      { closed: true, pts: [[-1.32, -0.345], [-0.98, -0.345], [-0.98, -0.30], [-1.32, -0.30]] },
    ],
    // 侧向导向轨 + 顶面滑行面钢板
    rail: [
      { closed: true, pts: [[1.40, -0.42], [1.44, -0.42], [1.44, 0.02], [1.40, 0.02]] },
      { closed: true, pts: [[-1.44, -0.42], [-1.40, -0.42], [-1.40, 0.02], [-1.44, 0.02]] },
      { closed: false, pts: [[1.36, 0.012], [-1.36, 0.012]] },
    ],
    field: [{ closed: false, pts: [[0.98, -0.3465], [1.32, -0.3465]] }, { closed: false, pts: [[-1.32, -0.3465], [-0.98, -0.3465]] }],
    depth: 2.2, deckTop: 0,
  },
  EDS: {
    beam: [{ closed: true, pts: [[-2.35, -0.6], [2.35, -0.6], [2.35, 1.35], [1.95, 1.35], [1.95, 0.0], [-1.95, 0.0], [-1.95, 1.35], [-2.35, 1.35]] }],
    girder: [{ closed: true, pts: [[-1.9, -2.6], [1.9, -2.6], [2.2, -0.6], [-2.2, -0.6]] }],
    // 侧壁线圈面板
    panel: [
      { closed: false, pts: [[1.948, 1.25], [1.948, 0.08]] },
      { closed: false, pts: [[-1.948, 0.08], [-1.948, 1.25]] },
    ],
    field: [
      { closed: false, pts: [[1.944, 1.2], [1.944, 0.10]] },
      { closed: false, pts: [[-1.944, 0.10], [-1.944, 1.2]] },
    ],
    // 橡胶轮走行面（浅色条带）
    rail: [{ closed: false, pts: [[1.15, 0.006], [0.65, 0.006]] }, { closed: false, pts: [[-0.65, 0.006], [-1.15, 0.006]] }],
    depth: 3.2, deckTop: 0,
  },
};

function tunnelProfile() {
  const pts = [];
  const cx = 0, cy = 2.6, R = 5.6;
  pts.push([3.4, -0.6]);
  for (let k = 0; k <= 20; k++) {
    const a = -0.35 + (Math.PI + 0.7) * (k / 20);
    pts.push([cx + R * Math.cos(a), cy + R * Math.sin(a)]);
  }
  pts.push([-3.4, -0.6]);
  return [{ closed: false, pts }];
}

export class Guideway {
  constructor(scene, sim, M) {
    this.scene = scene;
    this.M = M;
    this.chunks = new Map();
    this.fieldMats = [];
    this.setSim(sim);
    // 共享几何
    this.treeGeo = new THREE.ConeGeometry(2.6, 9, 7); this.treeGeo.translate(0, 6.5, 0);
    this.trunkGeo = new THREE.CylinderGeometry(0.35, 0.45, 2.5, 6); this.trunkGeo.translate(0, 1.25, 0);
    this.boxGeo = new THREE.BoxGeometry(1, 1, 1); this.boxGeo.translate(0, 0.5, 0);
    this.lampGeo = new THREE.BoxGeometry(0.12, 0.25, 1.6);
    for (const g of [this.treeGeo, this.trunkGeo, this.boxGeo, this.lampGeo]) g._shared = true;
  }

  setSim(sim) {
    this.clear();
    this.sim = sim;
    this.line = sim.line;
    this.type = sim.type;
    this.prof = PROFILES[sim.type];
  }

  clear() {
    for (const c of this.chunks.values()) this._dispose(c);
    this.chunks.clear();
  }
  _dispose(c) {
    this.scene.remove(c.group);
    c.group.traverse((o) => {
      if (o.geometry && !o.geometry._shared && !o.isSprite) o.geometry.dispose();
      if (o.material && o.userData.ownMat) o.material.dispose();
    });
  }

  /** 按焦点加载/回收分块 */
  update(sFocus, dir, O, maxBuild = 2) {
    const L = this.line.length;
    const ahead = 5200, behind = 2200;
    const a = sFocus - (dir > 0 ? behind : ahead), b = sFocus + (dir > 0 ? ahead : behind);
    const k0 = Math.floor(Math.max(-CHUNK, a) / CHUNK), k1 = Math.floor(Math.min(L + CHUNK - 1, b) / CHUNK);
    for (const [k, c] of this.chunks) if (k < k0 - 1 || k > k1 + 1) { this._dispose(c); this.chunks.delete(k); }
    // 由近及远构建
    const order = [];
    for (let k = k0; k <= k1; k++) if (!this.chunks.has(k)) order.push(k);
    order.sort((x, y) => Math.abs(x * CHUNK + CHUNK / 2 - sFocus) - Math.abs(y * CHUNK + CHUNK / 2 - sFocus));
    for (let i = 0; i < Math.min(maxBuild, order.length); i++) this._build(order[i]);
    for (const c of this.chunks.values()) c.group.position.set(c.O[0] - O[0], c.O[1] - O[1], c.O[2] - O[2]);
  }

  /** 同步场可视化着色器 */
  updateFields(u) {
    for (const c of this.chunks.values()) {
      const m = c.fieldMat;
      if (!m) continue;
      const un = m.uniforms;
      un.uRel.value = c.s0 - u.sTrain;
      un.uAmp.value = u.amp; un.uDelta.value = u.delta; un.uOn.value = u.on ? 1 : 0;
      un.uSecA.value = u.secA; un.uSecB.value = u.secB;
      un.uTau.value = u.tau;
      if (this.type === 'EMS') un.uHalf.value = u.half;
      else {
        un.uNMag.value = u.nMag; un.uMagS.value = u.magS; un.uMagI.value = u.magI;
        un.uWake.value = u.wake; un.uDir.value = u.dir;
      }
      c.fieldMesh.visible = u.on;
    }
  }

  _build(k) {
    const line = this.line, L = line.length, M = this.M, P = this.prof;
    const s0 = k * CHUNK, s1 = s0 + CHUNK;
    const O = line.frame(s0, true).P;
    const group = new THREE.Group();
    const c = { k, s0, s1, O, group };
    const rand = rng(1000 + k * 7919);
    const addSweep = (polys, mat, opt = {}, a = s0, b = s1) => {
      if (b <= a) return null;
      const g = sweepGeometry(line, a, b, opt.step || STEP, polys, { origin: O, ...opt });
      const m = new THREE.Mesh(g, mat);
      m.receiveShadow = opt.receive !== false;
      m.castShadow = !!opt.cast;
      group.add(m);
      return m;
    };
    // 线路范围（两端各延伸 60 m 作为尽头）
    const a = Math.max(s0, -60), b = Math.min(s1, L + 60);
    if (b > a) {
      addSweep(P.beam, M.concrete, { cast: true }, a, b);
      if (this.type === 'EMS') {
        addSweep(P.stator, M.stator, {}, a, b);
        addSweep(P.rail, M.rail, {}, a, b);
        const fm = statorFieldMaterial();
        fm.uniforms.uTau.value = this.sim.P.lsm.polePitch;
        c.fieldMat = fm;
        c.fieldMesh = addSweep(P.field, fm, { withS: true, receive: false }, a, b);
        c.fieldMesh.userData.ownMat = true;
        c.fieldMesh.renderOrder = 2;
      } else {
        addSweep(P.panel, M.coilPanel, {}, a, b);
        addSweep(P.rail, M.concreteDark, {}, a, b);
        const fm = coilWallMaterial();
        const E = this.sim.P.eds;
        fm.uniforms.uNullY.value = E.nullY;
        fm.uniforms.uS0Mod.value = ((s0 % 0.9) + 0.9) % 0.9;
        fm.uniforms.uTau.value = this.sim.P.lsm.polePitch;
        c.fieldMat = fm;
        c.fieldMesh = addSweep(P.field, fm, { withS: true, withV: true, receive: false }, a, b);
        c.fieldMesh.userData.ownMat = true;
        c.fieldMesh.renderOrder = 2;
      }
    }
    // 隧道 / 高架
    const tunnels = line.tunnels.filter(([ta, tb]) => tb > s0 && ta < s1);
    const segs = splitByTunnels(Math.max(a, s0), Math.min(b, s1), tunnels);
    for (const sg of segs) {
      if (sg.tunnel) {
        addSweep(tunnelProfile(), M.tunnel, { banked: false, step: 6, smooth: true }, sg.a, sg.b);
        this._berm(group, O, sg.a, sg.b, rand);
        // 隧道灯
        const n = Math.floor((sg.b - sg.a) / 40);
        if (n > 0) {
          const im = new THREE.InstancedMesh(this.lampGeo, M.lamp, n * 2);
          const m4 = new THREE.Matrix4(), tr = new THREE.Matrix4();
          let i = 0;
          for (let j = 0; j < n; j++) {
            const s = sg.a + 20 + j * 40;
            const f = line.frame(s, false);
            for (const side of [1, -1]) {
              frameMatrix(f, O, m4);
              tr.makeTranslation(side * 4.9, 4.2, 0);
              im.setMatrixAt(i++, m4.clone().multiply(tr));
            }
          }
          group.add(im);
        }
      } else {
        this._piers(group, O, sg.a, sg.b);
        if (this.type === 'EDS') addSweep(P.girder, M.concreteDark, {}, sg.a, sg.b);
        this._scenery(group, O, sg.a, sg.b, rand);
      }
    }
    // 隧道口
    for (const [ta, tb] of line.tunnels) {
      for (const [sp, sd] of [[ta, 1], [tb, -1]]) if (sp >= s0 && sp < s1) this._portal(group, O, sp, sd);
    }
    // 车站
    for (const st of line.stations) if (st.s + 150 > s0 && st.s - 150 < s1) this._station(group, O, st, s0, s1);
    // 里程标
    for (let km = Math.ceil(s0 / 1000) * 1000; km < s1; km += 1000) if (km >= 0 && km <= L) this._kmPost(group, O, km);
    // 尽头挡块
    for (const se of [-60, L + 60]) if (se >= s0 && se < s1) {
      const f = line.frame(se, true);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(this.type === 'EMS' ? 3.2 : 4.8, 2.4, 1.5), M.concreteDark);
      mesh.applyMatrix4(frameMatrix(f, O));
      group.add(mesh);
    }
    this.scene.add(group);
    this.chunks.set(k, c);
  }

  _piers(group, O, a, b) {
    const line = this.line, M = this.M, span = line.span, depth = this.prof.depth;
    const k0 = Math.ceil(a / span), k1 = Math.floor(b / span);
    const n = k1 - k0 + 1;
    if (n <= 0) return;
    const geo = this.type === 'EMS' ? new THREE.BoxGeometry(1.5, 1, 1.9) : new THREE.BoxGeometry(2.6, 1, 2.2);
    geo.translate(0, -0.5, 0);
    const im = new THREE.InstancedMesh(geo, M.concrete, n);
    const capGeo = new THREE.BoxGeometry(this.type === 'EMS' ? 2.6 : 5.0, 1.0, 2.4);
    const cap = new THREE.InstancedMesh(capGeo, M.concrete, n);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
    let i = 0;
    for (let kk = k0; kk <= k1; kk++) {
      const s = kk * span;
      const f = line.frame(s, false);
      const top = f.P[1] - depth;
      const h = Math.max(0.5, top);
      const yaw = Math.atan2(-f.T[2], f.T[0]);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
      p.set(f.P[0] - O[0], top - O[1], f.P[2] - O[2]);
      sc.set(1, h, 1);
      m4.compose(p, q, sc);
      im.setMatrixAt(i, m4);
      p.y = top - 0.5 - O[1];
      sc.set(1, 1, 1);
      m4.compose(p, q, sc);
      cap.setMatrixAt(i, m4);
      i++;
    }
    im.receiveShadow = true;
    group.add(im, cap);
  }

  _berm(group, O, a, b, rand) {
    const line = this.line;
    const prof = (s) => {
      const f = line.frame(s, false);
      const elev = f.P[1];
      let dEnd = Infinity;
      for (const [ta, tb] of line.tunnels) if (s >= ta && s <= tb) dEnd = Math.min(s - ta, tb - s);
      const H0 = 55 + 22 * Math.sin(s / 740) + 12 * Math.sin(s / 233 + 1.3);
      const H = 14 + (H0 - 14) * Math.min(1, dEnd / 180) ** 0.7;
      const pts = [];
      const W = 95 + 30 * Math.sin(s / 510);
      for (let i = 0; i <= 20; i++) {
        const x = -230 + (460 * i) / 20;
        const y = -elev + (elev + H) * Math.exp(-((x / W) ** 2)) + 3 * Math.sin(x * 0.05 + s * 0.01);
        pts.push([-x, Math.max(-elev, y)]);
      }
      return [{ closed: false, pts }];
    };
    const g = sweepGeometry(line, a, b, 20, null, { origin: O, banked: false, profileFn: prof, smooth: true });
    const m = new THREE.Mesh(g, this.M.berm);
    m.receiveShadow = true;
    group.add(m);
  }

  _portal(group, O, s, sd) {
    const f = this.line.frame(s, false);
    const shape = new THREE.Shape();
    shape.moveTo(-22, -0.6 - 3); shape.lineTo(22, -3.6); shape.lineTo(22, 13); shape.lineTo(-22, 13); shape.lineTo(-22, -3.6);
    const hole = new THREE.Path();
    const R = 5.6, cy = 2.6;
    hole.moveTo(3.4, -0.6);
    for (let k = 0; k <= 24; k++) { const a = -0.35 + (Math.PI + 0.7) * (k / 24); hole.lineTo(R * Math.cos(a), cy + R * Math.sin(a)); }
    hole.lineTo(-3.4, -0.6);
    shape.holes.push(hole);
    const g = new THREE.ExtrudeGeometry(shape, { depth: 1.2, bevelEnabled: false });
    g.translate(0, 0, sd > 0 ? -1.2 : 0);
    const m = new THREE.Mesh(g, this.M.portal);
    m.applyMatrix4(frameMatrix(f, O));
    // 缓冲结构（抑制微气压波的洞口延伸罩）
    const hood = sweepGeometry(this.line, sd > 0 ? s - 60 : s, sd > 0 ? s : s + 60, 6, [{ closed: false, pts: tunnelProfile()[0].pts.map(([x, y]) => [x * 1.05, y * 1.02]) }], { origin: O, banked: false });
    const hm = new THREE.Mesh(hood, this.M.portal);
    group.add(m, hm);
  }

  _station(group, O, st, s0, s1) {
    const line = this.line, M = this.M;
    const a = Math.max(s0, st.s - 110), b = Math.min(s1, st.s + 110);
    if (b <= a) return;
    const ems = this.type === 'EMS';
    const xIn = ems ? 2.05 : 2.4, xOut = xIn + 7, yTop = ems ? 1.05 : 1.4;
    const plat = [
      { closed: true, pts: [[xIn, -3.0], [xOut, -3.0], [xOut, yTop], [xIn, yTop]] },
      { closed: true, pts: [[-xOut, -3.0], [-xIn, -3.0], [-xIn, yTop], [-xOut, yTop]] },
    ];
    let g = sweepGeometry(line, a, b, 5, plat, { origin: O, banked: false });
    group.add(Object.assign(new THREE.Mesh(g, M.platform), { receiveShadow: true }));
    const roof = [{ closed: true, pts: [[-xOut - 1, 7.4], [xOut + 1, 7.4], [xOut + 1, 7.8], [0, 8.6], [-xOut - 1, 7.8]] }];
    g = sweepGeometry(line, a, b, 5, roof, { origin: O, banked: false });
    group.add(new THREE.Mesh(g, M.canopy));
    // 站台门/玻璃幕墙
    const glass = [{ closed: false, pts: [[xIn + 0.2, yTop], [xIn + 0.2, yTop + 2.2]] }, { closed: false, pts: [[-xIn - 0.2, yTop + 2.2], [-xIn - 0.2, yTop]] }];
    g = sweepGeometry(line, a, b, 5, glass, { origin: O, banked: false });
    group.add(new THREE.Mesh(g, M.glass));
    // 立柱
    const n = Math.floor((b - a) / 12);
    if (n > 0) {
      const colG = new THREE.BoxGeometry(0.5, 1, 0.5); colG.translate(0, 0.5, 0);
      const im = new THREE.InstancedMesh(colG, M.column, n * 2);
      const m4 = new THREE.Matrix4(), sc = new THREE.Matrix4();
      let i = 0;
      for (let j = 0; j < n; j++) {
        const f = line.frame(a + 6 + j * 12, false);
        for (const side of [1, -1]) {
          frameMatrix(f, O, m4);
          sc.makeTranslation(side * (xOut - 0.5), yTop, 0).multiply(new THREE.Matrix4().makeScale(1, 7.4 - yTop, 1));
          im.setMatrixAt(i++, m4.clone().multiply(sc));
        }
      }
      group.add(im);
    }
    // 站名牌
    if (st.s >= s0 && st.s < s1) {
      const f = line.frame(st.s, false);
      for (const side of [1, -1]) {
        const sp = textSprite(st.name, '#0d2b55', '#ffffff');
        sp.scale.set(10, 2.5, 1);
        sp.position.set(f.P[0] - O[0] + f.L[0] * side * (xOut - 1) , f.P[1] - O[1] + 6.2, f.P[2] - O[2] + f.L[2] * side * (xOut - 1));
        group.add(sp);
      }
      // 站房
      const bld = new THREE.Mesh(new THREE.BoxGeometry(60, 14, 30), M.building);
      const fm = frameMatrix(f, O);
      bld.applyMatrix4(fm.clone().multiply(new THREE.Matrix4().makeTranslation(xOut + 26, -f.P[1] + 7, 0)));
      group.add(bld);
    }
  }

  _kmPost(group, O, s) {
    const f = this.line.frame(s, false);
    const sp = textSprite(`K${(s / 1000).toFixed(0)}`, '#f2b705', '#1a1a1a');
    sp.scale.set(2.4, 1.2, 1);
    const x = this.type === 'EMS' ? 2.2 : 2.9;
    sp.position.set(f.P[0] - O[0] + f.L[0] * x, f.P[1] - O[1] + 1.8, f.P[2] - O[2] + f.L[2] * x);
    group.add(sp);
  }

  _scenery(group, O, a, b, rand) {
    const line = this.line, M = this.M;
    for (const st of line.stations) if (Math.abs((a + b) / 2 - st.s) < 400) return;
    const nT = Math.floor(((b - a) / CHUNK) * 70);
    if (nT <= 0) return;
    const trees = new THREE.InstancedMesh(this.treeGeo, M.tree, nT);
    const trunks = new THREE.InstancedMesh(this.trunkGeo, M.trunk, nT);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3();
    for (let i = 0; i < nT; i++) {
      const s = a + rand() * (b - a);
      const f = line.frame(s, false);
      const side = rand() < 0.5 ? -1 : 1;
      const d = 22 + Math.pow(rand(), 0.7) * 420;
      p.set(f.P[0] - O[0] + f.L[0] * side * d, -O[1], f.P[2] - O[2] + f.L[2] * side * d);
      const k = 0.6 + rand() * 0.9;
      sc.set(k, k * (0.8 + rand() * 0.5), k);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * 6.28);
      m4.compose(p, q, sc);
      trees.setMatrixAt(i, m4); trunks.setMatrixAt(i, m4);
    }
    trees.castShadow = false;
    group.add(trees, trunks);
    // 零星建筑
    if (rand() < 0.35) {
      const nb = 2 + Math.floor(rand() * 5);
      const bl = new THREE.InstancedMesh(this.boxGeo, M.building, nb);
      for (let i = 0; i < nb; i++) {
        const s = a + rand() * (b - a);
        const f = line.frame(s, false);
        const side = rand() < 0.5 ? -1 : 1;
        const d = 60 + rand() * 500;
        p.set(f.P[0] - O[0] + f.L[0] * side * d, -O[1], f.P[2] - O[2] + f.L[2] * side * d);
        sc.set(10 + rand() * 25, 6 + rand() * 22, 10 + rand() * 25);
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * 6.28);
        m4.compose(p, q, sc);
        bl.setMatrixAt(i, m4);
      }
      group.add(bl);
    }
  }
}

function splitByTunnels(a, b, tunnels) {
  const out = [];
  let cur = a;
  const ts = tunnels.map(([x, y]) => [Math.max(a, x), Math.min(b, y)]).filter(([x, y]) => y > x).sort((p, q) => p[0] - q[0]);
  for (const [x, y] of ts) {
    if (x > cur) out.push({ a: cur, b: x, tunnel: false });
    out.push({ a: x, b: y, tunnel: true });
    cur = y;
  }
  if (b > cur) out.push({ a: cur, b, tunnel: false });
  return out;
}

const spriteCache = new Map();
export function textSprite(text, bg, fg) {
  const key = text + bg + fg;
  let mat = spriteCache.get(key);
  if (!mat) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = bg; g.fillRect(0, 0, 256, 64);
    g.fillStyle = fg; g.font = 'bold 38px "Microsoft YaHei", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, 128, 34);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    mat = new THREE.SpriteMaterial({ map: t });
    spriteCache.set(key, mat);
  }
  return new THREE.Sprite(mat);
}

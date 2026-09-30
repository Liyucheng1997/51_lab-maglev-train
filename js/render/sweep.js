// =============================================================
//  沿线路扫掠 2D 剖面生成几何（每条剖面边独立法线 → 棱角分明）
//  剖面坐标 (x=左, y=上)，以线路局部坐标系展开；顶点相对 chunk 原点，避免 float32 精度问题
// =============================================================
import * as THREE from 'three';

/**
 * @param line    Line
 * @param s0,s1   里程范围
 * @param step    采样步长
 * @param polys   [{pts:[[x,y],...], closed:bool}]，按逆时针给出外轮廓（法线朝外）
 * @param opt     { banked=true, origin:[x,y,z], withS=false, withV=false, profileFn(s)->polys }
 */
export function sweepGeometry(line, s0, s1, step, polys, opt = {}) {
  const banked = opt.banked !== false;
  const O = opt.origin;
  const n = Math.max(1, Math.ceil((s1 - s0) / step));
  const frames = [];
  for (let i = 0; i <= n; i++) {
    const s = s0 + ((s1 - s0) * i) / n;
    frames.push({ s, f: line.frame(s, banked) });
  }
  const pos = [], nor = [], idx = [], aS = [], aV = [];
  let base = 0;
  const pp = opt.profileFn ? null : polys;
  const edgesOf = (ps) => {
    const out = [];
    for (const p of ps) {
      const m = p.pts.length;
      const E = p.closed ? m : m - 1;
      // 平滑模式：顶点法线取相邻两边法线平均
      const en = [];
      for (let k = 0; k < E; k++) {
        const a = p.pts[k], b = p.pts[(k + 1) % m];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        en.push([(b[1] - a[1]) / l, -(b[0] - a[0]) / l]);
      }
      const vn = (k) => {
        const e0 = en[(k - 1 + E) % E], e1 = en[k % E];
        const u = !p.closed && k === 0 ? en[0] : !p.closed && k === E ? en[E - 1] : [e0[0] + e1[0], e0[1] + e1[1]];
        const l = Math.hypot(u[0], u[1]) || 1;
        return [u[0] / l, u[1] / l];
      };
      for (let k = 0; k < E; k++) out.push([p.pts[k], p.pts[(k + 1) % m], vn(k), vn(k + 1)]);
    }
    return out;
  };
  const fixedEdges = pp ? edgesOf(pp) : null;
  const nEdges = fixedEdges ? fixedEdges.length : edgesOf(opt.profileFn(s0)).length;
  for (let e = 0; e < nEdges; e++) {
    for (let i = 0; i <= n; i++) {
      const { s, f } = frames[i];
      const edges = fixedEdges || edgesOf(opt.profileFn(s));
      const [a, b, na, nb] = edges[e];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const len = Math.hypot(dx, dy) || 1;
      const nx = dy / len, ny = -dx / len;
      for (const p of [a, b]) {
        const pn = opt.smooth ? (p === a ? na : nb) : [nx, ny];
        const N = [f.L[0] * pn[0] + f.U[0] * pn[1], f.L[1] * pn[0] + f.U[1] * pn[1], f.L[2] * pn[0] + f.U[2] * pn[1]];
        pos.push(
          f.P[0] - O[0] + f.L[0] * p[0] + f.U[0] * p[1],
          f.P[1] - O[1] + f.L[1] * p[0] + f.U[1] * p[1],
          f.P[2] - O[2] + f.L[2] * p[0] + f.U[2] * p[1],
        );
        nor.push(N[0], N[1], N[2]);
        if (opt.withS) aS.push(s - s0);
        if (opt.withV) aV.push(p[1]);
      }
    }
    for (let i = 0; i < n; i++) {
      const v0 = base + i * 2, v1 = v0 + 1, v2 = v0 + 2, v3 = v0 + 3;
      idx.push(v0, v2, v1, v1, v2, v3);
    }
    base += (n + 1) * 2;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  if (opt.withS) g.setAttribute('aS', new THREE.Float32BufferAttribute(aS, 1));
  if (opt.withV) g.setAttribute('aV', new THREE.Float32BufferAttribute(aV, 1));
  g.setIndex(idx);
  fixWinding(g);
  return g;
}

/** 按期望法线统一三角形朝向 */
export function fixWinding(g) {
  const p = g.attributes.position.array, n = g.attributes.normal.array, id = g.index.array;
  for (let t = 0; t < id.length; t += 3) {
    const a = id[t], b = id[t + 1], c = id[t + 2];
    const ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2];
    const vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * n[a * 3] + cy * n[a * 3 + 1] + cz * n[a * 3 + 2] < 0) { id[t + 1] = c; id[t + 2] = b; }
  }
  g.index.needsUpdate = true;
}

/** 由线路局部坐标系得到 three.js 矩阵（X=左, Y=上, Z=前） */
export function frameMatrix(f, O, m = new THREE.Matrix4()) {
  m.set(
    f.L[0], f.U[0], f.T[0], f.P[0] - O[0],
    f.L[1], f.U[1], f.T[1], f.P[1] - O[1],
    f.L[2], f.U[2], f.T[2], f.P[2] - O[2],
    0, 0, 0, 1,
  );
  return m;
}

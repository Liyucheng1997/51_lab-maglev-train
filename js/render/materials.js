// =============================================================
//  材质与着色器
// =============================================================
import * as THREE from 'three';

export function createMaterials() {
  const M = {};
  M.concrete = new THREE.MeshStandardMaterial({ color: 0xc9c5bc, roughness: 0.92, metalness: 0.0 });
  M.concreteDark = new THREE.MeshStandardMaterial({ color: 0x8e8a82, roughness: 0.95 });
  M.steel = new THREE.MeshStandardMaterial({ color: 0x59626c, roughness: 0.42, metalness: 0.75 });
  M.stator = new THREE.MeshStandardMaterial({ color: 0x5b626b, roughness: 0.45, metalness: 0.6 });
  M.rail = new THREE.MeshStandardMaterial({ color: 0x7c848c, roughness: 0.35, metalness: 0.85 });
  M.coilPanel = new THREE.MeshStandardMaterial({ color: 0x4d5560, roughness: 0.7, metalness: 0.2 });
  M.tunnel = new THREE.MeshStandardMaterial({ color: 0x8a867e, roughness: 0.95, side: THREE.DoubleSide, emissive: 0x2e2b26, emissiveIntensity: 0.35 });
  M.berm = new THREE.MeshStandardMaterial({ color: 0x5d7a45, roughness: 1.0, flatShading: false });
  M.portal = new THREE.MeshStandardMaterial({ color: 0xa9a59c, roughness: 0.9, side: THREE.DoubleSide });
  M.lamp = new THREE.MeshBasicMaterial({ color: 0xfff3d0 });
  M.platform = new THREE.MeshStandardMaterial({ color: 0xd8d6d0, roughness: 0.85 });
  M.canopy = new THREE.MeshStandardMaterial({ color: 0xdfe8f0, roughness: 0.25, metalness: 0.3, transparent: true, opacity: 0.45, depthWrite: false });
  M.column = new THREE.MeshStandardMaterial({ color: 0xe9edf2, roughness: 0.4, metalness: 0.3 });
  M.glass = new THREE.MeshStandardMaterial({ color: 0x9fc3d8, roughness: 0.1, metalness: 0.4, transparent: true, opacity: 0.55 });
  M.tree = new THREE.MeshStandardMaterial({ color: 0x3f6b35, roughness: 1 });
  M.trunk = new THREE.MeshStandardMaterial({ color: 0x5b4331, roughness: 1 });
  M.building = new THREE.MeshStandardMaterial({ color: 0xbfc4ca, roughness: 0.8 });
  M.sign = new THREE.MeshBasicMaterial({ color: 0xffffff });

  // 地面：田块纹理
  const gc = document.createElement('canvas');
  gc.width = gc.height = 1024;
  const g = gc.getContext('2d');
  const cols = ['#6e8f4e', '#7d9a55', '#8aa35c', '#667f45', '#9aa76a', '#7a8b52', '#8b8f5a'];
  g.fillStyle = '#708f4f'; g.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 26; i++) {
    g.fillStyle = cols[i % cols.length];
    const x = Math.random() * 1024, y = Math.random() * 1024, w = 120 + Math.random() * 300, h = 80 + Math.random() * 260;
    g.fillRect(x, y, w, h); g.fillRect(x - 1024, y, w, h); g.fillRect(x, y - 1024, w, h); g.fillRect(x - 1024, y - 1024, w, h);
  }
  const img = g.getImageData(0, 0, 1024, 1024);
  for (let i = 0; i < img.data.length; i += 4) { const n = (Math.random() - 0.5) * 18; img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n * 0.6; }
  g.putImageData(img, 0, 0);
  g.strokeStyle = 'rgba(90,80,60,0.55)'; g.lineWidth = 3;
  for (let i = 0; i < 6; i++) { g.beginPath(); const y = Math.random() * 1024; g.moveTo(0, y); g.lineTo(1024, y + (Math.random() - 0.5) * 80); g.stroke(); }
  const gt = new THREE.CanvasTexture(gc);
  gt.wrapS = gt.wrapT = THREE.RepeatWrapping;
  gt.colorSpace = THREE.SRGBColorSpace;
  gt.anisotropy = 8;
  M.groundTex = gt;
  M.ground = new THREE.MeshStandardMaterial({ map: gt, roughness: 1, metalness: 0 });

  // 车体涂装
  M.paint = new THREE.MeshStandardMaterial({ color: 0xf2f4f6, roughness: 0.28, metalness: 0.35 });
  M.paintGrey = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.35, metalness: 0.5 });
  M.livery = new THREE.MeshStandardMaterial({ color: 0x1d4f9c, roughness: 0.3, metalness: 0.4 });
  M.windows = new THREE.MeshStandardMaterial({ color: 0x0c1520, roughness: 0.08, metalness: 0.9, emissive: 0x0, emissiveIntensity: 0.6 });
  M.under = new THREE.MeshStandardMaterial({ color: 0x2b3036, roughness: 0.6, metalness: 0.6 });
  M.magnet = new THREE.MeshStandardMaterial({ color: 0x4a2f22, roughness: 0.5, metalness: 0.6 });
  M.scMagnet = new THREE.MeshStandardMaterial({ color: 0x9fb4c6, roughness: 0.3, metalness: 0.8 });
  M.tire = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 });
  M.head = new THREE.MeshBasicMaterial({ color: 0xffffff });
  M.tail = new THREE.MeshBasicMaterial({ color: 0xff2a2a });
  M.gapGlow = new THREE.MeshBasicMaterial({ color: 0x33e0ff, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false });
  M.bodyMats = [M.paint, M.paintGrey, M.livery, M.windows];
  return M;
}

// ---------------- EMS 定子行波磁场 ----------------
export function statorFieldMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: {
      uRel: { value: 0 }, uTau: { value: 0.258 }, uHalf: { value: 40 }, uSecA: { value: -1e9 }, uSecB: { value: 1e9 },
      uAmp: { value: 0 }, uDelta: { value: 0 }, uOn: { value: 1 },
    },
    vertexShader: /* glsl */`
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute float aS; varying float vS;
      void main(){ vS = aS; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */`
      #include <logdepthbuf_pars_fragment>
      uniform float uRel,uTau,uHalf,uSecA,uSecB,uAmp,uDelta,uOn; varying float vS;
      void main(){
        #include <logdepthbuf_fragment>
        float sr = vS + uRel;
        float ph = 3.14159265 * sr / uTau - uDelta;
        float B = cos(ph);
        float w = fwidth(ph);
        float aa = clamp(1.6 - w, 0.0, 1.0);
        float energ = step(uSecA, sr) * step(sr, uSecB);
        float near = smoothstep(uHalf + 10.0, uHalf, abs(sr));
        vec3 cN = vec3(1.0, 0.32, 0.22), cS = vec3(0.2, 0.55, 1.0);
        vec3 col = mix(cS, cN, 0.5 + 0.5 * B);
        float inten = energ * (0.18 + 0.82 * uAmp) * (0.25 + 0.75 * near);
        float a = inten * mix(0.55, pow(abs(B), 1.5), aa);
        gl_FragColor = vec4(col * a * 1.8, a) * uOn;
      }`,
  });
}

// ---------------- EDS 侧壁线圈（8 字零磁通线圈 + 推进线圈） ----------------
export const MAX_MAG = 16;
export function coilWallMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: {
      uRel: { value: 0 }, uS0Mod: { value: 0 }, uPitch: { value: 0.9 }, uNullY: { value: 0.55 }, uTau: { value: 1.35 },
      uDelta: { value: 0 }, uAmp: { value: 0 }, uSecA: { value: -1e9 }, uSecB: { value: 1e9 },
      uMagS: { value: new Float32Array(MAX_MAG) }, uMagI: { value: new Float32Array(MAX_MAG) }, uNMag: { value: 0 },
      uMagLen: { value: 4.8 }, uWake: { value: 1.0 }, uDir: { value: 1 }, uOn: { value: 1 },
    },
    vertexShader: /* glsl */`
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute float aS; attribute float aV; varying float vS; varying float vV;
      void main(){ vS = aS; vV = aV; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */`
      #define MAXM ${MAX_MAG}
      uniform float uRel,uS0Mod,uPitch,uNullY,uTau,uDelta,uAmp,uSecA,uSecB,uNMag,uMagLen,uWake,uDir,uOn;
      uniform float uMagS[MAXM]; uniform float uMagI[MAXM];
      varying float vS; varying float vV;
      #include <logdepthbuf_pars_fragment>
      float box(vec2 p, vec2 a, vec2 b, float lw){
        vec2 d = min(p - a, b - p);
        float inside = step(0.0, d.x) * step(0.0, d.y);
        float edge = inside * (1.0 - smoothstep(0.0, lw, min(d.x, d.y)));
        return edge;
      }
      void main(){
        #include <logdepthbuf_fragment>
        float sr = vS + uRel;
        float u = fract((vS + uS0Mod) / uPitch) * uPitch;
        vec2 p = vec2(u, vV);
        float lw = max(0.018, fwidth(u) * 1.2);
        float up = box(p, vec2(0.06, uNullY + 0.02), vec2(uPitch - 0.06, uNullY + 0.34), lw);
        float lo = box(p, vec2(0.06, uNullY - 0.34), vec2(uPitch - 0.06, uNullY - 0.02), lw);
        float inUp = step(0.06,u)*step(u,uPitch-0.06)*step(uNullY+0.02,vV)*step(vV,uNullY+0.34);
        float inLo = step(0.06,u)*step(u,uPitch-0.06)*step(uNullY-0.34,vV)*step(vV,uNullY-0.02);
        // 感应电流：磁体下方 + 尾流（L/R 时间常数）
        float I = 0.0;
        for (int k = 0; k < MAXM; k++) {
          if (float(k) >= uNMag) break;
          float d = (sr - uMagS[k]) * uDir;          // >0 在磁体前方
          float h = uMagLen * 0.5;
          float f = d > h ? exp(-(d - h) * 6.0) : (d < -h ? exp((d + h) / max(uWake, 0.05)) : 1.0);
          I += uMagI[k] * f;
        }
        I = clamp(I, 0.0, 1.5);
        vec3 copper = vec3(0.85, 0.55, 0.3);
        vec3 col = copper * (up + lo) * 0.55;
        float a = (up + lo) * 0.55;
        col += vec3(1.0, 0.3, 0.2) * inUp * I * 0.9 + vec3(0.2, 0.5, 1.0) * inLo * I * 0.9;
        a += (inUp + inLo) * I * 0.6;
        // 推进线圈行波（仅通电分段）
        float energ = step(uSecA, sr) * step(sr, uSecB);
        float ph = 3.14159265 * sr / uTau - uDelta;
        float B = cos(ph);
        float band = step(0.12, vV) * step(vV, uNullY - 0.40);
        vec3 wc = mix(vec3(0.2, 0.55, 1.0), vec3(1.0, 0.35, 0.25), 0.5 + 0.5 * B);
        col += wc * band * energ * (0.15 + 0.6 * uAmp) * abs(B);
        a += band * energ * (0.15 + 0.6 * uAmp) * abs(B) * 0.7;
        gl_FragColor = vec4(col, clamp(a, 0.0, 1.0) * uOn);
      }`,
  });
}

// ---------------- 环境光照贴图用的天空球（无深度技巧） ----------------
export function envSkyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { uTop: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uGnd: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color() } },
    vertexShader: /* glsl */`varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */`
      uniform vec3 uTop,uHor,uGnd,uSun,uSunCol; varying vec3 vD;
      void main(){
        float h = vD.y;
        vec3 c = h > 0.0 ? mix(uHor, uTop, pow(h, 0.5)) : mix(uHor, uGnd, clamp(-h * 4.0, 0.0, 1.0));
        float sd = max(dot(normalize(vD), normalize(uSun)), 0.0);
        c += uSunCol * pow(sd, 64.0) * 2.0;
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
}

// ---------------- 天空 ----------------
export function skyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uTop: { value: new THREE.Color(0x3d7bd0) }, uHor: { value: new THREE.Color(0xcfe3f2) }, uSun: { value: new THREE.Vector3(0.4, 0.6, 0.3) }, uSunCol: { value: new THREE.Color(0xfff2d8) } },
    vertexShader: /* glsl */`varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w; }`,
    fragmentShader: /* glsl */`
      uniform vec3 uTop,uHor,uSun,uSunCol; varying vec3 vD;
      void main(){
        float h = clamp(vD.y, -0.2, 1.0);
        vec3 c = mix(uHor, uTop, pow(max(h, 0.0), 0.55));
        float sd = max(dot(normalize(vD), normalize(uSun)), 0.0);
        c += uSunCol * (pow(sd, 900.0) * 3.0 + pow(sd, 12.0) * 0.18);
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
}

// =============================================================
//  Canvas 绘图工具：高分屏适配、坐标轴、折线
// =============================================================
export const COL = {
  grid: 'rgba(140,190,220,0.12)', axis: 'rgba(160,200,230,0.45)', text: '#8aa2b4', white: '#e8f2fa',
  cyan: '#35d0ff', amber: '#ffb547', green: '#4ade80', red: '#ff5a5a', violet: '#b18cff', pink: '#ff7ab8', grey: '#6f8494', blue: '#4d8dff',
};
export const FONT = '11px "Segoe UI","Microsoft YaHei",sans-serif';
export const MONO = '11px "Cascadia Mono",Consolas,monospace';

/** 返回按 CSS 像素绘制的 2D 上下文；尺寸变化时自动重设 */
export function ctx2d(cv) {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const w = cv.clientWidth, h = cv.clientHeight;
  if (w === 0 || h === 0) return null;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  g.W = w; g.H = h;
  return g;
}

export function niceStep(range, n = 5) {
  const raw = range / n;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / p;
  return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p;
}

/**
 * 坐标系
 * box: {x,y,w,h}; xr:[a,b]; yr:[a,b]
 */
export class Axes {
  constructor(g, box, xr, yr) {
    this.g = g; this.b = box; this.xr = xr; this.yr = yr;
  }
  X(x) { const { b, xr } = this; return b.x + ((x - xr[0]) / (xr[1] - xr[0])) * b.w; }
  Y(y) { const { b, yr } = this; return b.y + b.h - ((y - yr[0]) / (yr[1] - yr[0])) * b.h; }
  grid({ xStep, yStep, xFmt = (v) => v, yFmt = (v) => v, xLabel = '', yLabel = '', yRight = null } = {}) {
    const { g, b, xr, yr } = this;
    g.save();
    g.font = FONT; g.lineWidth = 1;
    const xs = xStep || niceStep(xr[1] - xr[0], 6), ys = yStep || niceStep(yr[1] - yr[0], 4);
    g.strokeStyle = COL.grid; g.fillStyle = COL.text;
    g.textAlign = 'center'; g.textBaseline = 'top';
    for (let x = Math.ceil(xr[0] / xs) * xs; x <= xr[1] + 1e-9; x += xs) {
      const px = Math.round(this.X(x)) + 0.5;
      g.beginPath(); g.moveTo(px, b.y); g.lineTo(px, b.y + b.h); g.stroke();
      g.fillText(xFmt(+x.toFixed(6)), px, b.y + b.h + 3);
    }
    g.textAlign = 'right'; g.textBaseline = 'middle';
    for (let y = Math.ceil(yr[0] / ys) * ys; y <= yr[1] + 1e-9; y += ys) {
      const py = Math.round(this.Y(y)) + 0.5;
      g.beginPath(); g.moveTo(b.x, py); g.lineTo(b.x + b.w, py); g.stroke();
      g.fillText(yFmt(+y.toFixed(6)), b.x - 4, py);
    }
    if (yRight) {
      g.textAlign = 'left';
      const [a, c, fmt] = yRight;
      const s2 = niceStep(c - a, 4);
      for (let y = Math.ceil(a / s2) * s2; y <= c + 1e-9; y += s2) {
        const py = b.y + b.h - ((y - a) / (c - a)) * b.h;
        g.fillText(fmt(+y.toFixed(6)), b.x + b.w + 4, py);
      }
    }
    g.strokeStyle = COL.axis;
    g.strokeRect(b.x + 0.5, b.y + 0.5, b.w, b.h);
    g.textAlign = 'right'; g.textBaseline = 'bottom';
    if (xLabel) { g.fillStyle = 'rgba(138,162,180,0.8)'; g.fillText(xLabel, b.x + b.w - 3, b.y + b.h - 2); g.fillStyle = COL.text; }
    g.textAlign = 'left';
    if (yLabel) g.fillText(yLabel, b.x, b.y - 2);
    g.restore();
  }
  /** fx(i), fy(i) 为数据访问函数 */
  line(n, fx, fy, color, { width = 1.5, dash = null, step = 1, clip = true } = {}) {
    const { g, b } = this;
    g.save();
    if (clip) { g.beginPath(); g.rect(b.x, b.y, b.w, b.h); g.clip(); }
    g.strokeStyle = color; g.lineWidth = width;
    if (dash) g.setLineDash(dash);
    g.beginPath();
    let pen = false;
    for (let i = 0; i < n; i += step) {
      const x = fx(i), y = fy(i);
      if (!isFinite(x) || !isFinite(y)) { pen = false; continue; }
      const px = this.X(x), py = this.Y(y);
      if (!pen) { g.moveTo(px, py); pen = true; } else g.lineTo(px, py);
    }
    g.stroke();
    g.restore();
  }
}

export function legend(g, x, y, items) {
  g.save();
  g.font = FONT; g.textBaseline = 'middle';
  for (const [name, color, dash] of items) {
    g.strokeStyle = color; g.lineWidth = 2;
    if (dash) g.setLineDash(dash); else g.setLineDash([]);
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + 14, y); g.stroke();
    g.fillStyle = COL.text; g.fillText(name, x + 18, y);
    x += 24 + g.measureText(name).width + 8;
  }
  g.restore();
}

export function arrow(g, x0, y0, x1, y1, color, w = 2, head = 7) {
  const a = Math.atan2(y1 - y0, x1 - x0);
  g.save();
  g.strokeStyle = color; g.fillStyle = color; g.lineWidth = w;
  g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
  if (Math.hypot(x1 - x0, y1 - y0) > 2) {
    g.beginPath();
    g.moveTo(x1, y1);
    g.lineTo(x1 - head * Math.cos(a - 0.4), y1 - head * Math.sin(a - 0.4));
    g.lineTo(x1 - head * Math.cos(a + 0.4), y1 - head * Math.sin(a + 0.4));
    g.closePath(); g.fill();
  }
  g.restore();
}

export function text(g, s, x, y, color = COL.text, align = 'left', font = FONT, base = 'alphabetic') {
  g.save(); g.fillStyle = color; g.font = font; g.textAlign = align; g.textBaseline = base; g.fillText(s, x, y); g.restore();
}

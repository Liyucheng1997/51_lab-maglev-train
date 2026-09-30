// =============================================================
//  磁悬浮列车系统级仿真 · 入口
// =============================================================
import { Simulator } from './sim.js';
import { View3D } from './render/world3d.js';
import { Hud } from './ui/hud.js';

const app = {
  ui: { fieldOn: true, cutaway: false, gapMag: 1 },
  sim: null, view: null, hud: null,

  loadSystem(id) {
    const keep = this.sim ? { timeScale: this.sim.timeScale, paused: this.sim.paused } : null;
    this.sim = new Simulator(id);
    if (keep) Object.assign(this.sim, keep);
    this.view.setSim(this.sim);
    this.view.trainView.setCutaway(this.ui.cutaway);
    this.hud.setSim(this.sim);
    document.getElementById('car').max = this.sim.P.vehicle.nCars;
  },

  setCamera(mode) {
    // 悬浮特写需要看到被车裙遮挡的电磁铁：自动剖视
    const autoCut = mode === 'magnet';
    this.view.trainView.setCutaway(autoCut || this.ui.cutaway);
    this.view.setCamera(mode);
  },
};

function boot() {
  app.view = new View3D(document.getElementById('scene'));
  app.hud = new Hud(app);
  app.loadSystem('EMS');
  app.setCamera('chase');
  document.getElementById('loading').classList.add('hide');
  let last = performance.now();
  const loop = (now) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    app.sim.update(dt);
    app.view.update(app.sim, dt, app.ui);
    app.view.render();
    app.hud.update(dt);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  window.__app = app;   // 调试用
  // 调试：在控制台以固定帧推进仿真（页面不可见、rAF 被节流时仍可验证）
  window.__step = (sec, fps = 30) => {
    for (let i = 0, n = Math.round(sec * fps); i < n; i++) { app.sim.update(1 / fps, 5000); app.view.update(app.sim, 1 / fps, app.ui); app.hud.update(1 / fps); }
    app.view.render();
    return { t: +app.sim.t.toFixed(1), phase: app.sim.phase, kmh: +(app.sim.train.v * 3.6).toFixed(1), s: +app.sim.train.s.toFixed(1) };
  };
  window.__cam = (m, hideHud = true) => {
    app.setCamera(m);
    document.getElementById('hud').style.display = hideHud ? 'none' : '';
    for (let i = 0; i < 40; i++) app.view.update(app.sim, 1 / 30, app.ui);
    app.view.render();
    return m;
  };
}

boot();

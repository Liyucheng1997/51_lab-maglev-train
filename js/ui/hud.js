// =============================================================
//  HUD：面板数值、交互控件
// =============================================================
import { fmtTime } from '../sim.js';
import { drawVS, drawGap, drawForce, drawSpeedo, drawLineMap } from './charts.js';
import { drawLev, drawLevCurve, drawLsmStrip, drawPhasor, drawTraction, drawForceBars } from './schematics.js';
import { theoryHTML } from './theory.js';
import { CAMERAS } from '../render/world3d.js';

const $ = (id) => document.getElementById(id);
const kmh = (v) => `${(v * 3.6).toFixed(0)} km/h`;
const IRR = ['理想(0)', '正常', '较差', '差', '很差'];
const IRR_K = [0, 1, 2, 3.5, 5];

export class Hud {
  constructor(app) {
    this.app = app;
    this.tab = 'ops';
    this.t = 0;
    this._slow = 0; this._chart = 0;
    this._bind();
  }

  // ---------- 控件绑定 ----------
  _bind() {
    const app = this.app;
    const seg = (id, fn) => {
      const el = $(id);
      el.addEventListener('click', (e) => {
        const b = e.target.closest('button'); if (!b) return;
        el.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
        fn(b.dataset.v);
      });
    };
    seg('sysSel', (v) => app.loadSystem(v));
    seg('speedSel', (v) => { const k = +v; app.sim.paused = k === 0; if (k > 0) app.sim.timeScale = k; });
    seg('modeSel', (v) => { app.sim.setMode(v); this._syncControls(); });
    $('tabs').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      this.tab = b.dataset.tab;
      document.querySelectorAll('#tabs button').forEach((x) => x.classList.toggle('on', x === b));
      document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('on', x.id === 'tab-' + this.tab));
      if (this.tab === 'theory') $('theory').innerHTML = theoryHTML(app.sim);
    });
    const lever = $('lever');
    lever.addEventListener('input', () => { app.sim.lever = lever.value / 100; $('leverVal').textContent = lever.value + '%'; });
    $('btnLev').onclick = () => { const s = app.sim; s.requestLev(!(s.levState === 'UP' || s.levState === 'LIFTING')); };
    $('btnRev').onclick = () => { if (!app.sim.reverse()) this.toast('请先停车再换向'); };
    const camSel = $('camSel');
    camSel.innerHTML = CAMERAS.map((c) => `<option value="${c.id}">视角：${c.name}</option>`).join('');
    camSel.onchange = () => app.setCamera(camSel.value);
    $('btnField').onclick = (e) => { app.ui.fieldOn = !app.ui.fieldOn; e.currentTarget.classList.toggle('on', app.ui.fieldOn); };
    $('btnCut').onclick = (e) => { app.ui.cutaway = !app.ui.cutaway; e.currentTarget.classList.toggle('on', app.ui.cutaway); app.view.trainView.setCutaway(app.ui.cutaway); };
    $('magSel').onchange = (e) => { app.ui.gapMag = +e.target.value; };
    $('todSel').onchange = (e) => app.view.setTimeOfDay(e.target.value);
    const drop = (btn, menu) => {
      $(btn).onclick = (e) => { e.stopPropagation(); document.querySelectorAll('.menu').forEach((m) => m !== $(menu) && m.classList.remove('open')); $(menu).classList.toggle('open'); };
      $(menu).addEventListener('click', (e) => e.stopPropagation());
    };
    drop('btnFault', 'faultMenu'); drop('btnSet', 'setMenu');
    document.addEventListener('click', () => document.querySelectorAll('.menu').forEach((m) => m.classList.remove('open')));
    // 参数
    $('vCap').oninput = (e) => { app.sim.setVCap(e.target.value / 3.6); $('vCapVal').textContent = e.target.value + ' km/h'; };
    $('load').oninput = (e) => { app.sim.setLoad(e.target.value / 100); $('loadVal').textContent = e.target.value + '%'; };
    $('wind').oninput = (e) => { app.sim.wind = +e.target.value; $('windVal').textContent = e.target.value + ' m/s'; };
    $('irr').oninput = (e) => { app.sim.setIrregularity(IRR_K[+e.target.value]); $('irrVal').textContent = IRR[+e.target.value]; };
    $('dwell').oninput = (e) => { app.sim.dwellTime = +e.target.value; $('dwellVal').textContent = e.target.value + ' s'; };
    $('car').oninput = (e) => { app.sim.selCar = +e.target.value - 1; $('carVal').textContent = e.target.value; this._gapBars(); };
    $('toggleLeft').onclick = (e) => { $('left').classList.toggle('hide'); e.currentTarget.classList.toggle('hide'); e.currentTarget.textContent = $('left').classList.contains('hide') ? '▶' : '◀'; };
    $('toggleDock').onclick = (e) => { $('dock').classList.toggle('hide'); e.currentTarget.classList.toggle('hide'); e.currentTarget.textContent = $('dock').classList.contains('hide') ? '▲' : '▼'; };
    // 键盘
    addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
      const s = app.sim;
      if (e.code === 'KeyC') { const i = (CAMERAS.findIndex((c) => c.id === app.view.camMode) + 1) % CAMERAS.length; camSel.value = CAMERAS[i].id; app.setCamera(CAMERAS[i].id); }
      if (e.code === 'Space') { e.preventDefault(); s.paused = !s.paused; }
      if (s.mode === 'MAN' && (e.code === 'KeyW' || e.code === 'ArrowUp')) { lever.value = Math.min(100, +lever.value + 10); lever.dispatchEvent(new Event('input')); }
      if (s.mode === 'MAN' && (e.code === 'KeyS' || e.code === 'ArrowDown')) { lever.value = Math.max(-100, +lever.value - 10); lever.dispatchEvent(new Event('input')); }
      if (s.mode === 'MAN' && e.code === 'KeyX') { lever.value = 0; lever.dispatchEvent(new Event('input')); }
    });
  }

  /** 切换制式后重建与制式相关的控件 */
  setSim(sim) {
    const P = sim.P;
    $('lineName').textContent = sim.line.name + ` · ${(sim.line.length / 1000).toFixed(1)} km`;
    const vc = $('vCap');
    vc.max = Math.round(P.ops.vDesign * 3.6); vc.value = Math.round(sim.vCap * 3.6);
    $('vCapVal').textContent = vc.value + ' km/h';
    $('car').max = P.vehicle.nCars; $('car').value = 1; $('carVal').textContent = '1';
    $('load').value = 60; $('loadVal').textContent = '60%';
    $('wind').value = 0; $('windVal').textContent = '0 m/s';
    $('irr').value = 1; $('irrVal').textContent = IRR[1];
    $('dwell').value = sim.dwellTime; $('dwellVal').textContent = sim.dwellTime + ' s';
    document.querySelectorAll('#modeSel button').forEach((b) => b.classList.toggle('on', b.dataset.v === sim.mode));
    const faults = sim.type === 'EMS'
      ? [['power', '牵引供电中断', 'LSM 失电 → 涡流制动 → 低速落车滑橇停车'], ['magHalf', '悬浮回路单路失效', '冗余回路接管，间隙短暂波动后恢复'], ['magFull', '悬浮模块完全失效', '该处落至滑橇，紧急制动']]
      : [['power', '牵引供电中断', '气动制动板展开 → 降速放轮 → 盘形制动'], ['quench', '超导磁体失超', '该转向架悬浮力衰减 → 紧急放轮、制动']];
    $('faultMenu').innerHTML = faults.map(([k, n, d]) => `<button data-f="${k}">${n}<small>${d}</small></button>`).join('') +
      '<button data-f="reset">✔ 复位全部故障<small>停车后恢复运行</small></button>';
    $('faultMenu').onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.f === 'reset') this.app.sim.resetFaults(); else this.app.sim.injectFault(b.dataset.f);
      $('faultMenu').classList.remove('open');
    };
    $('kGapL').textContent = sim.type === 'EMS' ? '悬浮间隙（min）' : '离地高度（min）';
    $('gapBarsTitle').textContent = sim.type === 'EMS' ? '各悬浮模块磁隙（左→右：车尾→车头方向）' : '各转向架离地高度';
    this._gapBars();
    if (this.tab === 'theory') $('theory').innerHTML = theoryHTML(sim);
    this._syncControls();
  }

  _gapBars() {
    const sim = this.app.sim;
    const el = $('gapBars');
    el.innerHTML = sim.train.cars.map((c) =>
      `<div class="gaprow"><span>${c.i === sim.selCar ? '▶' : ''}第${c.i + 1}车</span><div class="gapcells" style="grid-template-columns:repeat(${c.mods.length},1fr)">${c.mods.map(() => '<div class="gapcell"><i></i><em></em></div>').join('')}</div></div>`).join('');
    this.gapCells = [...el.querySelectorAll('.gapcell')];
  }

  _syncControls() {
    const s = this.app.sim;
    $('leverBox').classList.toggle('disabled', s.mode !== 'MAN');
    $('btnLev').disabled = !(s.type === 'EMS' && s.mode === 'MAN');
    $('btnRev').disabled = s.mode !== 'MAN';
    if (s.mode !== 'MAN') { $('lever').value = 0; $('leverVal').textContent = '0%'; }
  }

  toast(msg) {
    const t = $('toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(this._tt); this._tt = setTimeout(() => t.classList.remove('show'), 2600);
  }

  // ---------- 每帧 ----------
  update(dt) {
    const sim = this.app.sim;
    this.t += dt;
    this._slow += dt; this._chart += dt;
    drawSpeedo($('speedo'), sim);
    if (this.tab === 'lev') drawLev($('levCanvas'), sim, this.t);
    if (this.tab === 'lsm') drawLsmStrip($('lsmStrip'), sim, dt);
    if (this._chart > 0.12) {
      this._chart = 0;
      if (!$('dock').classList.contains('hide')) { drawVS($('chartVS'), sim); drawGap($('chartGap'), sim); drawForce($('chartF'), sim); }
      drawLineMap($('lineMap'), sim);
      if (this.tab === 'lev') drawLevCurve($('levCurve'), sim);
      if (this.tab === 'lsm') { drawPhasor($('phasor'), sim); drawTraction($('traction'), sim); }
      if (this.tab === 'dyn') drawForceBars($('forceBars'), sim);
    }
    if (this._slow > 0.2) { this._slow = 0; this._numbers(sim); }
  }

  _numbers(sim) {
    const T = sim.train, L = sim.lsm.out, P = sim.P, ems = sim.type === 'EMS';
    const agg = T.agg || {};
    $('simClock').textContent = fmtTime(sim.t) + (sim.paused ? ' ❚❚' : '');
    const phaseName = sim.emergency ? '紧急制动' : sim.ato.phase;
    $('phaseTag').textContent = phaseName;
    $('phaseTag').style.color = sim.emergency ? '#ff5a5a' : '';
    $('kA').textContent = `${(sim.dir * T.a).toFixed(2)} m/s²`;
    $('kF').textContent = `${(L.F * sim.dir / 1e3).toFixed(0)} kN`;
    $('kP').textContent = `${(L.Pgrid / 1e6).toFixed(2)} MW`;
    $('kGap').textContent = `${(agg.gapMin * 1000).toFixed(1)} mm`;
    $('kFreq').textContent = `${L.f.toFixed(1)} Hz`;
    $('kAz').textContent = `${sim.azWin.value.toFixed(3)} m/s²`;
    if (this.tab === 'ops') this._ops(sim);
    if (this.tab === 'lev') this._lev(sim);
    if (this.tab === 'lsm') this._lsm(sim);
    if (this.tab === 'dyn') this._dyn(sim);
    this._events(sim);
    // 模块间隙条
    if (this.gapCells) {
      let k = 0;
      for (const c of T.cars) for (const m of c.mods) {
        const cell = this.gapCells[k++]; if (!cell) continue;
        let frac, label, bad = false, warn = false;
        if (ems) {
          frac = Math.min(1, m.gap / (P.lev.gRest * 1.1));
          label = (m.gap * 1000).toFixed(1);
          bad = m.mag.nAct === 0 || m.Fc > 0 && sim.levState === 'UP';
          warn = m.mag.nAct < m.mag.nCirc || Math.abs(m.gap - P.lev.g0) > 0.0025;
        } else {
          frac = Math.min(1, m.gap / 0.12);
          label = (m.gap * 1000).toFixed(0);
          bad = m.health < 0.5; warn = m.Fw > 0 || m.health < 0.99;
        }
        cell.firstChild.style.width = (frac * 100).toFixed(1) + '%';
        cell.lastChild.textContent = label;
        cell.classList.toggle('bad', bad); cell.classList.toggle('warn', !bad && warn);
      }
    }
    this._syncControls();
    const lv = $('btnLev');
    lv.textContent = sim.levState === 'UP' || sim.levState === 'LIFTING' ? '⇅ 落车' : '⇅ 起浮';
  }

  _set(id, v) { const e = $(id); if (e && e.textContent !== v) e.textContent = v; }

  _ops(sim) {
    const T = sim.train, pr = sim.profile, line = sim.line;
    this._set('opsPhase', sim.emergency ? `紧急制动：${sim.emergency}` : `${sim.ato.phase}${sim.phase === 'DWELL' ? `（${Math.max(0, sim.dwellLeft).toFixed(0)} s）` : ''}`);
    this._set('opsMode', sim.mode === 'ATO' ? 'ATO 自动驾驶' : '手动（ATP 防护）');
    const tgt = sim.targetStation();
    this._set('opsDir', sim.dir > 0 ? `→ ${tgt.name}` : `← ${tgt.name}`);
    this._set('opsNext', tgt.name);
    const d = sim.dir * (pr.stops[sim.dir] - T.s);
    this._set('opsDist', d > 1000 ? `${(d / 1000).toFixed(2)} km` : `${d.toFixed(1)} m`);
    this._set('opsVref', sim.mode === 'ATO' && sim.phase === 'RUN' ? kmh(sim.ato.vRef || 0) : '—');
    this._set('opsSsp', kmh(pr.sspAt(T.s)));
    this._set('opsAtp', kmh(sim.vAtp || 0));
    const run = sim.phase === 'RUN' || sim.phase === 'EMERG' ? fmtTime(sim.t - (sim.tripT0 || 0)) : '—';
    this._set('opsTime', `${fmtTime(pr.planTime[sim.dir])} / ${run}`);
    const sg = line.segmentAt(T.s);
    this._set('opsGeom', sg.kind === '直线' ? '直线' : `${sg.kind} R=${sg.R} m`);
    this._set('opsGrade', `${(line.gradeAt(T.s) * 1000 * sim.dir).toFixed(1)}‰ / ${((line.cantAt(T.s) * 180) / Math.PI).toFixed(1)}°`);
    const car = T.cars[sim.selCar] || T.cars[0];
    this._set('opsAq', `${(-car.aL).toFixed(2)} m/s²`);
    this._set('opsVmax', `${sim.vMax.toFixed(1)} km/h`);
  }

  _kv(id, rows) {
    const el = $(id);
    if (el.children.length !== rows.length) el.innerHTML = rows.map(() => '<div class="kv"><span></span><b></b></div>').join('');
    rows.forEach(([k, v], i) => {
      const c = el.children[i];
      if (c.firstChild.textContent !== k) c.firstChild.textContent = k;
      if (c.lastChild.textContent !== v) c.lastChild.textContent = v;
    });
  }

  _lev(sim) {
    const T = sim.train, P = sim.P, car = T.cars[sim.selCar] || T.cars[0];
    const agg = T.agg;
    if (sim.type === 'EMS') {
      const gaps = car.mods.map((m) => m.gap * 1000);
      const I = car.mods.reduce((a, m) => a + m.mag.I, 0) / car.mods.length;
      this._kv('levKV', [
        ['悬浮状态', { DOWN: '落车（滑橇支承）', LIFTING: '起浮中', UP: '稳定悬浮', LANDING: '落车中' }[sim.levState]],
        ['全列磁隙范围', `${(agg.gapMin * 1000).toFixed(2)} ~ ${(agg.gapMax * 1000).toFixed(2)} mm`],
        [`第${car.i + 1}车平均磁隙`, `${(gaps.reduce((a, b) => a + b, 0) / gaps.length).toFixed(2)} mm`],
        ['平均励磁电流', `${I.toFixed(1)} A`],
        ['悬浮+导向功率', `${((agg.Plev * (1 + P.lev.guidPowerFactor)) / 1e3).toFixed(0)} kW（${((agg.Plev * (1 + P.lev.guidPowerFactor)) / (T.M / 1000) / 1e3).toFixed(2)} kW/t）`],
        ['导向间隙 左/右', `${(car.lat.gapL * 1000).toFixed(1)} / ${(car.lat.gapR * 1000).toFixed(1)} mm`],
        ['导向力', `${(car.lat.F / 1e3).toFixed(1)} kN`],
        ['横风侧力', `${((car.lat.Fwind || 0) / 1e3).toFixed(1)} kN`],
        ['有效竖向重力 g_n', `${car.gN.toFixed(3)} m/s²`],
        ['车体振动 RMS', `${sim.azWin.value.toFixed(3)} m/s²`],
      ]);
    } else {
      const m = car.mods[0];
      const LD = m.Fd > 1 ? (m.Fz / m.Fd).toFixed(0) : '∞';
      this._kv('levKV', [
        ['支承方式', T.gear > 0.99 ? (agg.airborne === T.cars.length * 2 ? '磁悬浮（车轮放下未着地）' : '车轮支承') : T.gear < 0.01 ? '纯磁悬浮（车轮收起）' : '起落架动作中'],
        ['起浮速度（计算）', `${(sim.liftoffSpeed() * 3.6).toFixed(0)} km/h`],
        ['离地高度范围', `${(agg.gapMin * 1000).toFixed(1)} ~ ${(agg.gapMax * 1000).toFixed(1)} mm`],
        ['Δz（1号转向架）', `${(m.dz * 1000).toFixed(1)} mm`],
        ['悬浮刚度 K(v)', `${(m.K / 1e6).toFixed(2)} MN/m`],
        ['升阻比 L/D', LD],
        ['全列磁阻力', `${(agg.Fdmag / 1e3).toFixed(1)} kN`],
        ['起落架', `${(T.gear * 100).toFixed(0)}% 放下`],
        ['横向偏移', `${(car.lat.y * 1000).toFixed(1)} mm`],
        ['车体振动 RMS', `${sim.azWin.value.toFixed(3)} m/s²`],
      ]);
    }
  }

  _lsm(sim) {
    const L = sim.lsm.out, P = sim.P.lsm, secs = sim.activeSections();
    this._kv('lsmKV', [
      ['工况', `${L.mode}${L.limit ? '（' + L.limit + '）' : ''}`],
      ['定子频率 f = v/2τ', `${L.f.toFixed(1)} Hz`],
      ['同步速度', `${(2 * P.polePitch * L.f * 3.6).toFixed(1)} km/h`],
      ['相电流 I_q', `${L.I.toFixed(0)} A`],
      ['反电势 E', `${(L.E / 1e3).toFixed(2)} kV`],
      ['端电压 U', `${(L.U / 1e3).toFixed(2)} kV（${((L.U / P.Umax) * 100).toFixed(0)}%）`],
      ['负载角 δ / cosφ', `${((L.delta * 180) / Math.PI).toFixed(1)}° / ${L.pf.toFixed(3)}`],
      ['机械功率', `${(L.Pmech / 1e6).toFixed(2)} MW`],
      ['定子铜耗', `${(L.Pcu / 1e6).toFixed(2)} MW`],
      ['电网功率 / 效率', `${(L.Pgrid / 1e6).toFixed(2)} MW / ${(L.eta * 100).toFixed(1)}%`],
      ['通电定子分段', secs.map((k) => `#${k}${k % 2 ? 'B' : 'A'}`).join(' ')],
      ['可用推力 / 再生', `${(L.FmaxMot / 1e3).toFixed(0)} / ${(L.FmaxGen / 1e3).toFixed(0)} kN`],
    ]);
  }

  _dyn(sim) {
    const T = sim.train, l = sim.last, E = sim.energy, P = sim.P;
    const car = T.cars[sim.selCar] || T.cars[0];
    this._kv('dynKV', [
      ['列车质量', `${(T.M / 1000).toFixed(1)} t`],
      ['隧道内比例', `${((sim.tunnelFrac || 0) * 100).toFixed(0)}%`],
      ['气动阻力', `${(l.Faero / 1e3).toFixed(1)} kN`],
      ['坡道阻力', `${(-(l.Fgrade || 0) * sim.dir / 1e3).toFixed(1)} kN`],
      ['车体振动 RMS（竖向）', `${sim.azWin.value.toFixed(3)} m/s²`],
      ['乘客横向感受', `${(car.lat.ay - car.aL).toFixed(2)} m/s²`],
      ['舒适度评价', comfort(sim.azWin.value)],
      ['横风', `${sim.wind} m/s`],
    ]);
    const dist = Math.max(1, sim.odo);
    const seats = P.vehicle.seats.reduce((a, b) => a + b, 0);
    this._kv('energyKV', [
      ['牵引取电', `${(E.trac / 3.6e6).toFixed(1)} kWh`],
      ['再生回馈', `${(E.regen / 3.6e6).toFixed(1)} kWh`],
      ['净能耗', `${((E.trac - E.regen) / 3.6e6).toFixed(1)} kWh`],
      [sim.type === 'EMS' ? '悬浮导向耗能' : '车载辅助耗能', `${((sim.type === 'EMS' ? E.lev : E.aux) / 3.6e6).toFixed(1)} kWh`],
      ['车载蓄电池 SOC', `${((sim.bat.E / sim.bat.cap) * 100).toFixed(1)}%`],
      [sim.type === 'EMS' ? '直线发电机功率' : '感应集电功率', `${(((sim.type === 'EMS' ? l.Plg : l.Pdem) || 0) / 1e3).toFixed(0)} kW`],
      ['单位里程能耗', `${(((E.trac - E.regen) / 3.6e6) / (dist / 1000)).toFixed(1)} kWh/km`],
      ['座位能耗', `${((((E.trac - E.regen) / 3.6e3) / (dist / 1000)) / seats).toFixed(1)} Wh/座·km`],
    ]);
  }

  _events(sim) {
    const el = $('events');
    const top = sim.events[0];
    if (this._lastEv === top && this._evN === sim.events.length) return;
    this._lastEv = top; this._evN = sim.events.length;
    el.innerHTML = sim.events.slice(0, 40).map((e) => `<li class="${e.level}"><i>${fmtTime(e.t)}</i>${e.msg}</li>`).join('');
    if (top && top.level === 'err' && top !== this._lastToast) { this._lastToast = top; this.toast(top.msg); }
  }
}

function comfort(a) {
  if (a < 0.1) return '非常舒适';
  if (a < 0.315) return '舒适';
  if (a < 0.63) return '稍有不适';
  return '不舒适';
}

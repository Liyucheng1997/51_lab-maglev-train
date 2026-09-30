// =============================================================
//  原理说明与模型参数表
// =============================================================
export function theoryHTML(sim) {
  const P = sim.P, T = sim.train, ems = sim.type === 'EMS';
  const V = P.vehicle, Ls = P.lsm;
  const rows = [];
  const r = (k, v) => rows.push(`<tr><td>${k}</td><td>${v}</td></tr>`);
  r('编组 / 车长', `${V.nCars} 节 / ${T.length.toFixed(1)} m`);
  r('整车质量（当前载客率）', `${(T.M / 1000).toFixed(1)} t`);
  r('每节悬浮模块 / 转向架', `${V.nMod}`);
  r('二系悬挂频率 / 阻尼比', `${V.secFreq} Hz / ${V.secZeta}`);
  if (ems) {
    const L = P.lev;
    r('额定悬浮间隙 g₀', `${L.g0 * 1000} mm`);
    r('滑橇支承时磁隙', `${L.gRest * 1000} mm`);
    r('力常数 k_m（反推）', `${T.cars[0].mods[0].mag.km.toExponential(3)} N·m²/A²`);
    r('额定电流 / 最大电流', `${L.Inom} / ${L.Imax} A`);
    r('每模块回路数（冗余）', `${L.nCirc}`);
    r('回路电阻 / 漏感', `${L.R} Ω / ${L.Lsigma * 1000} mH`);
    r('斩波器电压', `±${L.Umax} V`);
    r('间隙控制 Kp / Kd / Ki', `${L.Kp.toExponential(1)} / ${L.Kd.toExponential(1)} / ${L.Ki.toExponential(1)}`);
    r('导向闭环带宽 / 阻尼', `${P.guid.freq} Hz / ${P.guid.zeta}`);
  } else {
    const E = P.eds;
    r('特征速度 v_c', `${E.vc} m/s（${(E.vc * 3.6).toFixed(0)} km/h）`);
    r('K∞（每转向架）', `${(T.Kinf / 1e6).toFixed(2)} MN/m`);
    r('无穷速度下沉 Δz∞', `${E.dzInf * 1000} mm`);
    r('着轮时 Δz_w', `${E.dzWheel * 1000} mm`);
    r('零磁通升阻等效长度 ℓ', `${E.ell} m`);
    r('计算起浮速度', `${(sim.liftoffSpeed() * 3.6).toFixed(0)} km/h`);
    r('收轮 / 放轮速度', `${(P.wheel.retractV * 3.6).toFixed(0)} / ${(P.wheel.deployV * 3.6).toFixed(0)} km/h`);
  }
  r('LSM 类型', Ls.type);
  r('极距 τ', `${Ls.polePitch} m`);
  r('定子分段长度', `${Ls.sectionLen} m`);
  r('变流器 I_max / U_max(相)', `${Ls.Imax} A / ${(Ls.Umax / 1000).toFixed(1)} kV`);
  r('推力常数 k_F', `${Ls.kF} N/A`);
  r('分段电阻 / 电感', `${sim.lsm.R.toFixed(3)} Ω / ${(sim.lsm.Ls * 1000).toFixed(2)} mH`);
  r('最大推力（额定励磁）', `${((Ls.kF * Ls.Imax) / 1000).toFixed(0)} kN`);
  r('气动阻力面积 C_d·A', `${P.resist.CdA} m²`);
  r('隧道阻力系数', `×${P.resist.tunnelFactor}`);
  r('允许未平衡横向加速度', `${P.ops.aqMax} m/s²`);
  r('常用 / 紧急减速度', `${P.ops.bService} / ${P.ops.bEmergency} m/s²`);
  r('线路长度', `${(sim.line.length / 1000).toFixed(2)} km`);

  const emsTxt = () => `
<h3>① EMS 常导电磁吸引悬浮</h3>
<p>车载电磁铁位于轨道梁“机翼”下方，向上吸引长定子铁芯。吸力随间隙平方反比变化：</p>
<div class="eq">F = n·k_h·(I/g)²        L(g) = L_σ + 2k_h/g
U = R·I + L(g)·dI/dt + I·(dL/dg)·ġ</div>
<p>其开环刚度 ∂F/∂g = −2F/g &lt; 0：间隙变小吸力反而增大，<b>本质不稳定</b>，必须以约 2 kHz 的闭环主动控制维持 ${P.lev.g0 * 1000} mm 间隙。本仿真采用“反馈线性化 + PID”：</p>
<div class="eq">F* = F_ff + Kp·e + Kd·ė + Ki∫e,   e = g − g_ref
I* = g·√(F*/(n·k_h))   →  电流环（斩波器电压 ±${P.lev.Umax} V 限幅）</div>
<p>斩波器电压限制了 dI/dt，从而限制了控制带宽，这正是 EMS 间隙只能做到毫米级跟随的物理原因。每个模块由 ${P.lev.nCirc} 路独立回路组成，任一路失效其余回路自动接管（电流 ↑√(n/(n−1))）。静止时车辆落在滑橇上（磁隙 ${P.lev.gRest * 1000} mm），起浮时控制器将参考间隙平滑降至 ${P.lev.g0 * 1000} mm。</p>
<p><b>导向</b>：两侧导向电磁铁吸引侧向导向轨，差动控制合力，抵消离心力未平衡分量与横风。</p>`;
  const edsTxt = () => `
<h3>① EDS 超导电动悬浮（零磁通）</h3>
<p>车载超导磁体掠过侧壁“8”字形线圈。上下两环反向串联，磁体位于两环中心线（零磁通线）时净磁通为零、无感应电流；磁体下沉 Δz 后才产生感应电流与恢复力：</p>
<div class="eq">x = v/v_c = ωL/R ,  ω = πv/τ
K(v) = K∞·x²/(1+x²)            F_z = K(v)·Δz
F_drag = K∞·x/(1+x²)·Δz²/ℓ      L/D = x·ℓ/Δz</div>
<p>低速时 K(v) 很小，无法托起车体，<b>必须以橡胶轮滑行</b>；约 ${(sim.liftoffSpeed() * 3.6).toFixed(0)} km/h 起浮，${(P.wheel.retractV * 3.6).toFixed(0)} km/h 以上收轮纯磁悬浮。磁阻力在低速出现峰值，高速时升阻比很大——这是 EDS 的典型特征。EDS 自稳定但阻尼很小，需要阻尼线圈与主动悬挂抑制振动。</p>
<p><b>导向</b>：左右两侧线圈交叉连接，车辆横向偏移时产生回复力 F_y = −K_y(v)·y。</p>`;

  return `
<h3>系统组成</h3>
<p>本仿真按真实尺寸与 SI 单位建模：线路几何（缓和曲线、超高、竖曲线）→ 多体动力学（车体浮沉/点头 + 悬浮模块 + 横向）→ ${ems ? '电磁铁电路与间隙闭环控制' : '零磁通电动悬浮与起落架'} → 长定子同步直线电机与分段供电 → ATO/ATP 运行控制 → 能耗与车载电源。积分步长 0.5 ms（2 kHz，与悬浮控制周期一致）。</p>
${ems ? emsTxt() : edsTxt()}
<h3>② 长定子直线同步电机（LSM）</h3>
<p>“转子”在车上（${ems ? '悬浮电磁铁兼作励磁' : '超导磁体兼作励磁'}），“定子”三相绕组沿轨道铺设，只在列车所在分段通电。行波磁场速度等于车速：</p>
<div class="eq">f = v / (2τ)                  （τ = ${Ls.polePitch} m）
E = k_e·v ,  F = k_F·I_q ,  P = 3·E·I_q = F·v
U = |E + (R + jωL_s)·I_q| ≤ U_max</div>
<p>低速为恒流（恒推力）区，高速反电势与电抗压降使电压达到上限 → 推力随速度下降。分段越长、电阻电抗越大，效率越低。制动时 I_q 反向，列车动能经定子再生回馈电网。推进/悬浮页的“车体坐标系”示意中，行波与磁极同步静止，二者错开的负载角 δ 决定推力大小。</p>
<h3>③ 运行阻力</h3>
<div class="eq">F_aero = ½ρ·C_dA·v²·k_tunnel
F_grade = Σ m_i·g·sin γ_i
${ems ? 'F_eddy ∝ √v（定子/导向轨涡流）  F_LG = P_车载/(v·η)（直线发电机）' : 'F_mag（零磁通磁阻力）  F_roll = μ_r·N（轮上）'}</div>
<h3>④ 线路、限速与运行控制</h3>
<div class="eq">曲线限速 v ≤ √( (g·tanφ + a_q) / κ )
竖曲线   v ≤ √( a_v / κ_v )
制动包络 v(s) = min( SSP, √(v(s+Δs)² + 2bΔs) )</div>
<p>静态限速(SSP) 取整列车长度窗口内的最小值并取整到 5 km/h；ATO 以包络为参考，前馈 + 速度反馈，限制冲击率 ${P.ops.jerk} m/s³；进站时采用 a = −u²/(2d) 精确停车。ATP 以紧急制动率计算防护曲线，超速即触发紧急制动。</p>
<h3>⑤ 竖向与横向动力学</h3>
<div class="eq">g_n = g·cosφ + v²κ·sinφ + v²κ_v      （轨道坐标系有效重力）
a_L = g·sinφ − v²κ·cosφ              （未平衡横向）</div>
<p>每节车：车体浮沉 + 点头 2 自由度，${V.nMod} 个${ems ? '悬浮模块' : '转向架'}各 1 个浮沉自由度，经二系空气弹簧连接；横向 1 自由度。轨道激励：随机不平顺谱 + 梁跨挠度 + 梁缝错台。</p>
<h3>模型参数</h3>
<table>${rows.join('')}</table>
<p class="note">${P.ref}。公开资料未给出的电磁细节（电感、控制增益、零磁通等效长度等）为量级合理的等效参数，已通过无头测试保证：稳定悬浮、精确停车、牵引/制动能力与公开性能指标同量级。</p>`;
}

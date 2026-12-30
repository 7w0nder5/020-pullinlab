const tradeRows=Array.from({length:16},(_,i)=>tripAudit(STUDY.rows,i+1))
function audit(hold){
  const nameA=tr('误报','False alarm'),nameB=tr('漏报','Miss')
  const rows=tradeRows, choice=rows[hold-1]
  const bars=el('bars')
  bars.setAttribute('aria-label',tr('连续越阈样本数','Trip persistence'))
  if(!bars.childElementCount) {
    for(const r of rows) {
      const btn=document.createElement('button')
      btn.type='button'
      const widthA=r.falseAlarms.length/r.clears*100
      const widthB=r.misses.length/r.hits*100
      btn.innerHTML=`<span><i style="height:${widthA}%"></i><i style="height:${widthB}%"></i></span>${r.hold}`
      btn.onclick=()=>update({...params,holdSamples:r.hold})
      bars.append(btn)
    }
  }
  rows.forEach((r,i)=>{
    const btn=bars.children[i]
    btn.setAttribute('aria-pressed',String(r.hold===hold))
    btn.title=`N = ${r.hold} · ${nameA} ${r.falseAlarms.length}/${r.clears} · ${nameB} ${r.misses.length}/${r.hits}`
    btn.setAttribute('aria-label',btn.title)
  })
  el('barKey').innerHTML=`<span>${nameA} %</span><span>${nameB} %</span>`
  text('hold',tr('连续越阈 ','Persistence ')+hold+tr(' 点',' samples'))
  el('rates').innerHTML=`<span>${nameA} <b>${choice.falseAlarms.length} / ${choice.clears}</b></span><span>${nameB} <b>${choice.misses.length} / ${choice.hits}</b></span>`
  const prev=rows[hold-2]
  if(prev){
    const a=prev.falseAlarms.length-choice.falseAlarms.length
    const b=choice.misses.length-prev.misses.length
    text('tradeDetail',tr(`相较 ${hold-1} 点，减少 ${a} 次误报，新增 ${b} 次漏报。`,
      `Compared with ${hold-1} samples, ${a} fewer false alarms and ${b} more misses.`))
  } else text('tradeDetail',tr('单个样本越阈即报警。','A single high sample triggers the alarm.'))
  const replay=el('replay')
  replay.replaceChildren()
  for(const [items,action] of [[choice.falseAlarms,tr('回放误报','Replay false alarm')],[choice.misses,tr('回放漏报','Replay miss')]]){
    if(!items.length) continue
    const row=items.find(item=>item.longest===hold-1)||items.find(item=>item.longest===hold)||items[0]
    const btn=document.createElement('button')
    btn.textContent=action+' ↗'
    btn.onclick=()=>{
      drive=row.drive
      view='sensor'
      detail=false
      update({...DEFAULTS,dampingMilli:row.dampingMilli,voltagePct:row.voltagePct,holdSamples:hold})
      const run=result[drive]
      if (run.alarmUs===null && run.hitUs===null) throw Error('Expected a trip or stop')
      range.value=Math.floor((run.alarmUs??run.samples.at(-1).us)/result.device.periodUs*128+1e-8)
      paintTime()
      jumpLab('experiment','time')
    }
    replay.append(btn)
  }
}
el('tripExport').onclick=()=>{
  const rows=tradeRows.map(r=>[r.hold,r.falseAlarms.length,r.clears,r.misses.length,r.hits].join(','))
  save('trips.csv',['hold_samples,false_alarms,no_stop_total,misses,stop_total',...rows].join('\r\n')+'\r\n','text/csv')
}
const classes=['#dee6e9','#dca258','#789ab3','#a64027']
function sweep(){
  const labels=[tr('均未触限','Neither'),tr('仅阶跃','Only step'),tr('仅斜坡','Only ramp'),tr('均触限','Both')]
  el('key').innerHTML=labels.map((label,i)=>`<span><i style="--swatch:${classes[i]}"></i>${label}</span>`).join('')
  const grid=el('grid')
  const voltages=Array.from(new Set(STUDY.rows.map(x=>x.voltagePct)))
  grid.innerHTML='<span>ζ</span>'+voltages.map(n=>`<span>${n}</span>`).join('')
  for (const row of STUDY.rows){
    const {voltagePct:pct,dampingMilli:damping}=row
    const zeta=fmt(damping/1000,3)
    if (pct===voltages[0]){
      const label=document.createElement('span')
      label.textContent=zeta
      grid.append(label)
    }
    const code=Number(row.stepHitUs!==null)+2*Number(row.rampHitUs!==null)
    const btn=document.createElement('button')
    btn.type='button'
    btn.title=`ζ = ${zeta} · ${pct}% Vπ · ${labels[code]}`
    btn.setAttribute('aria-label',btn.title)
    btn.dataset.pct=pct
    btn.dataset.damping=damping
    btn.style.background=classes[code]
    btn.tabIndex=-1
    btn.onclick=()=>{
      preset({...DEFAULTS,voltagePct:pct,dampingMilli:damping})
      jumpLab('experiment','voltagePct')
    }
    grid.append(btn)
  }
  const buttons=[...grid.querySelectorAll('button')]
  buttons[0].tabIndex=0
  grid.onfocusin=event=>{
    if(buttons.includes(event.target)) for(const b of buttons)b.tabIndex=b===event.target?0:-1
  }
  grid.onkeydown=event=>{
    const i=buttons.indexOf(event.target)
    const delta={ArrowLeft:-1,ArrowRight:1,ArrowDown:voltages.length,ArrowUp:-voltages.length}[event.key]
    if(i<0||!delta)return
    event.preventDefault()
    if((event.key==='ArrowRight' && i%voltages.length===voltages.length-1) ||
       (event.key==='ArrowLeft' && i%voltages.length===0))return
    const next=buttons[i+delta]
    if(next){
      for(const b of buttons)b.tabIndex=b===next?0:-1
      next.focus()
    }
  }
}
function save(name,body,type){
  const url=URL.createObjectURL(new Blob([body],{type}))
  const a=document.createElement('a')
  a.href=url
  a.download='PullInLab-'+name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(()=>URL.revokeObjectURL(url),15000)
}
el('save').onclick=()=>save('settings.json',JSON.stringify(params,null,2)+'\n','application/json')
el('export').onclick=()=>save((view==='travel'?'traces':view)+'.csv',csv(result,view),'text/csv')
el('scanExport').onclick=()=>{
  const columns=Object.keys(STUDY.rows[0])
  save('grid.csv',[columns.join(','),...STUDY.rows.map(row=>columns.map(k=>row[k]??'').join(','))].join('\r\n')+'\r\n','text/csv')
}
el('load').onclick=()=>el('file').click()
el('file').onchange=async event=>{
  const file=event.target.files[0]
  if(!file)return
  try{
    if(file.size>16384)throw Error('size')
    const data=JSON.parse((await file.text()).replace(/^\uFEFF/,''))
    if(data && Object.hasOwn(data,'format')){
      restoreProject(projectSetup(data,PAIR_DATA))
      notifyLab(tr('项目已恢复。','Project restored.'))
      return
    }else if(data && Object.hasOwn(data,'front')){
      loadProbe(data)
      if(el('project').open)el('project').close()
      jumpLab('phaseLab','phaseIndex')
    }else {
      loadProbe({config:validate(data),drive:'step',phase:0,front:IDEAL})
      if(el('project').open)el('project').close()
      jumpLab('experiment','voltagePct')
    }
    const message=tr('已载入，曲线已复算。','Loaded and recomputed.')
    text('feedback',message)
    text('phaseMessage',message)
  }catch{
    const message=tr('参数无效，已保留当前设置。请使用本页面保存的 JSON。','Invalid settings. The current case is unchanged. Use JSON saved by this lab.')
    text('feedback',message)
    text('phaseMessage',message)
    text('projectStatus',message)
    notifyLab(message)
  }finally{event.target.value=''}
}
function guide(){
  const d=result.device
  el('copy').innerHTML=tr(
    `<h2>如何读这组实验</h2>
    <h3>1　改变通电方式</h3>
    <p>从静止和零位移出发。红线对应电压阶跃，蓝线对应线性升压后保持。12 个固有周期为 ${fmt(PERIODS*d.periodUs)} µs。拖动图中游标或下方时间轴，对照同一时刻两条曲线的读数。动极板到达 0.8 g 时终止仿真，示意图停在最后一帧。</p>
    <h3>2　找到临界点</h3><p>g 表示初始间隙，x 表示向下位移，d = g − x。理想电压驱动下，稳定与不稳定两个平衡点在 x = g/3 处合并。此时的电压 Vπ 是静态拉入电压。无阻尼阶跃的理论极限为 ${fmt(LOSSLESS_LIMIT*d.vpi,3)} V，只适用于零初始状态的理想模型。</p>
    <code>C = εA / (g − x)
m x″ + b x′ + kx = εAV² / [2(g − x)²]
Vπ = √[8kg³ / (27εA)]</code>
    <h3>3　判断报警是否可靠</h3>
    <p>在「报警反例」里，电容比跨过 1.5 后极板仍可回落。把连续样本数调高，再回到默认工况观察报警延时。CSV 包含两路轨迹至触限或观察结束，扫描表中时间留空，表示观察期内没有发生该事件。</p>
    <h3>4　改变采样时钟</h3><p>第 04 区载入临界案例，将偏移从 10 调至 9。机械触限时刻不变，读出判定发生变化。第 05 区可逐一回放理想读出下的翻转。用「保存读出实验」保留全部读出设置，侧栏「保存参数」只保留器件、驱动和 N。</p>
    <h3>5　从读出到控制</h3><p>第 06 区拆开寄生和限带的影响。第 07 区只在选型组调整报警规则，再查看不同阻尼下的结果。第 08 区比较逐拍变化和整帧不变的码误差。</p>
    <h3>6　检查断电后的运动</h3><p>在第 09 区载入惯性触限案例，将延迟改为零。再到第 10 区改变放电电阻，观察位移峰值和电荷。第 09 区和第 10 区共用一次报警，均关闭码误差。</p>
    <h3>适用范围</h3><p>模型使用线性弹簧、黏性阻尼和理想平行板，忽略边缘场、板弯曲与接触反弹。第 04 区的寄生电容仅进入读出链路。动态触限仅表示本次观测到达数值限位。本页面在本机运行。</p>`,
    `<h2>Reading the experiment</h2>
    <h3>1　Apply the same final voltage</h3>
    <p>Both start at rest. Red shows the step response. Blue shows the response to a linear ramp followed by a hold. The window spans twelve natural periods (${fmt(PERIODS*d.periodUs)} µs). Drag the cursor or the timeline to compare both responses at the same instant. Integration ends at 80% of the initial gap and the plate freezes at the stop.</p>
    <h3>2　Locate the fold</h3><p>The initial gap is g. Downward displacement x leaves d = g − x. Static equilibria merge at x = g/3 and bias Vπ. The ideal undamped step limit is ${fmt(LOSSLESS_LIMIT*d.vpi,3)} V from zero displacement and speed.</p>
    <code>C = εA / (g − x)
m x″ + b x′ + kx = εAV² / [2(g − x)²]
Vπ = √[8kg³ / (27εA)]</code>
    <h3>3　Check the trip</h3><p>In False alarm, capacitance exceeds 1.5 C₀ but the plate returns. Try changing the persistence on the default setup. Traces end at the stop or the end of the window. Blank times in the grid CSV mean an event was not observed.</p>
    <h3>4　Shift the clock</h3><p>In section 04, choose Load close call and change the offset from 10 to 9. The alarm decision changes even though the plate reaches the stop at the same time. Section 05 lets you replay such cases with an ideal readout. Save readout JSON keeps the complete setup. The sidebar saves only the device, drive and N.</p>
    <h3>5　From readout to control</h3><p>Section 06 lets you isolate the effects of parasitic capacitance and limited bandwidth. In section 07, tune the alarm on one group and test it at other damping levels. In section 08, compare independent sample errors with an offset that lasts a whole frame.</p>
    <h3>6　Follow the plate after a trip</h3><p>Load the inertia example in 09 and set the delay to zero. In 10 vary the discharge resistor and inspect peak travel and charge. Both sections share one alarm with code errors turned off.</p>
    <h3>Scope</h3><p>Linear spring, viscous damping and ideal parallel plates. No fringing, plate bending or rebound. The parasitic in 04 affects readout only. A stop means travel reached a defined limit. All computation is local.</p>`)
  openStudyGuide()
  el('guide').showModal()
}
el('help').onclick=()=>{pause();guide()}
el('close').onclick=()=>el('guide').close()

// Each section reads shared settings directly. Only 08–10 need the finer
// motion sampled for 07, and 10 uses the switch event computed in 09.
const labRenderers={
  experiment(){paintControls();paintMetrics();draw()},
  sweep(){sweep();paintControls()},
  audit:()=>audit(params.holdSamples),
  phaseLab:renderReadout,flips:()=>renderFlips(params.holdSamples),
  paired:()=>renderPairs(params.holdSamples),design:renderDesign,
  noise(){prepareDesignInput();renderNoise()},
  cutoff(){prepareDesignInput();renderCutoff()},
  discharge(){prepareDesignInput();renderCutoff()},
  comparison:renderComparison,sensitivity:renderSensitivity,atlas:renderAtlas,uart:renderUart,
  beam:renderBeam,repeats:renderRepeat,flex:renderFlex,refit:renderRefit,allocation:renderPlan,
  proofLab:renderProofLab,supply:renderSupply,recovery:renderRecovery,linkLab:renderLink,
  faultLab:renderFaults,meterLab:renderMeter,loadingLab:renderLoading,dualLab:renderDual,
  decoderLab:renderDecoder,burstLab:renderBurst,envelopeLab:renderEnvelope,tubeLab:renderTube,
  observerLab:renderObserver,diagnosisLab:renderDiagnosis,enduranceLab:renderEndurance,
  spectrumLab:renderSpectrum,ringLab:renderRing,barrierLab:renderBarrier,robustLab:renderRobust,
  guardLab:renderGuard,foldLab:renderFold,pulseLab:renderPulse,portLab:renderPort,
  packedLab:renderPacked,gateLab:renderGate,durationLab:renderDuration,ratioLab:renderRatio
}
let fullLabsReady=false
function renderLabSection(id){
  fullLabsReady=false
  flipKey=null
  labRenderers[id](true)
}
function language(deferSection=false){
  pause()
  document.documentElement.lang=english?'en':'zh-CN'
  document.title='PullInLab · '+tr(...strings.title)
  text('lang',tr('EN','中文'))
  el('lang').setAttribute('aria-label',tr('Switch to English','切换为中文'))
  for(const n of document.querySelectorAll('[data-t]'))n.textContent=tr(...strings[n.dataset.t])
  for(const b of document.querySelectorAll('[data-name]'))b.textContent=tr(...names[b.dataset.name])
  for(const [id,zh,en] of [['presets','实验预设','Presets'],['views','分析视图','View'],['drive','示意图跟踪','Follow drive'],
    ['time','时间游标','Time cursor'],['close','关闭','Close']])el(id).setAttribute('aria-label',tr(zh,en))
  bookShowCount()
  renderProjectNavigation()
  fullLabsReady=false
  if(deferSection)return
  if(singleSection)renderLabSection(currentSection)
  else ensureFullLabs()
}
function ensureFullLabs(){
  if(fullLabsReady)return
  sweep()
  audit(params.holdSamples)
  paintControls()
  paintMetrics()
  renderReadout()
  renderDesign()
  renderComparison()
  renderAtlas()
  renderUart()
  renderLink()
  renderFaults()
  renderDecoder()
  renderBurst()
  renderTube()
  renderObserver()
  renderDiagnosis()
  renderEndurance()
  renderSpectrum()
  renderRing()
  renderBarrier()
  renderRobust()
  renderGuard()
  renderFold()
  renderPulse()
  renderPort()
  renderPacked()
  renderGate()
  renderDuration()
  renderRatio()
  renderBeam()
  renderRepeat()
  renderFlex()
  renderRefit()
  renderPlan()
  renderProofLab()
  draw()
  fullLabsReady=true
}
el('lang').onclick=()=>{english=!english;text('feedback','');language()}
language()
openLabHash()
// Keep offline archives available for projects, lessons and the notebook.
// Unpack after initial layout. A direct visit to either panel starts its load
// immediately, so do not start another copy while that request is pending.
function loadLabArchives(){
  if(!atlasPending&&!atlasArchive)inflateAtlas()
  if(!uartPending&&!uartCapture)loadUart()
  loadEndurance()
}
if(typeof requestIdleCallback==='function')requestIdleCallback(loadLabArchives,{timeout:250})
else setTimeout(loadLabArchives,0)
new ResizeObserver(()=>{if(!singleSection||currentSection==='experiment')draw()}).observe(el('chart'))
document.addEventListener('visibilitychange',()=>{if(document.hidden) pause()})

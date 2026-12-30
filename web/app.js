const el=id=>document.getElementById(id)
const fmt=(x,n=2)=>x.toFixed(n)
let english=new URLSearchParams(location.search).get('lang')==='en'
const tr=(zh,en)=>english?en:zh
const strings={
  trials:['条轨迹','traces'],trade:['连续越阈点数与误报、漏报','False alarms and misses by run length'],
  tradeNote:['对第 02 区的 372 条轨迹逐条计数。误报率按未触限轨迹计算，漏报率按已触限轨迹计算，观察时间均为 12 个周期。','Replay both drives from the fixed grid. Choose the required streak. False alarms are counted among traces without a stop, misses among traces reaching the stop within twelve cycles.'],
  tripFile:['报警 CSV','Trip CSV'],
  type:['01 / 平行板模型 · 瞬态仿真','01 / Parallel plates · Transient simulation'],
  title:['阶跃与斜坡驱动下的静电拉入','Electrostatic pull-in under step and ramp drive'],
  guide:['模型说明','Model'], export:['导出 CSV','Export CSV'],
  device:['极板剖面','Cross section'],gap:['剩余间隙 d','Gap d'],cap:['瞬时电容','Capacitance'],
  input:['实验参数','Settings'],reset:['重置','Reset'],voltage:['终值电压','Final bias'],
  geometry:['结构与固有频率','Geometry & resonance'],open:['载入参数','Load JSON'],save:['保存参数','Save JSON'],
  runs:['组预计算','grid cases'],sweep:['各阻尼比下的首次触限电压','First stop voltage at each damping ratio'],
  gridNote:['横轴为终值电压占静态拉入电压的百分比，纵轴为阻尼比 ζ。器件采用默认值。斜坡上升时间为 4 个周期，每个工况持续 12 个周期。第 01 区的调参不影响这张表。','Columns show bias as a percentage of the static limit. Rows show damping ratio ζ. This fixed study uses the default device, a four-cycle ramp and a twelve-cycle window.'],
  table:['扫描 CSV','Grid CSV'],select:['点击色块，载入对应的整组参数','Select a cell to load its complete setup'],
  foot:['剖面纵向放大。动态过程采用仿真，未上板。','Local computation · Vertical gap exaggerated · No board measurements']
}
const names={
  split:['阶跃触限','Step only'],warning:['报警反例','False alarm'],damped:['增强阻尼','Damped'],over:['均触限','Both hit'],
  travel:['位移响应','Travel'],branch:['平衡分支','Equilibria'],sensor:['电容读出','Sensor'],
  step:['阶跃','Step'],ramp:['斜坡','Ramp']
}
const fields={
  voltagePct:['驱动电压','Drive level',n=>n+'% Vπ'],
  dampingMilli:['阻尼比 ζ','Damping ζ',n=>fmt(n/1000,3)],
  riseCycles:['斜坡上升时间','Ramp duration',n=>n+' T₀'],
  holdSamples:['连续越阈样本','Trip persistence',n=>n+tr(' 点',' samples')],
  gapUm:['初始间隙','Initial gap',n=>fmt(n,2)+' µm'],
  areaUm2:['极板面积','Plate area',n=>n+' µm²'],
  springNpm:['弹簧刚度','Stiffness',n=>fmt(n,2)+' N/m'],
  frequencyKHz:['固有频率','Frequency',n=>n+' kHz']
}
let params={...DEFAULTS}, result=experiment(params)
let drive='step', view='travel', detail=false, frame=0, chart
const range=el('time')
const MAX=Number(range.max)
const initialTime=Number(range.value)
function text(id,value) {el(id).textContent=value}
function createGroup(id,keys,action){
  const host=el(id)
  for (const key of keys) {
    const btn=document.createElement('button')
    btn.dataset.name=key
    btn.onclick=()=>action(key)
    host.append(btn)
  }
}
function select(id,name){
  for(const b of el(id).children) b.setAttribute('aria-pressed',String(b.dataset.name===name))
}
function setControls() {
  for(const [key,[lo,hi,step]] of Object.entries(RANGES)){
    const box=document.createElement('div')
    box.className='control'
    box.innerHTML=`<div class="label"><label id="lab-${key}" for="${key}"></label><output for="${key}" id="val-${key}"></output></div>
      <input id="${key}" type="range" min="${lo}" max="${hi}" step="${step}"><small id="hint-${key}"></small>`
    el(['gapUm','areaUm2','springNpm','frequencyKHz'].includes(key)?'dims':'controls').append(box)
    el(key).oninput=()=>{
      const raw=Number(el(key).value)
      update({...params,[key]:+raw.toFixed(3)})
    }
  }
}
function paintControls(){
  const d=result.device
  const hints={
    voltagePct:tr('静态拉入电压 ','Static limit ')+fmt(d.vpi,3)+' V',
    dampingMilli:d.zeta?tr('品质因数 ','Quality factor ')+'Q = '+fmt(1/(2*d.zeta),2):tr('理想无阻尼','Lossless model'),
    riseCycles:fmt(d.periodUs*d.riseCycles)+' µs  ·  T₀ = '+fmt(d.periodUs,2)+' µs',
    holdSamples:tr('阈值 1.5 C₀，采样率 ','Level 1.5 C₀ at ')+fmt(d.frequencyKHz*SAMPLE_RATE/1000,2)+' MHz',
    frequencyKHz:tr('等效质量 ','Derived mass ')+fmt(d.massKg*1e12,3)+' ng'
  }
  for(const [key,[zh,en,format]] of Object.entries(fields)){
    text('lab-'+key,tr(zh,en))
    text('val-'+key,format(params[key]))
    el(key).value=params[key]
    el(key).setAttribute('aria-valuetext',format(params[key]))
    text('hint-'+key,hints[key]||'')
  }
  text('voltage',fmt(d.voltage,3)+' V')
  const match=p=>Object.keys(DEFAULTS).every(k=>p[k]===params[k])
  select('presets',Object.keys(CASES).find(k=>match(CASES[k])))
  if(singleSection&&currentSection!=='sweep')return
  const grid=el('grid')
  for(const b of grid.querySelectorAll('button')){
    const same=match({...DEFAULTS,voltagePct:Number(b.dataset.pct),dampingMilli:Number(b.dataset.damping)})
    b.setAttribute('aria-pressed',String(same))
  }
}
function paintMetrics(){
  const {step:a,ramp:b,device:d}=result
  const value=(label,m,unit='',style='')=>`<div class="metric"><small>${label}</small><strong class="${style}">${m} <em>${unit}</em></strong></div>`
  const event=(label,us)=>us===null?value(label,tr('未触限','No hit'),'','word clear'):value(label,fmt(us),'µs','warn')
  const alert=(label,us)=>us===null?value(label,tr('未报警','No trip'),'','word clear'):value(label,fmt(us,3),'µs','warn')
  let title,note,metrics
  if(view==='branch'){
    const point=kind=>result.roots.find(r=>r.kind===kind)
    const root=(label,kind)=>point(kind)?value(label,fmt(point(kind).u*d.gapUm,3),'µm'):value(label,'—')
    metrics=value(tr('静态拉入电压','Static limit'),fmt(d.vpi,3),'V')+value(tr('临界位移','Fold travel'),fmt(d.gapUm/3,3),'µm')+
      root(tr('稳定点','Stable'),'stable')+root(tr('不稳定点','Unstable'),'unstable')
    title=d.voltagePct>100?tr('当前电压下没有静态平衡点','No static equilibrium at this bias'):
      d.voltagePct===100?tr('两个平衡点在间隙的三分之一处合并','The branches meet at one third of the gap'):
      d.voltagePct===0?tr('零偏置，极板回到初始位置','At zero bias the plate rests at its initial position'):
      tr('两个平衡点，只有一个能抵抗微小扰动','Only one equilibrium is stable to small disturbances')
    note=tr('曲线由静电力与弹簧力平衡得到，显示到 80% 限位。读数也列出自由平行板模型在限位以外的平衡点。阻尼影响运动过程，不改变静态曲线。','The force-balance curve stops at 80% travel. The readouts include mathematical equilibria beyond the stop. Damping affects motion but leaves this curve unchanged.')
  }else if(view==='sensor'){
    metrics=alert(tr('阶跃报警','Step trip'),a.alarmUs)+alert(tr('斜坡报警','Ramp trip'),b.alarmUs)+
      value(tr('初始电容','Rest capacitance'),fmt(d.c0fF),'fF')+value(tr('报警门槛','Trip level'),fmt(1.5*d.c0fF),'fF')
    const verdict=run=>{
      if(run.hitUs===null) return run.alarmUs===null?tr('未触限且未报警','no stop or trip'):tr('误报','false alarm')
      return run.alarmUs===null?tr('漏报','miss'):tr('触限前报警','trip before stop')
    }
    title=tr('阶跃','Step')+' · '+verdict(a)+'　 /　 '+tr('斜坡','Ramp')+' · '+verdict(b)
    note=tr('每周期采样 16 次，将 C/C₀ 乘 1024 四舍五入。读数连续达到 1536 才锁存报警。圆点标出首次报警，曲线在最后一个采样点终止。','Each cycle has 16 samples. Round 1024 C/C₀ to the nearest integer. A run of codes ≥ 1536 latches the alarm. Markers show first trips. Traces end at the last sampled value.')
  }else{
    metrics=event(tr('阶跃触限','Step stop'),a.hitUs)+event(tr('斜坡触限','Ramp stop'),b.hitUs)+
      value(tr('阶跃峰值','Step peak'),fmt(a.peak*100),'% g',a.hitUs===null?'clear':'warn')+
      value(tr('斜坡峰值','Ramp peak'),fmt(b.peak*100),'% g',b.hitUs===null?'clear':'warn')
    const both=a.hitUs!==null&&b.hitUs!==null, neither=a.hitUs===null&&b.hitUs===null
    title=both?tr('两条轨迹都触及机械限位','Both drives reach the mechanical stop'):
      neither?tr('两条轨迹在观测窗口内均未触限','Neither drive reaches the stop in this window'):
      a.hitUs!==null?tr('同一终值电压，只有阶跃触及限位','Same final bias, only the step reaches the stop'):
      tr('同一终值电压，只有斜坡触及限位','Same final bias, only the ramp reaches the stop')
    const extra=neither&&(a.alarmUs!==null||b.alarmUs!==null)?
      tr('电容报警已触发，切到「电容读出」检查误报。','The alarm fired. Look at Sensor to inspect the false alarm.'):
      d.voltagePct<100&&a.hitUs!==null?tr('突加电压时，惯性可使动极板越过不稳定平衡点。','With a sudden step, inertia can carry the plate beyond the unstable equilibrium.'):
      tr('虚线是静态临界位移，瞬态越过这条线仍有机会回落。','The dashed line marks the static fold. Transient motion can cross it and return.')
    note=extra+tr(' 观察 '+fmt(PERIODS*d.periodUs,2)+' µs，位移达到间隙的 80% 即停止积分。',' Observe for '+fmt(PERIODS*d.periodUs,2)+' µs. Integration ends at 80% travel.')
  }
  el('metrics').innerHTML=metrics
  text('conclusion',title)
  text('explain',note)
}
function paintTime(){
  const d=result.device, run=result[drive]
  const us=(Number(range.value)/MAX)*PERIODS*d.periodUs
  const hit=run.hitUs!==null&&us>=run.hitUs
  const point=traceAt(run,us)
  setPlate(point.u,d)
  const precise=hit?run.hitUs:us
  text('clock',fmt(us)+' µs')
  range.setAttribute('aria-valuetext',fmt(us)+' µs')
  text('gap',fmt(d.gapUm*(1-point.u),3)+' µm')
  text('cap',fmt(capacitance(d,point.u))+' fF')
  el('state').classList.toggle('hit',hit)
  text('state',hit?tr('触限停帧','At stop'):tr(...names[drive]))
  el('model').setAttribute('aria-label',tr('极板示意图 ','Plate schematic ')+fmt(precise)+' µs, x/g = '+fmt(point.u,3))
  if(chart) chart.cursor(us,drive)
}
function draw(){
  select('views',view)
  select('drive',drive)
  el('export').title=tr('导出当前视图 · ','Export current view · ')+tr(...names[view])
  el('zoom').hidden=view==='branch'
  text('zoom',detail?tr('全程','Full'):tr('前 2T','2T zoom'))
  chart=plot(result,view,detail)
  el('chart').setAttribute('aria-label',tr(...names[view])+' · '+el('conclusion').textContent)
  paintTime()
}
function pause(){
  if(frame) cancelAnimationFrame(frame)
  frame=0
  el('play').innerHTML='<svg aria-hidden="true" width="17" height="17" viewBox="0 0 16 16"><path d="M4 2L14 8L4 14Z" fill="currentColor"/></svg>'
  el('play').setAttribute('aria-label',tr('播放轨迹','Play trace'))
}
function update(next,initial=false,deferRender=false){
  const checked=validate(next)
  const fresh=experiment(checked)
  const holdChanged=checked.holdSamples!==params.holdSamples
  pause()
  params=checked
  result=fresh
  if(initial) range.value=initialTime
  text('feedback','')
  paintControls()
  paintMetrics()
  // A project restore still has to apply its cursor, language and panel.
  // jumpLab will render the final state after those values are in place.
  if(deferRender)return
  if(singleSection){
    // A project saved before visiting 06 still needs a valid comparison.
    if(holdChanged&&currentSection!=='paired')normalizePair(params.holdSamples)
    if(currentSection==='experiment')draw()
    else if(['phaseLab','paired','audit','noise'].includes(currentSection))renderLabSection(currentSection)
    return
  }
  audit(params.holdSamples)
  renderReadout()
  draw()
}
function preset(p,sensor=false){
  drive='step'
  view=sensor?'sensor':'travel'
  detail=sensor
  update(p,true)
}
function chooseDrive(which){
  pause()
  drive=which
  if(detail && Number(range.value)>MAX*2/PERIODS)range.value=initialTime
  draw()
}
el('play').onclick=()=>{
  if(frame){ pause();return }
  const max=detail&&view!=='branch'?MAX*2/PERIODS:MAX
  const end=Math.min(max,result[drive].hitUs===null?MAX:Math.ceil(result[drive].hitUs/result.device.periodUs*128))
  const start=+range.value>=end?0:+range.value
  const then=performance.now()
  el('play').innerHTML='<svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16"><path stroke="currentColor" stroke-width="4" d="M5 2V14M11 2V14"/></svg>'
  el('play').setAttribute('aria-label',tr('暂停','Pause'))
  const tick=now=>{
    range.value=Math.min(end,start+(now-then)*end/6000)
    paintTime()
    if(+range.value<end) frame=requestAnimationFrame(tick)
    else pause()
  }
  frame=requestAnimationFrame(tick)
}
range.oninput=()=>{
  pause()
  if(detail&&+range.value>MAX*2/PERIODS){detail=false;draw()}
  else paintTime()
}
function seekPlot(ev) {
  if(view==='branch'||!ev.isPrimary)return
  pause()
  range.value=MAX*chart.toFraction(ev.clientX-el('chart').getBoundingClientRect().left)
  paintTime()
}
el('chart').onpointerdown=ev=>{
  if(view==='branch'||ev.button!==0||!ev.isPrimary)return
  el('chart').setPointerCapture(ev.pointerId)
  seekPlot(ev)
}
el('chart').onpointermove=ev=>{
  if(ev.buttons===1&&ev.currentTarget.hasPointerCapture(ev.pointerId))seekPlot(ev)
}
el('zoom').onclick=()=>{
  pause();detail=!detail
  if(detail&&+range.value>MAX*2/PERIODS)range.value=initialTime
  draw()
}
el('reset').onclick=()=>{
  probeDrive='step'
  for (const id of ['phaseIndex','parasiticPct','bandwidthRatio']) el(id).value=0
  preset(DEFAULTS)
}
createGroup('presets',Object.keys(CASES),key=>preset(CASES[key],key==='warning'))
createGroup('views',['travel','branch','sensor'],key=>{pause();view=key;paintMetrics();draw()})
createGroup('drive',['step','ramp'],chooseDrive)
setControls()
el('model').innerHTML=plateScene()

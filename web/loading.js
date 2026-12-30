Object.assign(strings,{
  loadingTag:['26 / 检测反作用 · 运动电容','26 / Probe loading · Moving capacitance'],
  loadingTitle:['检测支路引起的额外位移','Extra travel caused by sensing'],
  loadingIntro:['点「检测诱发」，对比相同驱动下的两条轨迹。每根竖线表示两个码值之差。先取极板运动时的读数，再减去把极板固定在本次充电结束位置时的读数。','Choose Probe-induced to compare two traces under the same drive. Each bar gives the reading for the moving plate minus the reading for a plate held at the position it reached when charging ended.'],
  loadingExport:['读数 CSV','Readings CSV'],loadingEnergy:['能量 CSV','Energy CSV'],
  loadingPhase:['首拍','First tick'],loadingBias:['激励 / Vπ','Bias / Vπ'],loadingTrack:['充电拍数','Charge ticks'],
  loadingMeter:['改检测电路 ↗','Edit circuit ↗'],loadingInspect:['在 25 区反查动态码 ↗','Invert moving code in 25 ↗'],
  loadingZoom:['完整时间轴','Full time axis'],loadingOff:['断开','Probe off'],loadingOn:['接入','Probe on'],
  loadingError:['码差','Code error'],loadingCursor:['样本','Sample'],loadingWorst:['最大绝对码差','Largest error'],
  loadingWork:['检测电源与机械功','Source and mechanical work'],
  loadingLoss:['读出支路损耗','Sense branch losses'],
  loadingRemaining:['仿真终点','At termination'],
  loadingScope:['驱动沿用 04 区的阶跃或斜坡。检测电极位于同侧，与 25 区共用电路参数。每隔 32 拍开始充电，达到设定时长才共享电荷并立即放空。触限或满 12 周期即停止，未完成的充电保留电场能。理想共享与放空不产生机械冲量。','The drive follows the step or ramp in 04. A separate electrode on the same side uses the circuit from 25. Charging starts every 32 ticks. Share and reset only after a full charge window. At the stop or 12 periods, an incomplete window retains field energy. Ideal sharing and reset impart no mechanical impulse.']
})
const loadingNames={
  induced:['检测诱发','Probe-induced'],probe:['仅检测激励','Probe alone'],rebound:['回程','Return'],
  partial:['未完成充电','Partial charge'],slow:['慢斜坡','Slow ramp'],step:['默认阶跃','Default step']
}
let loadingState=loadingSettings(LOADING_DEFAULT),loadingVisible=false,loadingKey,loadingResult,loadingFull=false,loadingLimit
for(const [id,choices,suffix] of [['loadingPhase',Array.from({length:PHASES},(_,i)=>i),''],
  ['loadingBias',METER_CHOICES.biasPct,'%'],['loadingTrack',Array.from({length:PHASES-1},(_,i)=>i+1),'']]){
  for(const n of choices)el(id).add(new Option(n+suffix,n))
  el(id).oninput=e=>{
    const value=+e.target.value
    loadingState=loadingSettings({phase:id==='loadingPhase'?value:loadingState.phase,reading:null})
    if(id!=='loadingPhase')changeMeter({[id==='loadingBias'?'biasPct':'trackTicks']:value})
    renderLoading(true)
  }
}
for(const name of Object.keys(LOADING_CASES)){
  const b=document.createElement('button')
  b.dataset.example=name
  b.onclick=()=>{
    const {config,drive,meter,loading}=loadingCase(name)
    meterState=meter
    loadingState=loading
    loadingFull=false
    loadProbe({...probeData(),config,drive})
    renderLoading(true)
  }
  el('loadingCases').append(b)
}
el('loadingMeter').onclick=()=>jumpLab('meterLab')
el('meterLoading').onclick=()=>jumpLab('loadingLab')
el('loadingInspect').onclick=()=>{
  const s=loadingIndex(loadingResult.on,loadingState.reading)
  if(!s||s.u<0)return
  changeMeter({positionMilli:Math.round(s.u*1000),code:s.code})
  jumpLab('meterLab')
}
el('loadingExport').onclick=()=>save('loading-samples.csv',loadingSampleCsv(loadingResult),'text/csv')
el('loadingEnergy').onclick=()=>save('loading-energy.csv',loadingEnergyCsv(loadingResult),'text/csv')
el('loadingZoom').onclick=()=>{loadingFull=!loadingFull;renderLoading(true)}
function selectLoading(reading){
  loadingState=loadingSettings({...loadingState,reading})
  renderLoading(true)
}
el('loadingWorst').onclick=()=>selectLoading(null)
el('loadingCursor').oninput=e=>selectLoading(e.target.valueAsNumber)
el('loadingPlot').onclick=e=>{
  const rect=el('loadingPlot').firstElementChild.getBoundingClientRect()
  const tick=((e.clientX-rect.left)*680/rect.width-82)*loadingLimit/570
  const i=Math.round((tick-loadingState.phase-meterState.trackTicks)/PHASES)
  selectLoading(Math.max(0,Math.min(loadingResult.on.samples.length-1,i)))
}
function renderLoading(force=false){
  if(!force&&!loadingVisible)return
  const {config,drive:wave}=probeData()
  const {phase,reading}=loadingState
  const key=JSON.stringify([config,wave,meterState,phase])
  if(key!==loadingKey){
    loadingResult=loadingPair(config,wave,meterState,{phase,reading:null})
    loadingKey=key
  }
  const {off,on,kind}=loadingResult,m=on.settings,d=on.device
  const selected=loadingIndex(on,reading)
  const us=x=>x===null?tr('未触限','Clear'):fmt(x,4)+' µs'
  el('loadingCases').setAttribute('aria-label',tr('检测实例','Probe examples'))
  for(const b of el('loadingCases').children){
    const n=b.dataset.example,item=loadingCase(n)
    b.textContent=tr(...loadingNames[n])
    b.setAttribute('aria-pressed',String(wave===item.drive&&phase===item.loading.phase&&
      Object.keys(item.config).every(k=>config[k]===item.config[k])&&
      Object.keys(item.meter).every(k=>k==='positionMilli'||k==='code'||m[k]===item.meter[k])))
  }
  el('loadingPhase').value=phase
  el('loadingBias').value=m.biasPct
  el('loadingTrack').value=m.trackTicks
  text('loadingSetup',[tr(...names[wave]),config.voltagePct+'% Vπ','ζ '+fmt(d.zeta,3),d.frequencyKHz+' kHz',
    tr('检测面积 ','Sense area ')+m.areaPct+'%',tr('寄生 ','Stray ')+m.parasiticPct+'%',
    'RCₛ₀ = '+m.senseTicks+tr(' 拍',' ticks'),'H = '+m.holdRatio+' Cₛ₀'].join(' · '))
  const verdict={induced:['仅接入后触限','Stop only with sensing'],neither:['两次都未触限','Both stay clear'],
    both:['两次均触限','Both reach the stop'],avoided:['仅断开时触限','Stop only without sensing']}
  text('loadingVerdict',tr(...verdict[kind]))
  const info=[
    [tr('断开 · 峰值 / 触限','Off · peak / stop'),fmt(off.peak*100,3)+'% / '+us(off.hitUs)],
    [tr('接入 · 峰值 / 触限','On · peak / stop'),fmt(on.peak*100,3)+'% / '+us(on.hitUs)],
    [tr('触限提前','Stop advance'),kind==='both'?fmt((off.hitUs-on.hitUs)*1000,3)+' ns':'—'],
    [tr('码不同 / 完整样本','Different / complete'),on.wrong+' / '+on.samples.length]]
  el('loadingStats').innerHTML=info.map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+v+'</dd></div>').join('')
  el('loadingWorst').setAttribute('aria-pressed',String(reading===null))
  el('loadingCursor').max=on.samples.length-1
  el('loadingCursor').value=selected?.index??on.samples.length-1
  text('loadingNumber',selected?.index??'—')
  el('loadingInspect').disabled=!selected||selected.u<0
  if(selected){
    const s=selected
    text('loadingWhen','#'+s.index+' · '+tr('第 ','Tick ')+s.tick+tr(' 拍','')+' · '+fmt(s.us,5)+' µs')
    el('loadingCodes').innerHTML=[[tr('动态','Moving'),s.code],[tr('固定','Fixed'),s.stationary],
      [tr('码差','Error'),(s.delta>0?'+':'')+s.delta]].map(([k,v])=>'<div>'+k+'<b>'+v+'</b></div>').join('')
    text('loadingReading','x/g  '+fmt(s.startU,6)+' → '+fmt(s.u,6)+' · '+tr('共享前后 ','Before / after sharing ')+
      fmt(s.beforeV,5)+' → '+fmt(s.heldV,5)+' V')
  }else{
    text('loadingWhen','#'+reading+tr(' 超出完整样本范围',' exceeds the sample count'))
    text('loadingCodes','')
    text('loadingReading',tr('选择最大绝对码差，返回已有样本。','Select Largest error to return to a complete sample.'))
  }
  const end=on.endState
  const energy=x=>Number((x*d.energyPJ).toPrecision(6))+' pJ'
  text('loadingSource',tr('供能 ','Input ')+energy(end.supplied)+tr(' · 对极板做功 ',' · Work on plate ')+energy(end.senseWork))
  text('loadingHeat',tr('电阻 / 共享 / 放空 ','Series / sharing / reset ')+[end.resistor,end.sharing,end.reset].map(energy).join(' / '))
  text('loadingEnd',tr(...(end.charging?['充电中','Charging']:['已放空','Empty']))+tr(' · 电场能 ',' · Field ')+energy(end.electric)+
    tr(' · 最大收支残差 ',' · Peak imbalance ')+energy(on.maxBalance))
  drawLoading(off,on,selected)
}
function drawLoading(off,on,selected){
  const last=Math.max(off.endState.tick,on.endState.tick)
  loadingLimit=loadingFull?last:Math.min(last,on.endState.tick*1.08)
  el('loadingZoom').disabled=last<=on.endState.tick*1.08
  el('loadingZoom').setAttribute('aria-pressed',String(loadingFull))
  const error=Math.max(1,Math.abs(on.worst?.delta??0))
  let minimum=0
  for(const run of [off,on])for(const pt of run.points)if(pt.tick<=loadingLimit)minimum=Math.min(minimum,pt.u)
  const x=t=>82+570*t/loadingLimit,y=u=>35+(STOP-u)*180/(STOP-minimum)
  const orange='#ffad6b',aqua='#51e3cf',axis='#446372'
  const line=(a,b,c,d,stroke=axis,w=1,dash='')=>'<line x1="'+a+'" y1="'+b+'" x2="'+c+'" y2="'+d+'" stroke="'+stroke+'" stroke-width="'+w+'" stroke-dasharray="'+dash+'"/>'
  const label=(a,b,v,anchor='middle')=>'<text x="'+a+'" y="'+b+'" text-anchor="'+anchor+'" fill="#d2e4eb">'+v+'</text>'
  let svg='<svg viewBox="0 0 680 364" aria-hidden="true" width="100%">'
  for(const v of [0,.4,.8])svg+=line(82,y(v),652,y(v))+label(68,y(v)+6,fmt(v,1),'end')
  svg+=label(68,14,'x/g','end')+line(82,278,652,278)+label(68,285,'0','end')+label(68,330,'−'+error,'end')
  for(let i=0;i<=4;i++){
    const tick=loadingLimit*i/4
    svg+=line(x(tick),27,x(tick),330)+label(x(tick),355,Number(fmt(tick*on.device.periodUs/CUT_RATE,2)),i===4?'end':'middle')
  }
  svg+=label(36,355,'µs')
  if(selected){
    const t=selected.tick-on.settings.trackTicks
    svg+='<rect fill="#ffffff16" x="'+x(t)+'" y="25" width="'+(x(selected.tick)-x(t))+'" height="305"/>'
    svg+=line(x(selected.tick),20,x(selected.tick),330,'#fff',1.4)
  }
  function path(run,color,dash){
    const points=run.points
    const end=Math.min(points.length-1,Math.floor(loadingLimit))
    const stride=Math.max(1,Math.ceil(end/1000)),coords=[]
    for(let i=0;i<end;i+=stride)coords.push(x(points[i].tick)+','+y(points[i].u))
    const a=points[end]
    coords.push(x(a.tick)+','+y(a.u))
    svg+='<polyline points="'+coords.join(' ')+'" fill="none" stroke="'+color+'" stroke-width="3.5" stroke-linejoin="round" stroke-dasharray="'+dash+'"/>'
    if(end===points.length-1)svg+='<circle cx="'+x(a.tick)+'" cy="'+y(a.u)+'" r="5" fill="'+color+'"/>'
  }
  path(on,orange,'')
  path(off,aqua,'9 7')
  for(const s of on.samples){
    const z=278-46*s.delta/error
    svg+=line(x(s.tick),278,x(s.tick),z,selected===s?'white':s.delta<0?'#ffb57f':'#76daeb',selected===s?5:2.5)
  }
  if(selected)svg+='<circle cx="'+x(selected.tick)+'" cy="'+y(selected.u)+'" r="6" fill="white"/>'
  el('loadingPlot').innerHTML=svg+'</svg>'
}
new IntersectionObserver(entries=>{
  loadingVisible=entries.at(-1).isIntersecting
  if(loadingVisible)renderLoading()
},{rootMargin:'300px'}).observe(el('loadingLab'))

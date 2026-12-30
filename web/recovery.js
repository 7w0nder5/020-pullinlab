Object.assign(strings,{
  recoveryLabel:['22 / 切断时限 · 32 相位 × 512 档','22 / Switch timing · 32 phases × 512 delays'],
  recoveryTitle:['报警至断电的最大允许延迟','Latest permissible cutoff after a trip'],
  recoveryIntro:['选「八格源端」。先看相位 0，再找出允许延迟最短的相位。把延迟从 25 格加到 26 格，观察哪个相位最先失去保护。点图中任意一格可同时选定相位和延迟。','Choose 8-tick source. Compare phase 0 with the phase that allows the least delay. Raise the delay from 25 to 26 ticks and see which phase loses protection first. Select a cell to set both phase and delay.'],
  recoveryCuts:['切断逐格 CSV','Switches CSV'],recoveryPolicies:['延迟区间 CSV','Delays CSV'],
  recoveryMapTitle:['纵向相位 · 横向延迟','Phase ↓  ·  Delay →'],
  recoveryReplay:['在 21 区回放双轨迹 ↗','Replay both traces in 21 ↗'],
  toRecovery:['带入 22 区检查全部延迟 ↗','Check all delays in 22 ↗'],
  recoveryBands:['每个可切断时刻的判据','How each switch time was classified'],
  recoveryScope:['每格为 T₀ / 512。与 21 区共用驱动、电路和传感器，单独设置报警规则、相位与延迟。上限要求从零到该延迟逐格完成切断，并在 12 周期内未触限。能量余量 M 按同一电荷下触限状态与当前状态的能量差计算，单位为 k g²。被动泄放时 M 不减，数值超过 10⁻⁷ 时提前结束积分。','Each tick is T₀ / 512. Drive, circuit and sensor are shared with 21. Rule, phase and delay are independent. Limits require a completed switch without a stop over 12 cycles at every delay from zero through the limit. M is the stop energy at the same charge minus current energy, in units of k g². Passive discharge makes M nondecreasing. Integration ends early when M exceeds 10⁻⁷.']
})
const recoveryOutcomes={
  clear:['#48c8b0','切断后未触限','Switched clear'],hit:['#fa9a63','断后触限','Stop after cut'],
  late:['#a05063','触限在先','Too late'],pending:['#d1affb','仍在倒计时','Pending'],
  noTrip:['#637888','未报警','No trip']
}
const recoveryMethods={
  boundAtCut:['切断时余量已足','Margin at switch'],
  boundLater:['泄放后余量转正','Margin after decay'],
  hit:['切断后触限','Stop after cut'],
  window:['仅观察到窗末','Window only']
}
const recoveryExamples={
  safe:['八格源端','8-tick source'],residual:['四格源端','4-tick source'],
  slow:['慢充电','Slow charge'],returnFlow:['电流回流','Return current']
}
const recoveryLegendName=k=>tr(...recoveryOutcomes[k].slice(1))
const recoverySpan=({first,last})=>first===last?String(first):first+'–'+last
let recoveryState=recoverySettings(RECOVERY_DEFAULT),recoveryVisible=false,recoveryKey=null
let recoveryLine,recoveryRules,recoveryPoint,recoveryBounds,recoveryZoom=true
const recoveryControls=[
  ['recoverySource','sourceTicks',RC_TICKS],['recoveryDrain','drainTicks',RC_TICKS],
  ['recoveryShunt','shuntPct',SHUNT_PCT],['recoveryRule','rule',NOISE_RULES.map((_,i)=>i)],
  ['recoveryPhase','phase',Array.from({length:PHASES},(_,i)=>i)]]
for(const [id,key,levels] of recoveryControls){
  const control=el(id)
  for(const n of levels)control.add(new Option(key==='rule'?NOISE_RULES[n].join(' / '):
    key==='shuntPct'?n+'% C₀':key==='phase'?n+'/32':String(n),String(n)))
  control.oninput=()=>{
    if(Object.hasOwn(recoveryState,key))selectRecovery({[key]:+control.value})
    else{
      supplyState=supplySettings({...supplyState,[key]:+control.value})
      renderSupply()
      renderRecovery(true)
    }
  }
}
for(const name of Object.keys(recoveryExamples)){
  const button=document.createElement('button')
  button.dataset.example=name
  button.onclick=()=>{
    const {config,drive,supply}=supplyCase(name)
    supplyState=supply
    recoveryState=recoverySettings(name==='slow'?{rule:3,phase:30,delay:291}:RECOVERY_DEFAULT)
    recoveryZoom=true
    loadProbe({config,drive,phase:supply.phase,front:FRONTS[3]})
    renderRecovery(true)
  }
  el('recoveryExamples').append(button)
}
function selectRecovery(patch){
  recoveryState=recoverySettings({...recoveryState,...patch})
  renderRecovery(true)
}
el('toRecovery').onclick=()=>{
  const {rule,phase,delay}=supplyState
  recoveryState=recoverySettings({rule,phase,delay})
  jumpLab('recovery')
}
el('recoveryReplay').onclick=()=>{
  supplyState=supplySettings({...supplyState,...recoveryState})
  supplyKey=null
  jumpLab('supply')
}
el('recoveryCuts').onclick=()=>save('switches.csv',recoveryCsv(recoveryLine),'text/csv')
el('recoveryPolicies').onclick=()=>save('delays.csv',recoveryPolicyCsv(recoveryLine),'text/csv')
el('recoveryDelay').oninput=()=>selectRecovery({delay:+el('recoveryDelay').value})
el('recoveryZoom').onclick=()=>{recoveryZoom=!recoveryZoom;drawRecovery()}
el('recoveryHere').onclick=()=>selectRecovery({delay:recoveryPoint.phaseMax})
el('recoveryAll').onclick=()=>selectRecovery({delay:recoveryPoint.allMax})
el('recoveryWorst').onclick=()=>selectRecovery({phase:recoveryPoint.firstLimitingPhase})
function renderRecovery(force=false){
  if(!recoveryVisible&&!force)return
  const {config,drive:wave}=probeData()
  const {sourceTicks,drainTicks,shuntPct}=supplyState
  const key=JSON.stringify([config,wave,sourceTicks,drainTicks,shuntPct])
  if(key!==recoveryKey){
    recoveryLine=recoveryTimeline(config,wave,supplyState)
    recoveryRules=recoverySchedule(recoveryLine)
    recoveryKey=key
  }
  const {run,counts,cells}=recoveryLine,d=run.device
  recoveryPoint=recoveryReading(recoveryLine,recoveryRules,recoveryState)
  const {rule,phase,delay,coverage,phaseMax,allMax,missed,firstLimitingPhase,tripTick,dueTick,selected,action}=recoveryPoint
  for(const [id,k] of recoveryControls)el(id).value=recoveryState[k]??supplyState[k]
  el('recoveryExamples').setAttribute('aria-label',tr('驱动实例','Drive examples'))
  for(const b of el('recoveryExamples').children){
    const name=b.dataset.example,item=supplyCase(name)
    b.textContent=tr(...recoveryExamples[name])
    b.setAttribute('aria-pressed',String(item.drive===wave&&
      Object.keys(item.config).every(k=>k==='holdSamples'||config[k]===item.config[k])&&
      ['sourceTicks','drainTicks','shuntPct'].every(k=>item.supply[k]===supplyState[k])))
  }
  const us=t=>fmt(t*d.periodUs/CUT_RATE,4)+' µs'
  const cap=t=>t<0?tr('无','None'):'0–'+t
  text('recoverySetup',[tr(...names[wave]),config.voltagePct+'% Vπ','ζ '+fmt(d.zeta,3),
    'T₀ '+fmt(d.periodUs,3)+' µs','Rₛ '+fmt(run.sourceMohm,3)+' MΩ','R𝒹 '+fmt(run.drainMohm,3)+' MΩ',
    tr('持续驱动触限 ','Sustained stop ')+(run.hitUs===null?'—':fmt(run.hitUs,4)+' µs')].join(' · '))
  el('recoveryDelay').value=delay
  text('recoveryTime',delay+tr(' 格',' ticks')+' · '+us(delay))
  el('recoveryDelay').setAttribute('aria-valuetext',el('recoveryTime').textContent)
  text('recoveryVerdict',tr('相位 ','Phase ')+phase+' · '+recoveryLegendName(action))
  const metrics=[
    [tr('当前相位可用延迟','Delay for phase '+phase),cap(phaseMax)],
    [tr('全相位可用延迟','All phases'),cap(allMax)],
    [tr('该延迟下切断且未触限','Switched clear at delay'),coverage+' / 32'],
    [tr('未报警相位','Phases without trip'),missed+' / 32']]
  el('recoveryStats').innerHTML=metrics.map(([k,v])=>'<div>'+k+'<b>'+v+'</b></div>').join('')
  text('recoveryHere',tr('到当前上限','Phase limit'))
  text('recoveryAll',tr('到共同上限','Shared limit'))
  text('recoveryWorst',tr('最紧相位 ','Tightest ')+(missed===PHASES?'—':firstLimitingPhase))
  el('recoveryHere').disabled=phaseMax<0
  el('recoveryAll').disabled=allMax<0
  el('recoveryWorst').disabled=missed===PHASES
  const detail=[]
  if(tripTick!==null)detail.push(tr('报警 #','Trip #')+tripTick+' → '+
    (selected?tr('切断 #','Cut #'):tr('计划 #','Due #'))+dueTick+' ('+us(dueTick)+')')
  if(selected){
    detail.push('M = '+selected.startMargin.toExponential(4))
    detail.push(tr(...recoveryMethods[selected.kind])+' · '+us(selected.until))
  }else if(run.hitUs!==null)detail.push(tr('触限 ','Stop ')+fmt(run.hitUs,4)+' µs')
  else detail.push(tr('观察窗内未触限','Clear through the window'))
  text('recoveryDetail',detail.join('\n'))
  const replay=CUT_DELAYS.includes(delay)
  el('recoveryReplay').disabled=!replay
  text('recoveryReplayHint',replay?'':tr('21 区可回放的延迟为 ','Section 21 supports delays ')+CUT_DELAYS.join(' / '))
  text('recoveryRanges',recoveryRules[rule].rows[phase].intervals.map(r=>recoverySpan(r)+' '+recoveryLegendName(r.key)).join('  ·  '))
  el('recoveryLegend').innerHTML=Object.entries(recoveryOutcomes).map(([k,[color]])=>
    '<span><i style="background:'+color+'"></i>'+recoveryLegendName(k)+'</span>').join('')
  const segments=recoveryIntervals(cells,c=>c.kind)
  el('recoveryMethods').innerHTML=Object.keys(counts).map(k=>'<div>'+tr(...recoveryMethods[k])+
    '<b>'+counts[k]+'</b><span>'+(segments.filter(r=>r.key===k).map(r=>'#'+recoverySpan(r)).join(' · ')||'—')+'</span></div>').join('')
  drawRecovery()
}
new IntersectionObserver(entries=>{
  recoveryVisible=entries.at(-1).isIntersecting
  if(recoveryVisible)renderRecovery()
},{rootMargin:'400px'}).observe(el('recovery'))
function drawRecovery(){
  const host=el('recoveryMap'),w=host.clientWidth
  if(!recoveryPoint||w<60)return
  const {phase,rule,delay}=recoveryPoint
  const left=26,end=w-12,top=9,h=7
  const n=recoveryZoom?128:512,start=recoveryZoom?Math.min(384,Math.max(0,delay-64)):0
  const step=(end-left)/n,x=i=>left+(i-start)*step,y=i=>top+i*h
  recoveryBounds={step,left,top,start,n,h}
  text('recoveryZoom',recoveryZoom?tr('看全部','Show all'):tr('放大','Zoom in'))
  const parts=[]
  const label=(a,b,t,align='middle',fill='#d9e9ef')=>parts.push('<text x="'+a+'" y="'+b+
    '" fill="'+fill+'" text-anchor="'+align+'" font-size="11">'+t+'</text>')
  for(const row of recoveryRules[rule].rows){
    for(const {first,last,key} of row.intervals){
      const lo=Math.max(first,start),hi=Math.min(last+1,start+n)
      if(lo>=hi)continue
      parts.push('<rect x="'+x(lo)+'" y="'+y(row.phase)+'" width="'+(hi-lo)*step+
        '" height="'+(h-0.6)+'" fill="'+recoveryOutcomes[key][0]+'"/>')
    }
  }
  for(let i=0;i<=4;i++){
    const d=start+Math.min(n-1,i*n/4)
    label(x(d+0.5),y(32)+17,d)
    if(i>0&&i<4)parts.push('<path d="M'+x(d)+' '+top+'V'+y(32)+'" stroke="#fff" opacity=".25"/>')
  }
  for(const i of [0,4,8,12,16,20,24,28,31]){
    if(i!==phase&&Math.abs(i-phase)<2)continue
    if(i!==phase)label(left-6,y(i)+7,i,'end')
  }
  label(left-6,y(phase)+7,phase,'end','#fff3a2')
  const cx=x(delay+0.5),cy=y(phase)+h/2
  parts.push('<rect x="'+left+'" y="'+(y(phase)-0.5)+'" width="'+(end-left)+'" height="'+h+'" fill="none" stroke="#fff3a2"/>',
    '<path d="M'+cx+' '+top+'V'+y(32)+'" stroke="white" stroke-dasharray="3 2"/>',
    '<circle cx="'+cx+'" cy="'+cy+'" r="4" fill="#0c2b3b" stroke="#fff3a2" stroke-width="2"/>')
  host.innerHTML='<svg width="'+w+'" height="'+(y(32)+22)+'" aria-hidden="true">'+parts.join('')+'</svg>'
  host.setAttribute('aria-label',[el('recoveryVerdict').textContent,el('recoveryTime').textContent,el('recoveryRanges').textContent].join(' · '))
}
el('recoveryMap').onclick=e=>{
  const box=e.currentTarget.getBoundingClientRect()
  const {step,left,top,start,n,h}=recoveryBounds
  const delay=start+Math.floor((e.clientX-box.left-left)/step),phase=Math.floor((e.clientY-box.top-top)/h)
  if(delay>=start&&delay<start+n&&phase>=0&&phase<PHASES)selectRecovery({phase,delay})
}
new ResizeObserver(drawRecovery).observe(el('recoveryMap'))

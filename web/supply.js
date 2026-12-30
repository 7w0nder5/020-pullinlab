Object.assign(strings,{
  supplyLabel:['21 / 机电耦合 · 驱动与泄放','21 / Coupled dynamics · Drive and drain'],
  supplyTitle:['电源内阻、充电速度与断电时刻','Source resistance, charging rate and cutoff'],
  supplyIntro:['选「断后触限」，把源端时间常数从 4 格增到 8 格。两次都在第 352 格切换，对照此刻的位移和速度。再选「电流回流」，检查极板回弹时端电压是否超过电源电压。','Choose Residual stop and increase the source time constant from 4 to 8 ticks. Both runs switch at tick 352. Compare the plate position and speed at that instant. Select Return current and check whether the terminal voltage rises above the supply during rebound.'],
  supplyExport:['双轨迹 CSV','Both traces CSV'],supplySource:['电源 Rₛ C₀','Source Rₛ C₀'],supplyDrain:['放电 R𝒹 C₀','Drain R𝒹 C₀'],
  supplyShunt:['端口并联电容','Terminal shunt'],supplyRule:['阈值 / 连续点数','Threshold / N'],supplyLag:['执行延迟','Actuation delay'],
  supplyPhase:['采样偏移','Offset'],supplyTrace:['位移与端电压','Travel and terminal voltage'],
  supplyTrip:['首次报警','First trip'],supplyCut:['切断时刻','At cut'],supplyReverse:['最大回流','Peak return'],
  supplyLedger:['游标处的能量 / pJ','Energy at cursor / pJ'],
  supplyCompare:['只改变电源内阻 · 峰值位移对照','Change source resistance alone · Peak travel'],
  supplyScope:['每格为 T₀ / 512。沿用 01 区的器件与 04 区选择的驱动波形。本区单独设置采样与断电，位移读出固定为 25% 寄生和 f₀ 低通。端口并联电容始终参与充放电。正电流流入端口，切断瞬间显示放电侧电流。未触限只表示 12 周期内未达到 80% 间隙。','One tick is T₀ / 512. Device settings come from 01 and waveform from 04. This lab has its own sampling and cutoff controls. The separate displacement sensor uses 25% parasitics and an f₀ pole. The terminal shunt participates throughout. Positive current enters the terminal. At switch-off the cursor reports drain current. A clear trace stays below 80% travel for the 12-cycle window.']
})
const supplyNames={
  residual:['断后触限','Residual stop'],safe:['避免触限','Stop avoided'],
  returnFlow:['电流回流','Return current'],slow:['慢充电','Slow charge']
}
let supplyState=supplySettings(SUPPLY_DEFAULT),supplyVisible=false,supplyKey=null,supplyResult
let supplySweepKey,supplyRows,supplyIndex=0,supplyReverseIndex=null,supplyZoom=true,supplyWindow
const supplyOptions=[
  ['supplySource','sourceTicks',RC_TICKS],['supplyDrain','drainTicks',RC_TICKS],
  ['supplyShunt','shuntPct',SHUNT_PCT],['supplyRule','rule',NOISE_RULES.map((_,i)=>i)],
  ['supplyLag','delay',CUT_DELAYS],['supplyPhase','phase',Array.from({length:PHASES},(_,i)=>i)]]
for(const [id,key,values] of supplyOptions){
  const control=el(id)
  for(const n of values)control.add(new Option('',String(n)))
  control.oninput=()=>{
    supplyState=supplySettings({...supplyState,[key]:+control.value})
    renderSupply(true)
  }
}
for(const name of Object.keys(SUPPLY_CASES)){
  const b=document.createElement('button')
  b.dataset.example=name
  b.onclick=()=>{
    const {config,supply,drive}=supplyCase(name)
    supplyState=supply
    supplyKey=null
    loadProbe({config,drive,phase:supply.phase,front:FRONTS[3]})
    renderSupply(true)
  }
  el('supplyExamples').append(b)
}
el('supplyExport').onclick=()=>{
  renderSupply(true)
  save('supply.csv',supplyCsv(supplyResult),'text/csv')
}
function renderSupply(force=false){
  if(!supplyVisible&&!force)return
  const {config,drive:wave}=probeData(),settings=supplyState
  const key=JSON.stringify([config,wave,settings])
  if(key!==supplyKey){
    supplyResult=supplyPair(config,wave,settings)
    const {points,cutTick,tripTick}=supplyResult.protect
    supplyReverseIndex=null
    for(let i=0;i<points.length;i++){
      const pt=points[i]
      if(pt.disconnected)break
      if(pt.currentNa<0&&(supplyReverseIndex===null||pt.currentNa<points[supplyReverseIndex].currentNa))
        supplyReverseIndex=i
    }
    supplyIndex=cutTick??supplyReverseIndex??tripTick??(points.length-1)
    supplyZoom=cutTick!==null
    supplyKey=key
  }
  const sweepKey=JSON.stringify([config,wave,{...settings,sourceTicks:0}])
  if(sweepKey!==supplySweepKey){
    supplyRows=supplySweep(config,wave,settings)
    supplySweepKey=sweepKey
  }
  const {sustain:a,protect:b}=supplyResult,d=b.device
  const us=n=>n===null?'—':fmt(n,4)+' µs'
  const tickUs=n=>n===null?null:n*d.periodUs/CUT_RATE
  for(const [id,field] of supplyOptions){
    const control=el(id)
    for(const option of control.options){
      const n=+option.value
      option.textContent=field==='rule'?NOISE_RULES[n].join(' / '):
        field==='shuntPct'?n+'% C₀':field==='phase'?n+'/32':n+' · '+Number(fmt(tickUs(n),5))+' µs'
    }
    control.value=settings[field]
  }
  el('supplyExamples').setAttribute('aria-label',tr('驱动实例','Drive examples'))
  for(const button of el('supplyExamples').children){
    const name=button.dataset.example
    button.textContent=tr(...supplyNames[name])
    const item=supplyCase(name)
    button.setAttribute('aria-pressed',String(wave===item.drive&&
      Object.keys(item.config).every(k=>k==='holdSamples'||config[k]===item.config[k])&&
      Object.keys(settings).every(k=>settings[k]===item.supply[k])))
  }
  text('supplySetup',[tr(...names[wave]),config.voltagePct+'% Vπ','ζ '+fmt(d.zeta,3),
    d.frequencyKHz+' kHz','Rₛ '+fmt(b.sourceMohm,3)+' MΩ','R𝒹 '+fmt(b.drainMohm,3)+' MΩ'].join(' · '))
  const verdict=b.cutTick===null?
    b.tripTick===null?(a.hitUs===null?tr('未报警，未触限','No trip or stop'):tr('未报警，已触限','Stop without a trip')):
    a.hitUs===null?tr('切断指令超出观察窗','Cut beyond the window'):tr('指令晚于触限','Command too late'):
    b.hitUs!==null?(a.hitUs===null?tr('仅切换后触限','Stop only with switching'):tr('切断后仍触限','Stop after switch-off')):
    a.hitUs===null?tr('两条轨迹均未触限','Both paths stay clear'):tr('切断避免了触限','Switching averts the stop')
  text('supplyVerdict',verdict)
  const metrics=[
    [tr('报警','Trip'),us(tickUs(b.tripTick))],[tr('切换','Switch'),us(tickUs(b.cutTick))],
    [tr('持续驱动触限','Sustained stop'),us(a.hitUs)],[tr('保护轨迹触限','Protected stop'),us(b.hitUs)]]
  el('supplyMetrics').innerHTML=metrics.map(([k,v])=>'<div><span>'+k+'</span><b>'+v+'</b></div>').join('')
  const pt=b.cutState
  text('supplyBreak',pt?tr('切换时 ','At cut ')+'#'+b.cutTick+' · '+fmt(100*pt.u,3)+'% g · '+
    fmt(pt.v*2*Math.PI*d.gapUm/d.periodUs,4)+' m/s · '+fmt(pt.terminalV,4)+' V':
    b.dueTick!==null?tr('计划切换 ','Scheduled ')+us(tickUs(b.dueTick)):
      tr('持续驱动峰值 ','Sustained peak ')+fmt(a.peak*100,3)+'% g')
  el('supplyTrip').disabled=b.tripTick===null
  el('supplyCut').disabled=b.cutTick===null
  el('supplyReverse').disabled=supplyReverseIndex===null
  el('supplyZoom').hidden=b.cutTick===null
  el('supplyCursor').setAttribute('aria-label',tr('保护轨迹时间','Time on protected trace'))
  const host=el('supplyMatrix')
  host.setAttribute('aria-label',tr(...strings.supplyCompare))
  if(!host.childElementCount)for(const row of supplyRows){
    const button=document.createElement('button')
    button.onclick=()=>{
      supplyState={...supplyState,sourceTicks:row.sourceTicks}
      renderSupply(true)
      button.focus({preventScroll:true})
    }
    host.append(button)
  }
  for(const [i,r] of supplyRows.entries()){
    const button=host.children[i],tag=r.sourceTicks+tr(' 格',' ticks')
    button.setAttribute('aria-pressed',String(r.sourceTicks===settings.sourceTicks))
    button.innerHTML='<b>'+tag+'</b>'+[
      [tr('持续','Drive'),r.sustainPeak,r.sustainHitUs],[tr('保护','Guard'),r.protectPeak,r.protectHitUs]
    ].map(([label,value,hit])=>'<span>'+label+' '+fmt(100*value,2)+'%</span><i><em class="'+
      (hit===null?'clear':'stop')+'" style="width:'+fmt(value/STOP*100,4)+'%"></em></i>').join('')
    button.title=fmt(r.sourceMohm,4)+' MΩ · '+tr('触限时间 ','Stops ')+us(r.sustainHitUs)+' / '+us(r.protectHitUs)
  }
  atlasArrow(host)
  drawSupply()
  renderRecovery()
}
new IntersectionObserver(entries=>{
  supplyVisible=entries.at(-1).isIntersecting
  if(supplyVisible)renderSupply()
},{rootMargin:'400px'}).observe(el('supply'))
function drawSupply(){
  if(!supplyResult)return
  const host=el('supplyPlot'),w=host.clientWidth
  if(!w)return
  const {sustain:a,protect:b}=supplyResult
  const {points,cutTick,device:d}=b
  const zoom=supplyZoom&&cutTick!==null
  const lead=zoom?Math.min(160,Math.max(32,2*(points.length-1-cutTick))):0
  const first=zoom?Math.max(0,cutTick-lead):0
  const last=zoom?Math.min(points.length-1,cutTick+380):points.length-1
  const t0=points[first].us,t1=points[last].us
  const x0=w<330?40:52,x1=w-12
  const X=t=>x0+(x1-x0)*(t-t0)/(t1-t0)
  const low=Math.min(...points.slice(first,last+1).map(p=>p.u),...a.points.slice(first,last+1).map(p=>p.u))
  const minTravel=zoom?Math.min(0.6,Math.floor(low*10)/10):Math.floor(Math.min(0,low)*5)/5
  const maxVoltage=Math.max(d.vpi*0.2,d.voltage,...points.map(p=>p.terminalV))
  const Y=u=>127-94*(u-minTravel)/(STOP-minTravel),V=v=>267-94*v/maxVoltage
  const parts=[]
  const label=(x,y,s,color='#cadfe6',align='start')=>parts.push('<text x="'+x+'" y="'+y+'" fill="'+color+'" text-anchor="'+align+'" font-size="11">'+s+'</text>')
  label(0,15,tr('保护 · 位移','Guard · travel'),MINT)
  label(x1,15,tr('持续驱动 ┄','Drive ┄'),'white','end')
  label(0,155,tr('端电压 / V','Terminal / V'),ORANGE)
  label(x1,155,tr('指令 ┄','Command ┄'),'white','end')
  for(const [y,s] of [[Y(STOP),'80%'],[Y(minTravel),Math.round(100*minTravel)+'%'],[V(maxVoltage),Number(fmt(maxVoltage,maxVoltage<1?3:2))],[V(0),0]]){
    parts.push('<path d="M'+x0+' '+y+' H'+x1+'" stroke="#47616f" stroke-dasharray="3 3"/>')
    label(x0-5,y+4,s,undefined,'end')
  }
  if(cutTick!==null){
    const x=X(points[cutTick].us)
    parts.push('<path d="M'+x+' 27 H'+x1+' V131 H'+x+'Z M'+x+' 169 H'+x1+' V270 H'+x+'Z" fill="#423754" opacity=".45"/>',
      '<path d="M'+x+' 25 V131 M'+x+' 169 V270" stroke="#d7a9fc" stroke-width="1.5" stroke-dasharray="2 2"/>')
  }
  function line(data,field,toY,color,dashed=false){
    const step=Math.max(1,Math.floor((last-first)/(w*2)))
    let path=''
    for(let i=first;i<data.length;i++){
      const p=data[i]
      if(p.us>t1)break
      if(i!==first&&i!==last&&i!==cutTick&&i!==data.length-1&&i%step)continue
      path+=(path?'L':'M')+fmt(X(p.us))+','+fmt(toY(p[field]))
    }
    if(path)parts.push('<path d="'+path+'" stroke="'+color+'" stroke-width="'+(dashed?1.5:2.3)+'" fill="none"'+(dashed?' stroke-dasharray="5 4"':'')+'/>')
  }
  line(points,'u',Y,MINT)
  line(a.points,'u',Y,'#f3f8fc',true)
  line(points,'terminalV',V,ORANGE)
  line(points,'commandV',V,'#f3f8fc',true)
  const ticks=Math.max(1,Math.min(6,Math.floor((x1-x0)/78)))
  for(let i=0;i<=ticks;i++){
    const t=t0+(t1-t0)*i/ticks
    label(X(t),290,Number(fmt(t,3))+(i===ticks?' µs':''),undefined,i===0?'start':i===ticks?'end':'middle')
  }
  parts.push('<g id="supplyPointer"><path d="M0 25V131 M0 169V270" stroke="white"/><circle id="supplyU" r="4.5" fill="'+MINT+'" stroke="#fff"/><circle id="supplyV" r="4.5" fill="'+ORANGE+'" stroke="#fff"/></g>')
  host.innerHTML='<svg aria-hidden="true" viewBox="0 0 '+w+' 298" width="100%" height="298">'+parts.join('')+'</svg>'
  host.setAttribute('aria-label',el('supplyVerdict').textContent+' · '+el('supplyBreak').textContent)
  text('supplyZoom',zoom?tr('全程','Full trace'):tr('开关附近','Near cut'))
  el('supplyCursor').min=first
  el('supplyCursor').max=last
  supplyWindow={first,last,X,Y,V,x0,x1,t0,t1}
  readSupply(Math.max(first,Math.min(last,supplyIndex)))
}
function readSupply(i){
  const b=supplyResult.protect,p=b.points[i],d=b.device
  const {X,Y,V}=supplyWindow
  supplyIndex=i
  el('supplyPointer').setAttribute('transform','translate('+X(p.us)+' 0)')
  el('supplyU').setAttribute('cy',Y(p.u))
  el('supplyV').setAttribute('cy',V(p.terminalV))
  el('supplyCursor').value=i
  el('supplyCursor').setAttribute('aria-valuetext',fmt(p.us,5)+' µs')
  const clock=b.samples.find(s=>s.tick===p.tick)
  const source=p.disconnected?tr('放电','Drain'):tr('接通','Drive')
  const fields=[source+' · '+fmt(p.us,5)+' µs',fmt(100*p.u,3)+'% g',fmt(p.terminalV,4)+' V',
    fmt(p.currentNa,3)+' nA',fmt(p.chargeFc,3)+' fC',tr('采样码 ','Code ')+(clock?clock.code:'—')]
  el('supplyRead').innerHTML=fields.map(s=>'<span>'+s+'</span>').join('')
  const data=[
    [tr('电源净功','Net source work'),p.work],[tr('动能与弹性势能','Kinetic + spring'),p.kinetic+p.spring],
    [tr('电场储能','Field energy'),p.electric],[tr('内阻发热','Source heat'),p.driveHeat],
    [tr('泄放发热','Drain heat'),p.drainHeat],[tr('阻尼耗散','Damping'),p.loss]]
  el('supplyEnergy').innerHTML=data.map(([key,n])=>'<dt>'+key+'</dt><dd>'+fmt(n*d.energyPJ,6)+'</dd>').join('')
  text('supplyBalance',tr('最大能量残差 / (k g²)　','Max residual / (k g²)　')+b.maxBalance.toExponential(2))
}
function supplySeek(i){
  if(i===null)return
  if(i<supplyWindow.first||i>supplyWindow.last){
    supplyZoom=false
    supplyIndex=i
    drawSupply()
  }else readSupply(i)
}
el('supplyZoom').onclick=()=>{supplyZoom=!supplyZoom;drawSupply()}
el('supplyTrip').onclick=()=>supplySeek(supplyResult.protect.tripTick)
el('supplyCut').onclick=()=>supplySeek(supplyResult.protect.cutTick)
el('supplyReverse').onclick=()=>supplySeek(supplyReverseIndex)
el('supplyCursor').oninput=()=>readSupply(+el('supplyCursor').value)
el('supplyPlot').onclick=event=>{
  const box=el('supplyPlot').getBoundingClientRect()
  const {t0,t1,x0,x1,first,last}=supplyWindow
  const f=Math.min(1,Math.max(0,(event.clientX-box.left-x0)/(x1-x0)))
  const b=supplyResult.protect
  const time=t0+f*(t1-t0)
  const index=Math.max(first,Math.min(last,Math.round(time*CUT_RATE/b.device.periodUs)))
  readSupply(Math.abs(b.points[last].us-time)<Math.abs(b.points[index].us-time)?last:index)
}
new ResizeObserver(drawSupply).observe(el('supplyPlot'))

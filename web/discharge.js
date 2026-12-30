Object.assign(strings,{
  rcLabel:['10 / 有限放电','10 / Resistive discharge'],
  rcTitle:['放电电阻对剩余电荷和位移的影响','Residual charge and travel by drain resistance'],
  rcIntro:['沿用第 09 区的报警和断电时刻。断开电源后，在极板两端接入电阻。电容随极板运动而改变。对比两条位移曲线，一条按电压瞬间归零计算，另一条按电阻放电计算。','Use the trip and switch-off times from section 09. After the source disconnects, a resistor discharges the plates as their motion changes the capacitance. Compare the resulting displacement with the ideal case where voltage drops to zero instantly.'],
  rcExport:['放电过程 CSV','Discharge CSV'],rcTime:['R C₀ 时间尺度','R C₀ time scale'],
  rcShunt:['驱动端并联电容','Actuator shunt capacitance'],rcExample:['载入残余电荷案例','Load stored-charge example'],
  rcBack:['更改断电条件 ↗','Edit switch-off in 09 ↗'],
  rcLedger:['游标处的能量分配','Energy at the cursor'],
  rcGroup:['检验组 · 理想断电能避免的 3,228 次触限','Holdout · 3,228 stops avoided with an ideal cut'],
  rcStudy:['固定 100 kHz、1504 码、N = 1，延迟 0.625 µs。每格显示改用电阻后重新触限的序列数。选择一格可改变上方电阻，回放按钮会载入该格的第一例。','At 100 kHz, threshold 1504, N = 1 and 0.625 µs delay, each tile counts stops that return with a resistor. Select a tile to set the time scale above. Replay loads its first such case.'],
  rcReplay:['回放本格首例','Replay first case'],
  rcLimit:['R C₀ 以静止极板电容计算。并联电容只改变驱动端储能和放电过程，与读出端的寄生设置分开。模型不含开关电感、漏电和电阻温漂。','R C₀ uses the rest capacitance. The shunt stores charge at the actuator and is independent of readout parasitics. Switch inductance, leakage and resistor temperature effects are omitted.']
})
const rcParts=[
  ['kinetic','#16678a','动能','Kinetic'],['spring','#218677','弹簧势能','Spring'],
  ['electric','#885fac','电场能','Electric field'],['damping','#72818c','阻尼耗散','Damping'],
  ['resistor','#c56c37','电阻发热','Resistor heat']
]
let rcState={...DEFAULT_DISCHARGE},rcRun,rcKey,rcFocus=true,rcVisible,rcIndex
for(const ticks of RC_TICKS)el('rcTicks').add(new Option('',String(ticks)))
for(const pct of SHUNT_PCT)el('rcShunt').add(new Option(pct+'% C₀',String(pct)))
for(const id of ['rcTicks','rcShunt'])el(id).oninput=()=>{
  rcState=dischargeSettings({rcTicks:+el('rcTicks').value,shuntPct:+el('rcShunt').value})
  renderDischarge()
}
function rcRows(){return RC_DATA.rows[SHUNT_PCT.indexOf(rcState.shuntPct)]}
function replayDischarge(){
  const {drive,phase,dampingMilli,voltagePct}=rcRows()[RC_TICKS.indexOf(rcState.rcTicks)].examples.lost
  cutState={rule:RC_DATA.rule,delay:RC_DATA.delay}
  rcFocus=true
  rcKey=null
  loadProbe({config:{...DEFAULTS,dampingMilli,voltagePct,holdSamples:1},phase,drive,front:FRONTS[3]})
  jumpLab('discharge')
}
el('rcExample').onclick=()=>{rcState={...DEFAULT_DISCHARGE};replayDischarge()}
el('rcBack').onclick=()=>jumpLab('cutoff')
el('rcReplay').onclick=replayDischarge
el('rcExport').onclick=()=>save('discharge.csv',dischargeCsv(cutMotion,cutFrame.trial,rcState),'text/csv')
el('rcZoom').onclick=()=>{rcFocus=!rcFocus;rcIndex=null;drawDischarge()}
el('rcCursor').oninput=()=>rcRead(+el('rcCursor').value)
el('rcScope').onclick=e=>{
  if(!rcVisible)return
  const {left,width}=el('rcScope').getBoundingClientRect()
  const fraction=Math.max(0,Math.min(1,(e.clientX-left-38)/(width-48)))
  const time=rcRun.initial.cutUs+rcVisible.duration*fraction
  let lo=0,hi=rcVisible.last
  while(lo<hi){
    const m=(lo+hi)>>1
    if(rcRun.points[m].us<time)lo=m+1
    else hi=m
  }
  if(lo>0 && time-rcRun.points[lo-1].us<rcRun.points[lo].us-time)lo--
  rcRead(lo)
}
function renderDischarge(){
  const {d}=cutMotion,{trial}=cutFrame
  const {rule,delay}=cutState
  const {rcTicks,shuntPct}=rcState
  const {phase}=probeData()
  const label=ticks=>Number(fmt(ticks*d.periodUs/CUT_RATE,6))+' µs'
  const key=JSON.stringify([designMotionKey,phase,rule,delay,rcTicks,shuntPct])
  if(key!==rcKey){
    rcRun=discharge(cutMotion,trial,rcState)
    rcKey=key
    rcIndex=null
  }
  for(const opt of el('rcTicks').options)opt.textContent=label(+opt.value)+' · '+opt.value+'/512 T₀'
  el('rcTicks').value=rcTicks
  el('rcShunt').value=shuntPct
  const [code,n]=NOISE_RULES[rule]
  const {initial,hitUs,peak}=rcRun
  text('rcSetup',[el('cutSetup').textContent,code+' / N '+n,tr('延迟 ','Delay ')+label(delay),
    'R = '+Number(fmt((rcTicks*d.periodUs/CUT_RATE)*1000/d.c0fF,5))+' MΩ'].join(' · '))
  el('rcLive').hidden=!initial
  el('rcExport').disabled=!initial
  text('rcEmpty',initial?'':tr('观察期内没有执行断电。载入残余电荷案例，或在第 09 区调整阈值和延迟。','No cut occurred in the window. Load the stored-charge example or adjust the rule and delay in 09.'))
  if(initial){
    const result=(t,max)=>t===null?tr('峰值 ','peak ')+fmt(max*100,2)+'%':tr('触限于 ','stop at ')+fmt(t,4)+' µs'
    text('rcOutcome',tr('电阻放电 · ','Resistor · ')+result(hitUs,peak))
    text('rcResult',tr('断电时刻 ','Switch-off at ')+fmt(initial.cutUs,4)+' µs · '+
      tr('理想断电','Ideal cut')+' '+result(trial.hitUs,trial.coastPeak)+' · '+
      tr('电阻放电','Resistor')+' '+result(hitUs,peak))
    drawDischarge()
  }else rcVisible=null
  const table=el('rcTable')
  if(!table.childElementCount)for(const ticks of RC_TICKS){
    const button=document.createElement('button')
    button.onclick=()=>{rcState.rcTicks=ticks;renderDischarge()}
    table.append(button)
  }
  rcRows().forEach(({rcTicks:t,lost},i)=>{
    const b=table.children[i]
    b.setAttribute('aria-pressed',String(t===rcTicks))
    b.innerHTML=Number(fmt(t*10/CUT_RATE,6))+' µs<i><em style="width:'+lost/3228*100+'%"></em></i><b>'+lost+'</b>'
  })
  const row=rcRows()[RC_TICKS.indexOf(rcTicks)]
  text('rcDetail',shuntPct+'% C₀ · '+tr('重新触限 ','Stops returning ')+row.lost+
    ' / 3228 ('+fmt(100*row.lost/3228,2)+'%) · '+tr('仍能避免 ','Still avoided ')+row.stillAvoided)
  el('rcReplay').disabled=!row.lost
}

function drawDischarge(){
  if(!rcRun?.initial)return
  const {points,initial}=rcRun
  const {trial}=cutFrame
  const {d}=cutMotion
  const host=el('rcScope'),w=Math.max(200,host.clientWidth)
  const start=initial.cutUs
  const limit=rcFocus?start+d.periodUs*.35:Infinity
  let last=points.length-1
  while(last>0 && points[last].us>limit)last--
  const duration=points[last].us-start
  const X=t=>38+(w-48)*(t-start)/(duration||1)
  rcVisible={last,duration,X}
  el('rcZoom').hidden=points.at(-1).us-start<=d.periodUs*.35
  text('rcZoom',rcFocus?tr('看全程','Full trace'):tr('看开关附近','Near cut'))
  const ideal=freeMotion(initial.u,initial.v,d.zeta)
  const travel=[],voltage=[],instant=[]
  let bottom=0,top=0.8,high=1
  for(let i=0;i<=last;i++){
    const pt=points[i]
    const t=pt.us
    const x=X(t)
    travel.push([x,pt.u])
    voltage.push([x,pt.voltageV])
    high=Math.max(high,pt.voltageV)
    bottom=Math.min(bottom,pt.u)
    if(trial.hitUs===null||t<trial.hitUs){
      const u=ideal.state((t-start)*2*Math.PI/d.periodUs).u
      instant.push([x,u])
      bottom=Math.min(bottom,u)
    }
  }
  if(trial.hitUs!==null&&trial.hitUs<=points[last].us)instant.push([X(trial.hitUs),STOP])
  bottom=Math.floor(bottom*5)/5
  const Y=u=>120-90*(u-bottom)/(top-bottom)
  const V=v=>225-62*v/high
  const parts=[]
  const label=(x,y,s,color='#ccdee5',anchor='start')=>parts.push('<text font-size="11" x="'+x+'" y="'+y+'" text-anchor="'+anchor+'" fill="'+color+'">'+s+'</text>')
  label(38,12,tr('电阻放电','Resistor'),'#51e3cf')
  label(w-10,12,tr('理想断电 ┄','Ideal cut ┄'),'#fff','end')
  label(38,148,tr('极板电压 / V','Plate voltage / V'),'#ffb470')
  label(w-10,148,tr('时刻 / µs','Time / µs'),'#ccdee5','end')
  for(const [y,s] of [[Y(top),'80%'],[Y(bottom),Math.round(bottom*100)+'%'],[V(high),fmt(high,1)],[V(0),0]]){
    parts.push('<path d="M38 '+y+'H'+(w-10)+'" stroke="#426170" stroke-dasharray="3 3"/>')
    label(32,y+4,s,undefined,'end')
  }
  const line=(series,fn,color,dash='none')=>{
    const stride=Math.max(1,Math.floor(series.length/(2*w)))
    const wire=series.filter((_,i)=>!(i%stride)||i===series.length-1)
      .map(([x,v])=>fmt(x,2)+','+fmt(fn(v),2)).join(' ')
    parts.push('<polyline points="'+wire+'" fill="none" stroke="'+color+'" stroke-width="2" stroke-dasharray="'+dash+'"/>')
  }
  line(instant,Y,'#fff','5 4')
  line(travel,Y,'#51e3cf')
  line(voltage,V,'#ffb470')
  const count=!duration?0:w<370?2:4
  for(let i=0;i<=count;i++){
    const us=start+duration*i/(count||1)
    label(X(us),246,Number(fmt(us,3)),undefined,i===0?'start':i===count?'end':'middle')
  }
  parts.push('<g id="rcPointer"><path d="M0 22V125 M0 156V226" stroke="#cfb1f5" stroke-width="1.5"/><circle id="rcU" r="4" fill="#51e3cf"/><circle id="rcV" r="4" fill="#ffb470"/></g>')
  host.innerHTML='<svg aria-hidden="true" width="100%" height="252" viewBox="0 0 '+w+' 252">'+parts.join('')+'</svg>'
  host.setAttribute('aria-label',el('rcResult').textContent)
  rcVisible.Y=Y
  rcVisible.V=V
  el('rcCursor').max=last
  el('rcCursor').setAttribute('aria-label',tr('放电游标','Discharge cursor'))
  rcRead(Math.min(last,rcIndex??last))
}

function rcRead(i){
  if(!rcVisible)return
  const pt=rcRun.points[i],scale=cutMotion.d.energyPJ
  const {X,Y,V}=rcVisible
  rcIndex=i
  el('rcCursor').value=i
  el('rcPointer').setAttribute('transform','translate('+X(pt.us)+' 0)')
  el('rcU').setAttribute('cy',Y(pt.u))
  el('rcV').setAttribute('cy',V(pt.voltageV))
  const values=[fmt(pt.us,4)+' µs',fmt(pt.u*100,2)+'% g',fmt(pt.voltageV,4)+' V',fmt(pt.chargeFc,2)+' fC']
  el('rcReadings').innerHTML=values.map(s=>'<span>'+s+'</span>').join('')
  el('rcCursor').setAttribute('aria-valuetext',values.join(' · '))
  el('rcBalance').innerHTML=rcParts.map(([k,color])=>'<i style="background:'+color+';width:'+100*pt[k]/(rcRun.initial.energy||1)+'%"></i>').join('')
  el('rcEnergy').innerHTML=rcParts.map(([k,color,zh,en])=>'<dt><i style="background:'+color+'"></i>'+tr(zh,en)+'</dt><dd>'+fmt(pt[k]*scale,5)+' pJ</dd>').join('')
  text('rcResidual',tr('断开时总能量 ','Initial energy ')+fmt(rcRun.initial.energy*scale,5)+' pJ · '+
    tr('记录点最大能量差 ','Max. sampled imbalance ')+(rcRun.worstBalance*scale).toExponential(2)+' pJ')
}
new ResizeObserver(drawDischarge).observe(el('rcScope'))

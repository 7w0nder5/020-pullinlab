Object.assign(strings,{
  cutLabel:['09 / 延迟断电','09 / Delayed switch-off'],
  cutTitle:['断电后的惯性行程','Residual travel after switch-off'],
  cutIntro:['在第 04 区的同一条运动轨迹上比较持续驱动与首次报警后断电。固定 25% 寄生、截止频率 f₀，不叠加码误差。断电前两条曲线完全重合。','Use the trajectory and sampling phase from section 04. Compare sustained drive with ideal switch-off after the first trip. The traces coincide until the switch opens. Both use 25% parasitic capacitance, cutoff f₀ and zero code error.'],
  cutDelay:['报警至断电延迟','Trip to switch-off'],cutExample:['载入惯性触限案例','Load inertia example'],
  cutExport:['轨迹对照 CSV','Paths CSV'],cutGroup:['检验组 · 4,512 个原本会触限的序列','Holdout · 4,512 sequences reaching the stop under continued drive'],
  cutCompare:['选一档延迟，查看未报警、来不及断电及断电后仍触限的数量。时间按固定的 100 kHz 器件列出。点下方分类可回放第一条对应序列。','Select a delay to inspect missing trips, commands that arrive too late and stops after switch-off. Times use the fixed 100 kHz device. Select a category below to replay its first example.'],
  cutLimits:['模型假设断电后电压瞬间归零，位移和速度保持连续。到达 80% 间隙即终止，最多观察 12 个固有周期。未包含开关过渡、残留电荷、反弹和实际控制器延迟分布。','Voltage falls instantly to zero at the cut. Position and velocity are continuous. Motion ends at 80% travel or twelve periods. Switch transients, residual charge, rebound and measured controller latency are outside the model.']
})
const cutNames={
  noAlarm:['触限前没有报警','No trip before stop'],lateCommand:['未及时断电','Command too late'],
  coastHit:['断电后仍触限','Stop after switch-off'],averted:['避免触限','Stop avoided'],
  quiet:['未报警，未触限','No trip or stop'],pending:['观察结束前未断电','Cut beyond window'],
  unneeded:['原本未触限，已断电','Cut on a no-stop trace'],induced:['仅断电轨迹触限','Stop only after cut']
}
let cutState={...DEFAULT_CUTOFF},cutMotion,cutMotionKey,cutFrame,cutFocus=true
for(const [i,[threshold,n]] of NOISE_RULES.entries())el('cutRule').add(new Option(threshold+' / N '+n,String(i)))
for(const delay of CUT_DELAYS)el('cutDelay').add(new Option('',String(delay)))
for(const name of ['cutRule','cutDelay'])el(name).oninput=()=>{
  cutState=cutoffSettings({rule:+el('cutRule').value,delay:+el('cutDelay').value})
  renderCutoff()
}
function loadCutCase(source){
  const {drive,voltagePct,dampingMilli,phase}=source
  const holdSamples=NOISE_RULES[cutState.rule][1]
  loadProbe({config:{...DEFAULTS,voltagePct,dampingMilli,holdSamples},drive,phase,front:FRONTS[3]})
  jumpLab('cutoff')
}
el('cutExample').onclick=()=>{
  cutState={...DEFAULT_CUTOFF}
  cutFocus=true
  loadCutCase(CUT_DATA.rows[0][CUT_DELAYS.indexOf(cutState.delay)].examples.coastHit)
}
el('cutExport').onclick=()=>save('cutoff.csv',cutoffCsv(cutMotion,cutFrame.trial),'text/csv')
el('cutZoom').onclick=()=>{cutFocus=!cutFocus;drawCutoff()}

function renderCutoff(){
  const {config,drive:wave,phase}=probeData()
  const {rule,delay}=cutState
  if(cutMotionKey!==designMotionKey){
    cutMotion=cutoffMotion(config,wave)
    cutMotionKey=designMotionKey
  }
  const {open,d}=cutMotion
  const series=designMeasure(FRONTS[3],NOISE_RULES[rule][1])
  const trial=cutMotion.evaluate(cutoffAlarm(series,phase,rule),delay)
  cutFrame={trial,...cutoffPoints(cutMotion,trial)}
  el('cutRule').value=rule
  el('cutDelay').value=delay
  for(const option of el('cutDelay').options)
    option.textContent=Number(fmt(+option.value*d.periodUs/CUT_RATE,5))+' µs · '+option.value+'/512 T₀'
  text('cutSetup',[tr(...names[wave]),config.voltagePct+'% Vπ','ζ '+fmt(d.zeta,3),phase+'/32'].join(' · '))
  text('cutOutcome',tr(...cutNames[trial.outcome]))
  const time=us=>us===null?'—':fmt(us,4)+' µs'
  const events=[
    [tr('首次报警','First trip'),time(trial.alarmUs)],
    [tr('计划断电','Scheduled cut'),time(trial.commandUs)],
    [tr('实际断电','Applied cut'),time(trial.cutUs)],
    [tr('持续驱动触限','Stop under drive'),time(open.hitUs)],
    [tr('采用断电策略后触限','Stop with policy'),time(trial.hitUs)]
  ]
  if(trial.cutUs!==null)events.push([tr('断电后最大位移','Peak after cut'),fmt(trial.coastPeak*100,3)+'% g'])
  el('cutEvents').innerHTML=events.map(([k,v])=>'<dt>'+k+'</dt><dd>'+v+'</dd>').join('')
  text('cutExplanation',trial.cutUs===null?
    tr('停止观察前没有执行断电，两条轨迹相同。','The cut did not occur during observation. Both paths coincide.'):
    tr('断电一刻，位移为间隙的 '+fmt(trial.u*100,2)+'%，速度为 ','At switch-off, travel is '+fmt(trial.u*100,2)+'% of the gap and velocity is ')+
    fmt(trial.v*2*Math.PI*d.gapUm/d.periodUs,4)+' m/s'+tr('。此后只有弹簧力和黏性阻尼。','. Only spring force and viscous damping remain.'))
  el('cutLegend').innerHTML=[tr('持续驱动','Continued drive'),tr('断电策略','With switch-off'),tr('报警','Trip'),tr('断电','Cut')]
    .map(label=>'<span>'+label+'</span>').join('')
  drawCutoff()
  renderCutStats()
  if(!singleSection||currentSection==='discharge')renderDischarge()
}

function drawCutoff(){
  if(!cutFrame)return
  const {trial,original,controlled}=cutFrame
  const host=el('cutPlot'),w=Math.max(200,host.clientWidth),h=262
  const t=cutMotion.d.periodUs
  const zoom=cutFocus&&trial.alarmUs!==null
  el('cutZoom').disabled=trial.alarmUs===null
  text('cutZoom',zoom?tr('看全程','Full trace'):tr('报警附近','Near trip'))
  const last=Math.max(original.at(-1).us,controlled.at(-1).us)
  const begin=zoom?Math.max(0,trial.alarmUs-0.12*t):0
  const end=zoom?Math.min(last,(trial.cutUs??trial.alarmUs)+0.27*t):last
  const negative=controlled.some(p=>p.us>=begin&&p.us<=end&&p.u<-.005)
  const ymin=negative?-.86:-.01
  const X=s=>40+(w-54)*(s-begin)/(end-begin)
  const Y=u=>h-33-(h-56)*(u-ymin)/(.85-ymin)
  const parts=[]
  const label=(x,y,s,anchor='start')=>parts.push(`<text x="${x}" y="${y}" fill="#c7dce2" font-size="11" text-anchor="${anchor}">${s}</text>`)
  label(40,12,tr('位移 / 初始间隙','Travel / gap'))
  label(w-14,12,tr('时间 µs','Time µs'),'end')
  for(const u of (negative?[-.8,-.4,0,.4,.8]:[0,.2,.4,.6,.8])){
    label(34,Y(u)+4,Math.round(100*u)+'%','end')
    parts.push(`<path d="M40 ${Y(u)}H${w-14}" stroke="${u===STOP?'#bf8665':'#325162'}" stroke-dasharray="4 3"/>`)
  }
  const divisions=w<400?3:6
  for(let i=0;i<=divisions;i++){
    const us=begin+i*(end-begin)/divisions
    label(X(us),h-10,Number(fmt(us,2)),i===0?'start':i===divisions?'end':'middle')
  }
  for(const [us,color] of [[trial.alarmUs,'#d8bcff'],[trial.cutUs,'#ffb470']]){
    if(us!==null&&us>=begin&&us<=end)
      parts.push(`<path d="M${X(us)} 21V${h-33}" stroke="${color}" stroke-width="2" stroke-dasharray="4 3"/>`)
  }
  for(const [path,main] of [[original,false],[controlled,true]]){
    const visible=path.filter(p=>p.us>=begin&&p.us<=end)
    const lastPoint=visible.at(-1)
    if(!lastPoint)continue
    const stride=Math.max(1,Math.floor(visible.length/(2*w)))
    const points=visible.filter((p,i)=>!(i%stride)||p===lastPoint)
      .map(p=>fmt(X(p.us),2)+','+fmt(Y(p.u),2)).join(' ')
    const color=main?'#51e3cf':'#f1f7f7'
    parts.push(`<polyline points="${points}" fill="none" stroke="${color}" stroke-width="${main?2:3}" stroke-dasharray="${main?'none':'6 4'}"/>`)
    if(lastPoint.u===STOP)parts.push(`<circle cx="${X(lastPoint.us)}" cy="${Y(STOP)}" r="4" fill="${color}"/>`)
  }
  host.innerHTML=`<svg width="100%" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">${parts.join('')}</svg>`
  host.setAttribute('aria-label',el('cutOutcome').textContent+' · '+el('cutExplanation').textContent)
}

function renderCutStats(){
  const {rule,delay}=cutState
  const rows=CUT_DATA.rows[rule]
  const bars=el('cutBars')
  bars.setAttribute('aria-label',tr('延迟与避免触限的序列数','Delay and avoided stops'))
  if(!bars.childElementCount)for(const ticks of CUT_DELAYS){
    const b=document.createElement('button')
    b.onclick=()=>{cutState.delay=ticks;renderCutoff()}
    bars.append(b)
  }
  rows.forEach((r,i)=>{
    const b=bars.children[i],pct=100*r.averted/CUT_DATA.hits
    b.setAttribute('aria-pressed',String(r.delay===delay))
    const delayUs=Number(fmt(r.delay/CUT_RATE*10,4))
    b.innerHTML='<span>'+delayUs+' µs</span><i><em style="width:'+pct+'%"></em></i><strong>'+r.averted+'</strong>'
  })
  const selected=rows[CUT_DELAYS.indexOf(delay)]
  const stats=el('cutStats')
  stats.replaceChildren()
  for(const key of ['averted','coastHit','lateCommand','noAlarm','unneeded','induced','pending']){
    if(!selected[key] && ['induced','pending'].includes(key))continue
    const b=document.createElement('button')
    b.innerHTML='<span>'+tr(...cutNames[key])+'</span><b>'+selected[key]+(selected[key]?' ↗':'')+'</b>'
    b.disabled=!selected[key]
    b.onclick=()=>loadCutCase(selected.examples[key])
    stats.append(b)
  }
}
new ResizeObserver(drawCutoff).observe(el('cutPlot'))

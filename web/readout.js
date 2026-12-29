Object.assign(strings,{
  jumpPhase:['相位实验 ↓','Phase lab ↓'],
  phaseLabel:['04 / 读出链路','04 / Readout chain'],
  phaseTitle:['晚一点采样，还来得及报警吗？','Can a later sample still catch the stop?'],
  phaseFile:['相位 CSV','Phase CSV'],
  phaseIntro:['沿用第 01 区的器件与驱动参数。下方的寄生电容和一阶低通只改变读数，电容比以 C₀ + Cₚ 为基准。第 01–03 区保留理想读出。','Uses the device and waveform settings from 01. Parasitic capacitance and a one-pole filter affect only this readout. Codes are normalized to C₀ + Cₚ. Sections 01–03 retain the ideal sensor.'],
  phaseExample:['载入临界案例','Load close call'],
  phaseClear:['恢复理想读出','Ideal readout'],
  filtered:['当前采样','Selected samples'],idealCode:['同相位理想码','Ideal at same phase'],tripCode:['阈值 1536','Threshold 1536'],
  phaseHold:['连续越阈 N','Persistence N'],phaseIndex:['采样偏移','Offset'],
  parasitic:['寄生电容 Cₚ / C₀','Parasitic Cₚ / C₀'],bandwidth:['低通截止频率','Cutoff'],
  phaseMap:['每格为最长连续越阈点数','Longest high streak at each phase'],
  phaseClocks:['逐点 CSV','Samples CSV'],phaseSave:['保存读出实验','Save readout JSON'],
  flipLabel:['05 / 11,904 组采样','05 / 11,904 sample sequences'],
  flipTitle:['哪些轨迹的判定会翻转？','Which traces switch verdicts?'],
  flipIntro:['固定第 02 区的 372 条轨迹，使用理想读出，每条计算 32 个采样起点。点击一行可在第 04 区复现与零相位不同的判定。','The 372 fixed traces from 02 are sampled at 32 offsets with ideal readout. Choose a row to replay a verdict that differs from zero phase in 04.'],
  flipFile:['翻转 CSV','Flips CSV']
})

let probeDrive='step', probeResult, idealResult, probeKey, flipKey, motionKey, measureProbe
const probeFront=()=>({parasiticPct:+el('parasiticPct').value,bandwidthRatio:+el('bandwidthRatio').value})
const probeData=()=>({config:params,drive:probeDrive,phase:+el('phaseIndex').value,front:probeFront()})
const changing=hold=>PHASE_DATA.traces.filter(t=>Math.min(...t.longest)<hold && Math.max(...t.longest)>=hold)
const opposite=(t,n)=>t.longest.findIndex(x=>(x>=n)!==(t.longest[0]>=n))

function loadProbe(data,deferRender=false){
  const {config,front,drive:which,phase}=readoutSetup(data)
  probeDrive=which
  el('phaseIndex').value=phase
  el('parasiticPct').value=front.parasiticPct
  el('bandwidthRatio').value=front.bandwidthRatio
  update(config,true,deferRender)
}
createGroup('phaseDrive',['step','ramp'],which=>{probeDrive=which;renderReadout()})
for(const f of BANDWIDTHS)el('bandwidthRatio').add(new Option('',String(f)))
el('phaseHold').oninput=()=>update({...params,holdSamples:+el('phaseHold').value})
for (const id of ['phaseIndex','parasiticPct','bandwidthRatio']) el(id).oninput=()=>renderReadout()
el('phaseExample').onclick=()=>loadProbe({config:{...DEFAULTS,holdSamples:4},
  front:{parasiticPct:25,bandwidthRatio:1},drive:'step',phase:10})
el('phaseClear').onclick=()=>loadProbe({...probeData(),front:IDEAL,phase:0})
el('phaseExport').onclick=()=>save('phases.csv',phaseCsv(params,probeFront()),'text/csv')
el('phaseClocks').onclick=()=>save('clocks.csv',clockCsv(probeData()),'text/csv')
el('phaseSave').onclick=()=>save('readout.json',JSON.stringify(probeData(),null,2)+'\n','application/json')
el('phaseLoad').onclick=()=>el('file').click()
el('flipExport').onclick=()=>{
  const n=params.holdSamples
  const rows=[['voltagePct','dampingMilli','drive','hit','holdSamples','first_flip_phase_32',
    ...Array.from({length:PHASES},(_,i)=>'longest_'+i)].join(',')]
  for(const t of changing(n))rows.push([t.voltagePct,t.dampingMilli,t.drive,+t.hit,n,opposite(t,n),...t.longest].join(','))
  save('flips.csv',rows.join('\r\n')+'\r\n','text/csv')
}

function drawProbe(){
  if(!probeResult)return
  const host=el('phasePlot')
  const width=Math.max(210,host.clientWidth),height=204
  const phase=+el('phaseIndex').value
  const actual=probeResult.phases[phase], ideal=idealResult.phases[phase]
  const stop=probeResult.hitUs, end=stop??PERIODS*result.device.periodUs
  const left=41,right=width-12,top=26,bottom=height-28
  const max=Math.max(2048,Math.ceil(Math.max(...ideal.samples.map(s=>s.code),...actual.samples.map(s=>s.code))/512)*512)
  const X=us=>left+us/end*(right-left), Y=code=>bottom-code/max*(bottom-top)
  const parts=[]
  function label(x,y,v,anchor='start',color=DIM){
    parts.push(`<text x="${x}" y="${y}" text-anchor="${anchor}" fill="${color}" font-size="11">${v}</text>`)
  }
  label(left,13,tr('采样码','Code'))
  label(right,13,stop===null?tr('时间 µs','Time µs'):tr('触限 ','Stop ')+fmt(stop,3)+' µs','end',stop===null?DIM:ORANGE)
  const divisions=width<380?3:6
  for(let i=0;i<=divisions;i++){
    const us=end*i/divisions, x=X(us)
    parts.push(`<path d="M${x} ${top}V${bottom}" stroke="${i===divisions&&stop!==null?ORANGE:'#294555'}"/>`)
    label(x,bottom+19,Number(us.toFixed(2)),i===0?'start':i===divisions?'end':'middle')
  }
  for(const code of [0,1024,TRIP_CODE,max]){
    const y=Y(code), color=code===TRIP_CODE?ORANGE:DIM
    parts.push(`<path d="M${left} ${y}H${right}" stroke="${code===TRIP_CODE?ORANGE:'#294555'}" stroke-dasharray="4 3"/>`)
    label(left-6,y+4,code,'end',color)
  }
  for(const [data,color,base] of [[ideal,DIM,true],[actual,MINT,false]]){
    const points=data.samples.map(p=>X(p.us)+','+Y(p.code)).join(' ')
    parts.push(`<polyline fill="none" stroke="${color}" stroke-width="${base?3:1.6}" stroke-dasharray="${base?'4 4':'none'}" points="${points}"/>`)
    if(!base)for(const p of data.samples){
      const alarm=p.us===data.alarmUs, radius=alarm?5:data.samples.length>60?1.4:3.3
      parts.push(`<circle cx="${X(p.us)}" cy="${Y(p.code)}" r="${radius}" fill="${alarm?ORANGE:MINT}" stroke="#0a202f" stroke-width=".65"><title>${fmt(p.us,4)} µs · ${p.code} · N = ${p.count}</title></circle>`)
    }
  }
  host.innerHTML=`<svg width="100%" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Consolas,monospace" aria-hidden="true">${parts.join('')}</svg>`
  host.setAttribute('aria-label',el('phaseVerdict').textContent+' · '+el('phaseNote').textContent)
}
new ResizeObserver(drawProbe).observe(el('phasePlot'))

function renderReadout(){
  const {config,front,drive:which,phase}=probeData()
  const {holdSamples:n,...motion}=config
  const d=result.device
  const nextMotion=JSON.stringify([motion,which])
  if(motionKey!==nextMotion){
    measureProbe=prepareReadout(config,which)
    motionKey=nextMotion
  }
  const key=JSON.stringify([nextMotion,front,n])
  if(key!==probeKey){
    probeResult=measureProbe(front,n)
    idealResult=front.parasiticPct||front.bandwidthRatio?measureProbe(IDEAL,n):probeResult
    probeKey=key
  }
  text('phaseMessage','')
  select('phaseDrive',which)
  el('phaseDrive').setAttribute('aria-label',tr('读出波形','Readout waveform'))
  text('phaseSetup',config.voltagePct+'% Vπ · ζ '+fmt(d.zeta,3)+' · '+d.frequencyKHz+' kHz')
  el('phaseHold').value=n
  text('holdValue',n)
  text('phaseValue',phase+'/32 · '+fmt(phase/PHASES*d.periodUs/SAMPLE_RATE,4)+' µs')
  text('cpValue',front.parasiticPct+'% · '+fmt(d.c0fF*front.parasiticPct/100)+' fF')
  text('bandValue',front.bandwidthRatio?front.bandwidthRatio*d.frequencyKHz+' kHz':tr('直通','Bypass'))
  for(const opt of el('bandwidthRatio').options)
    opt.textContent=+opt.value?opt.value+' × f₀':tr('不滤波','No filter')
  const {hitUs,phases}=probeResult, p=phases[phase]
  const alarms=phases.filter(q=>q.alarmUs!==null).length
  const verdict=hitUs===null?(p.alarmUs===null?tr('未触限且未报警','No stop or trip'):tr('误报','False alarm')):
    p.alarmUs===null?tr('漏报','Miss'):tr('触限前报警','Trip before stop')
  text('phaseVerdict',verdict+(p.alarmUs===null?'':' · '+fmt(p.alarmUs,4)+' µs'))
  text('phaseLead',p.leadUs===null?tr('最长连续 ','Max streak ')+p.longest:tr('提前 ','Lead ')+fmt(p.leadUs,4)+' µs')
  text('phaseScore',tr('报警相位 ','Trips ')+alarms+' / '+PHASES)
  const cells=el('phaseCells')
  if(!cells.childElementCount) for(const q of phases){
    const b=document.createElement('button')
    b.onclick=()=>{el('phaseIndex').value=q.phase;renderReadout()}
    cells.append(b)
  }
  for(const q of phases){
    const b=cells.children[q.phase]
    b.className=q.alarmUs===null?'':'tripped'
    b.tabIndex=q.phase===phase?0:-1
    b.setAttribute('aria-pressed',String(q.phase===phase))
    b.title=q.phase+'/32 · '+tr('连续 ','Streak ')+q.longest+' · '+(q.alarmUs===null?tr('未报警','No trip'):fmt(q.alarmUs,4)+' µs')
    b.setAttribute('aria-label',b.title)
    b.innerHTML=`<b>${q.longest}</b><small>${q.phase}</small>`
  }
  const zero=phases[0].longest
  text('phaseNote',tr(
    `下排为相位编号。零相位最长连续 ${zero} 点，当前相位 ${phase}/32 共采到 ${p.samples.length} 点，最长连续 ${p.longest} 点。深色格表示达到 N = ${n}。触限时不补采。`,
    `Lower row shows phase indices. Zero phase has a longest streak of ${zero}. Phase ${phase}/32 gives ${p.samples.length} samples and a longest streak of ${p.longest}. Dark cells reach N = ${n}. No extra clock at the stop.`))
  renderWitness(explainSwitch(phases,phase,n))
  drawProbe()
  if(singleSection)return
  if(designReady)renderDesignProbe()
  renderSupply()
  renderRecovery()
  renderMeter()
  renderLoading()
  renderBurst()
  renderEnvelope()
  renderDual()
  if(flipKey!==n+'-'+english){
    renderFlips(n)
    renderPairs(n)
    flipKey=n+'-'+english
  }
}
function renderWitness(pair){
  el('witness').hidden=!pair
  if(!pair)return
  const {trip,quiet,other,clocks}=pair
  const first=clocks.find(p=>p.breaks)
  text('witnessHeading',tr('判定差异来自第 '+(first.index+1)+' 个样本','Why clock '+(first.index+1)+' matters'))
  text('swapPhase',tr('切到 ','Switch to ')+other+'/32 ↔')
  el('swapPhase').onclick=()=>{
    el('phaseIndex').value=other
    renderReadout()
  }
  const clock=(p,flag)=>p?`<span class="${flag?'broken':''}">${p.code}<small>${fmt(p.us,4)} µs</small></span>`:
    `<span class="broken">${tr('无采样','No clock')}</span>`
  el('clockPair').innerHTML=`<table><thead><tr><th>${tr('样本','Clock')}</th><th>${trip}/32 · ${tr('报警','Trip')}</th><th>${quiet}/32 · ${tr('未报警','No trip')}</th></tr></thead><tbody>`+
    clocks.map(p=>`<tr><td>#${p.index+1}</td><td>${clock(p.trip,false)}</td><td>${clock(p.quiet,p.breaks)}</td></tr>`).join('')+'</tbody></table>'
  text('clockDetail',tr('按通电后的样本序号，对齐最近一组判定相反的相位。','The nearest opposite verdict is aligned by clock number after power-on. ')+
    (first.quiet?tr(`同一序号下，${first.trip.code} 达到阈值，${first.quiet.code} 低于 ${TRIP_CODE}。`,
      `At this clock, ${first.trip.code} reaches the threshold and ${first.quiet.code} is below ${TRIP_CODE}.`):
      tr('另一相位在采样之前已经结束观察，缺失读数不记为零。','The other window ended before the clock. A missing sample has no code.')))
}
function renderFlips(n){
  const stats=PHASE_DATA.summary[n-1]
  const rows=changing(n)
  const hitCount=PHASE_DATA.traces.filter(t=>t.hit).length
  const items=[
    [tr('判定翻转','Switch verdict'),rows.length+' / '+PHASE_DATA.traces.length],
    [tr('其中触限','Switch and hit'),stats.hitFlips],
    [tr('误报 / 未触限序列','False / no stop'),stats.falseAlarms+' / '+(PHASE_DATA.traces.length-hitCount)*PHASES],
    [tr('漏报 / 触限序列','Miss / stop'),stats.misses+' / '+hitCount*PHASES]
  ]
  el('flipStats').innerHTML='<strong>N = '+n+'</strong>'+items.map(([k,v])=>`<span>${k}<b>${v}</b></span>`).join('')
  const list=el('flipRows')
  list.replaceChildren()
  if(!rows.length)list.textContent=tr('当前 N 没有翻转。试试 N = 4。','No switches at this setting. Try N = 4.')
  for(const t of rows){
    const b=document.createElement('button')
    const phase=opposite(t,n)
    const action=i=>t.longest[i]>=n?tr('报警','Trip'):tr('未报警','No trip')
    b.innerHTML=`<span>${tr(...names[t.drive])} · ${t.voltagePct}% Vπ · ζ ${fmt(t.dampingMilli/1000,3)}</span><span>${t.hit?tr('触限','Stop'):tr('未触限','No stop')}</span><span>0/32 ${action(0)} → ${phase}/32 ${action(phase)} ↗</span>`
    b.onclick=()=>{
      loadProbe({config:{...DEFAULTS,holdSamples:n,voltagePct:t.voltagePct,dampingMilli:t.dampingMilli},
        front:IDEAL,drive:t.drive,phase})
      jumpLab('phaseLab','phaseIndex')
    }
    list.append(b)
  }
}

Object.assign(strings,{
  envelopeTag:['30 / 限速与位置估计','30 / Speed limits and position'],
  envelopeTitle:['后一次读数能排除哪些位置？','What can later readings rule out?'],
  envelopeIntro:['点「斜坡 500」看第 65 组。把第一次读数允许的位置按速度上限向两边扩展，再和第二次读数允许的位置求交。把上限降到 300，检查整段读数还能否成立。','Select Ramp 500 for frame 65. Expand the positions allowed by the first reading at the chosen speed limit, then intersect them with the second set. Lower the cap to 300 and check whether the full record still fits.'],
  envelopeSpeed:['上限 / ppm 每拍','Cap / ppm per tick'],envelopeCell:['格宽 / ppm','Cell / ppm'],envelopeSteps:['每拍子步','Substeps per tick'],
  envelopeBurst:['回到 29 区 ↗','Back to 29 ↗'],burstEnvelope:['设置速度上限 ↗','Apply speed limit ↗'],
  envelopeCsv:['位置区间 CSV','Position sets CSV'],envelopeAuto:['跟随 29 区最大偏差','Largest miss in 29'],
  envelopeConflict:['首个冲突','First conflict'],envelopeZoom:['全行程','Full stroke'],
  envelopeHistory:['全部完整组','All complete frames'],
  envelopeScope:['1 ppm 表示初始间隙的百万分之一。假定全程位移在 0 到 0.8 倍间隙内，瞬时速度绝对值始终不超过上限，两次读数各允许 ±1 码。满足条件的轨迹一定落在保留范围内。非空不保证存在真实轨迹。前向只用截至该组的读数，全程复核还使用后续读数。发生冲突后不自动重新开始。','One ppm is one millionth of the initial gap. Travel must remain within 0 to 0.8 gap, speed must stay below or at the cap at all times and both readings allow ±1 code. Every trajectory meeting these assumptions lies in the retained sets. A nonempty set does not prove physical feasibility. Forward uses data through the current frame. Smoothing also uses later readings. A conflict never resets the history.']
})
const envelopeNames={ramp:['斜坡 500','Ramp 500'],tight:['过低上限 300','Low cap 300'],reverse:['先长后短','Long first'],
  fine:['细分网格','Fine grid'],fast:['快速阶跃','Fast step'],split:['分离区间','Split interval']}
const envelopeLabels={early:['先读','Early'],expanded:['扩展','Expand'],late:['后读','Late'],pair:['本组','Pair'],forward:['前向','Forward'],smooth:['全程','Smooth']}
let envelopeState=envelopeSettings(ENVELOPE_DEFAULT),envelopeVisible=false,envelopeFull=false
let envelopeEngine,envelopeEngineKey,envelopeResult,envelopeResultKey,envelopeView
for(const name of Object.keys(ENVELOPE_CASES)){
  const b=document.createElement('button')
  b.dataset.example=name
  b.onclick=()=>{
    const {config,drive,meter,burst,envelope}=envelopeCase(name)
    burstState=burst
    meterState=meter
    envelopeState=envelope
    envelopeFull=false
    loadProbe({...probeData(),config,drive})
    renderEnvelope(true)
  }
  el('envelopeExamples').append(b)
}
for(const [id,key] of [['envelopeSpeed','speed'],['envelopeCell','cell'],['envelopeSteps','substeps']]){
  for(const n of ENVELOPE_CHOICES[key])el(id).add(new Option(n,n))
  el(id).onchange=e=>{
    envelopeState=envelopeSettings({...envelopeState,[key]:Number(e.target.value)})
    renderEnvelope(true)
  }
}
function selectEnvelopeFrame(index){
  burstState=burstSettings({...burstState,index})
  renderBurst()
  renderEnvelope(true)
}
el('envelopeAuto').onclick=()=>selectEnvelopeFrame(null)
el('envelopeConflict').onclick=()=>selectEnvelopeFrame(envelopeView.diagnostics.firstConflict)
el('envelopeCursor').oninput=e=>selectEnvelopeFrame(e.target.valueAsNumber)
el('envelopeZoom').onclick=()=>{envelopeFull=!envelopeFull;renderEnvelope(true)}
el('envelopeBurst').onclick=()=>jumpLab('burstLab')
el('burstEnvelope').onclick=()=>jumpLab('envelopeLab')
el('envelopeCsv').onclick=()=>save('envelope.csv',envelopeCsv(envelopeView,envelopeResult),'text/csv')
function renderEnvelope(force=false){
  if(!force&&!envelopeVisible)return
  const {config,drive}=probeData(),{areaPct,biasPct}=meterState
  const {index,phase,order,shortError,longError}=burstState
  const {speed,cell,substeps}=envelopeState
  const key=JSON.stringify([config,drive,areaPct,biasPct,phase,order,shortError,longError])
  const grid=JSON.stringify(envelopeState)
  if(key!==envelopeResultKey||grid!==envelopeEngineKey){
    if(key!==envelopeResultKey){
      envelopeResult=burstRun(config,drive,meterState,{...burstState,index:null},{trace:true})
      envelopeResultKey=key
    }
    if(grid!==envelopeEngineKey){
      envelopeEngine=prepareEnvelope(envelopeState)
      envelopeEngineKey=grid
    }
    envelopeView=envelopeStudy(envelopeEngine,envelopeResult)
  }
  const {rows,totals,diagnostics}=envelopeView
  const {maxObservedSpeed,over,outside,firstConflict}=diagnostics
  const row=index===null?envelopeView.selected:rows[index]??null
  const d=envelopeResult.run.device,nm=d.gapUm/1000
  el('envelopeExamples').setAttribute('aria-label',tr('限速实验','Speed examples'))
  for(const b of el('envelopeExamples').children){
    const name=b.dataset.example,item=envelopeCase(name)
    b.textContent=tr(...envelopeNames[name])
    const active=item.drive===drive&&item.meter.biasPct===biasPct&&item.meter.areaPct===areaPct&&
      Object.keys(item.config).every(k=>config[k]===item.config[k])&&
      Object.keys(item.burst).every(k=>k==='index'||item.burst[k]===burstState[k])&&
      Object.keys(item.envelope).every(k=>item.envelope[k]===envelopeState[k])
    b.setAttribute('aria-pressed',String(active))
  }
  el('envelopeSpeed').value=speed
  el('envelopeCell').value=cell
  el('envelopeSteps').value=substeps
  text('envelopeUnits',fmt(speed*nm,3)+tr(' nm/拍',' nm/tick')+' · '+fmt(speed*nm*512/(1000*d.periodUs),5)+' m/s')
  const lag=order==='AB'?30:2
  text('envelopeLag',burstOrderName(order)+' · '+lag+tr(' 拍',' ticks')+' · ±'+fmt(lag*speed*nm,2)+' nm')
  el('envelopeCursor').max=Math.max(0,rows.length-1)
  el('envelopeCursor').value=row?.index??rows.length-1
  el('envelopeCursor').disabled=!rows.length
  text('envelopeNumber',row?.index??'—')
  el('envelopeConflict').disabled=firstConflict===null
  el('envelopeAuto').setAttribute('aria-pressed',String(index===null))
  el('envelopeZoom').setAttribute('aria-pressed',String(envelopeFull))
  el('envelopeZoom').disabled=!row
  if(row){
    text('envelopeReading','#'+row.index+' · A '+row.decision.first+' / B '+row.decision.second)
    text('envelopeFocus',tr('仿真末位 ','Simulated endpoint ')+fmt(row.u*d.gapUm*1000,3)+' nm')
    el('envelopeBands').innerHTML=ENVELOPE_PASSES.map(k=>{
      const r=row[k]
      const limits=r.ranges.map(([a,b])=>fmt(a*nm,4)+' – '+fmt(b*nm,4)+' nm').join('<br>')
      const status=r.state==='reject'?tr('空集','Empty'):tr(...burstWords[r.state])
      return '<div><strong>'+tr(...envelopeLabels[k])+' · '+status+(limits?' · '+tr('总宽 ','Width ')+fmt(r.width*nm,3)+' nm':'')+
        '</strong><span>'+(limits||'∅')+'</span></div>'
    }).join('')
    drawEnvelope(row,nm)
  }else{
    text('envelopeReading','#'+index+tr(' 超出完整组范围',' exceeds the complete frame count'))
    for(const id of ['envelopePlot','envelopeScale','envelopeBands','envelopeFocus'])text(id,'')
  }
  const conflict=firstConflict===null?tr('无前向冲突','No forward conflict'):tr('首次前向冲突 #','First forward conflict #')+firstConflict
  el('envelopeCheck').dataset.flag=String(outside||over||firstConflict!==null)
  text('envelopeCheck',tr('逐拍最高速度 ','Peak sampled speed ')+fmt(maxObservedSpeed,2)+' ppm'+tr('/拍','/tick')+
    (over?tr('，已超过上限',' exceeds cap'):'')+(outside?tr(' · 位移越界',' · Outside stroke'):'')+' · '+conflict)
  text('envelopeWarning',tr('速度取至最后一组末位，只检查整数拍。两拍之间的超限仍需单独核对。','Speed is checked at integer ticks through the last pair. Excursions between ticks need a separate check.'))
  text('envelopeSource',[tr(...names[drive]),d.voltagePct+'% Vπ',tr('首拍 ','Phase ')+phase,'ΔA '+burstSigned(shortError,0),
    'ΔB '+burstSigned(longError,0),rows.length+tr(' 组',' pairs')].join(' · '))
  el('envelopeTotals').innerHTML=ENVELOPE_PASSES.map(k=>{
    const t=totals[k]
    return '<div><strong>'+tr(...envelopeLabels[k])+'</strong>'+tr('覆盖 ','Covered ')+t.cover+tr(' · 未覆盖 ',' · Missed ')+t.miss+
      tr(' · 空集 ',' · Empty ')+t.reject+'<br>'+tr('最大跨度 ','Max span ')+(t.maxSpan===null?'—':fmt(t.maxSpan*nm,3)+' nm')+'</div>'
  }).join('')
}
function drawEnvelope(row,nm){
  const sets=[row.early,row.expanded,row.late,...ENVELOPE_PASSES.map(k=>row[k].ranges)]
  const labels=['early','expanded','late',...ENVELOPE_PASSES]
  const position=row.u*1e6,points=[position,...sets.flat(2)]
  const low=Math.min(...points),high=Math.max(...points)
  const space=Math.max(250,(high-low)*.05)
  const left=envelopeFull?Math.min(0,low):Math.min(low,Math.max(0,low-space))
  const right=envelopeFull?800000:Math.min(800000,high+space)
  const x=p=>162+476*(p-left)/(right-left)
  let svg='<svg viewBox="0 0 660 306" aria-hidden="true">'
  const label=(a,b,v,align='start')=>'<text x="'+a+'" y="'+b+'" text-anchor="'+align+'">'+v+'</text>'
  for(const [i,ranges] of sets.entries()){
    const y=24+i*42,k=labels[i]
    const stroke=i<3?'#8dc1e1':row[k].state==='miss'?'#ffab69':'#4bdcc2'
    svg+=label(0,y+7,tr(...envelopeLabels[k]))+'<rect x="162" y="'+(y-8)+'" width="476" height="16" rx="4" fill="#284353"/>'
    if(!ranges.length)svg+=label(396,y+8,'∅','middle')
    for(const [a,b] of ranges){
      const w=Math.max(2,x(b)-x(a))
      svg+='<rect x="'+x(a)+'" y="'+(y-8)+'" width="'+w+'" height="16" fill="'+stroke+'"/>'
    }
  }
  svg+='<line x1="'+x(position)+'" x2="'+x(position)+'" y1="4" y2="254" stroke="white" stroke-width="2.6" stroke-dasharray="6 4"/>'
  svg+=label(0,290,'nm')+label(162,290,Number(fmt(left*nm,2)))+label(638,290,Number(fmt(right*nm,2)),'end')
  el('envelopePlot').innerHTML=svg+'</svg>'
  text('envelopeScale',tr('白线为第二次采样时的真实位置。蓝条是两次读数与扩展结果，绿条覆盖末位，橙条未覆盖。','White marks the true final position. Blue shows the two readings and expansion. Green covers the endpoint, orange misses it.'))
}
new IntersectionObserver(entries=>{
  envelopeVisible=entries.at(-1).isIntersecting
  if(envelopeVisible)renderEnvelope()
},{rootMargin:'300px'}).observe(el('envelopeLab'))


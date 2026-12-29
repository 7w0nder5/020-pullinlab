Object.assign(strings,{
  portTag:['42 / 机电耦合 · 电阻切换','42 / Electromechanics · Resistor switching'],
  portTitle:['切断电源后，梁还会撞上限位吗？','Can the beam reach the stop after switch-off?'],
  portIntro:['给同一根梁施加相同脉冲，只改变放电电阻。选择下表中的一条路径，沿时间轴比较梁的运动、端电压和热损耗。','Apply the same pulse to the same beam and change only the drain resistor. Choose a row below to trace the motion, terminal voltage and heat losses.'],
  portExport:['轨迹 CSV','Trace CSV'],portSweep:['六档 CSV','Sweep CSV'],portSim:['模拟关断 ↗','Simulate switch ↗'],
  portFit:['材料编号','Fit ID'],portModes:['对称模态数','Even modes'],portSource:['充电分母','Source divisor'],
  portMv:['源电压 / mV','Supply / mV'],portPct:['位移界 / % g','Travel limit / % g'],portShunt:['并联电容 / % Cg₀','Shunt / % Cg₀'],
  portDamp:['阻尼 ζ × 1000','Damping ζ × 1000'],portProve:['核对脉宽界 ↗','Check bound ↗'],
  portTrace:['跨中位移与端电压','Midpoint and terminal'],
  portLegend:['青色 u/g · 橙色 V/Vs','Teal u/g · Orange V/Vs'],
  portHeat:['能量去向','Energy partition'],portLoss:['白线为源做功','White trace shows source work'],
  portCut:['关断点','Switch'],portPeak:['峰值','Peak'],portEnd:['终点','End'],portCursor:['时间游标','Time cursor'],
  portDrain:['放电分母','Drain divisor'],portTime:['峰值时刻 / T₀','Peak time / T₀'],portHit:['触限时刻 / T₀','Stop time / T₀'],
  portWhen:['触限阶段','Stop phase'],portJoule:['放电热','Drain heat'],
  portPaths:['六档放电路径 · 选择分母切换曲线','Six discharge paths · Select a divisor to change the trace'],
  portNote:['每个分母 d 对应 R Cg₀ = T₀/d。T₀ 是所选材料和梁长下的零偏压基频周期。每格脉宽为充电 R Cg₀ 的 1/1024。计算止于跨中首次达到 80% 间隙或四周期，不模拟偏心接触、碰撞或接触后的响应。能量均为无量纲值。','Each divisor d sets R Cg₀ = T₀/d. T₀ is the unbiased fundamental period at the selected fit and length. A pulse tick is one 1024th of the charging R Cg₀. Stop at 80% midpoint travel or four periods. Off-center contact, impact and subsequent motion are excluded. Energies are dimensionless.']
})
let portState={...PORT_DEFAULT},portView=null
const portCache={}
const portNames={
  late:['关断后触限','Delayed stop'],fast:['增加放电速度','Faster drain'],dump:['最快放电','Fastest drain'],
  grazing:['临界上穿','Grazing crossing'],
  close:['关断已晚','Late switch'],early:['未及关断','Stop first'],bound:['第 41 区边界','Lab 41 boundary']
}
const portSelects=[
  ['Model','model',null],['Length','lengthUm',Array.from({length:9},(_,i)=>220+10*i)],
  ['Fit','fit',Array.from({length:10},(_,i)=>i)],['Modes','count',[2,4,6]],['Source','sourceDiv',[2,4,8,16]]
]
const portInputs=[['Width','width'],['Mv','mv'],['Damp','dampingMilli'],['Shunt','shuntPct'],['Pct','pct']]
function portChange(patch){
  portState=portSettings({...portState,...patch})
  renderPort()
}
for(const key of Object.keys(portNames)){
  const b=document.createElement('button')
  b.dataset.example=key
  b.onclick=()=>portChange(PORT_EXAMPLES[key])
  el('portExamples').append(b)
}
for(const [id,key,values] of portSelects){
  const input=el('port'+id)
  if(values)for(const v of values)input.add(new Option(String(v),String(v)))
  input.onchange=()=>portChange({[key]:values?Number(input.value):input.value})
}
for(const [id,key] of portInputs){
  const input=el('port'+id)
  input.required=true
  input.onchange=()=>{
    if(input.reportValidity())portChange({[key]:input.valueAsNumber})
    else input.value=portState[key]
  }
}
el('portCursor').oninput=e=>portChange({cursor:e.target.valueAsNumber})
for(const [id,cursor] of [['Cut','cut'],['Peak','peak'],['End','end']])el('port'+id).onclick=()=>portChange({cursor})
el('portExport').onclick=()=>save('port-trace.csv',portCsv(portView),'text/csv')
el('portSweep').onclick=()=>save('port-paths.csv',portSweepCsv(portView),'text/csv')
el('pulseSim').onclick=()=>{
  portChange({...pulseState,cursor:'cut'})
  jumpLab('portLab')
}
el('portProve').onclick=()=>{
  pulseChange(portPulse(portState))
  jumpLab('pulseLab')
}
for(const div of PORT_DRAINS){
  const r=el('portRows').insertRow()
  const h=document.createElement('th')
  h.scope='row'
  const b=document.createElement('button')
  b.dataset.div=div
  b.textContent=div
  b.onclick=()=>portChange({drainDiv:div})
  h.append(b)
  r.append(h)
  for(let j=0;j<5;j++)r.insertCell()
}
function portWhen(r){
  if(r.unresolved)return tr('细分结果未稳定','Unresolved')
  if(r.hit===null)return tr('期内未触限','No stop in window')
  if(r.hit===r.switchTime)return tr('切换时','At switch')
  return r.cut?tr('放电时','Discharging'):tr('充电时','Charging')
}
function portPath(view){
  const {run,at}=view
  const rows=portRows(run)
  const dx=run.final.cycles
  const x=t=>70+448*t/dx
  const shown=rows.filter((r,i)=>i%Math.ceil(rows.length/530)===0||r===at||r===run.cut||r===run.peak||r===run.final)
  const path=(key,y)=>shown.map(p=>x(p.cycles).toFixed(2)+','+y(p[key]).toFixed(2)).join(' ')
  const axes=f=>pulseAxes('t / T₀',a=>fmt(a*dx,2),f)
  const marker=()=> (run.cut?'<path d="M'+x(run.cut.cycles)+' 22 V222" stroke="#ffbf7c" stroke-dasharray="6 4" stroke-width="2"/>':'')+
    '<path d="M'+x(at.cycles)+' 22 V222" stroke="white" stroke-dasharray="3 3"/>'
  const line=(key,y,color)=>'<polyline points="'+path(key,y)+'" fill="none" stroke="'+color+'" stroke-width="2.6"/>'+
    '<circle cx="'+x(at.cycles)+'" cy="'+y(at[key])+'" r="4" fill="'+color+'"/>'
  const min=Math.min(0,...rows.map(r=>Math.min(r.u,r.term)))
  const max=Math.max(.8,...rows.map(r=>Math.max(r.u,r.term)))
  const v=t=>222-200*(t-min)/(max-min)
  let svg=axes(t=>fmt(min+t*(max-min),2))
  svg+='<path d="M70 '+v(.8)+' H518" stroke="#f68685" stroke-width="2" stroke-dasharray="5 5"/>'
  svg+=marker()+line('u',v,'#55e3cf')+line('term',v,'#ffb371')
  const chart=el('portGraph')
  chart.innerHTML=svg+'</svg>'
  chart.onclick=e=>{
    const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(chart.querySelector('svg').getScreenCTM().inverse())
    portChange({cursor:Math.min(run.rows.length-1,Math.max(0,Math.round((p.x-70)*dx*run.grid/448)))})
  }
  const top=Math.max(run.final.work,1e-12)
  const y=q=>222-200*q/top
  svg=axes(t=>fmt(t*top,3))
  const totals=shown.map(()=>0)
  for(const [key,c] of [['mech','#55e3cf'],['field','#e2b874'],['drive','#8479c9'],['drain','#4287be'],['loss','#ed776a']]){
    const lo=shown.map((p,i)=>x(p.cycles).toFixed(2)+','+y(totals[i]).toFixed(2))
    const hi=shown.map((p,i)=>x(p.cycles).toFixed(2)+','+y(totals[i]+=p[key]).toFixed(2))
    svg+='<polygon points="'+lo.concat(hi.reverse()).join(' ')+'" fill="'+c+'"/>'
  }
  el('portEnergy').innerHTML=svg+marker()+line('work',y,'#fff')+'</svg>'
}
function renderPort(){
  portView=portStudy(REFIT_DATA,PULSE_DATA,portState,portCache)
  const {settings:s,run:r,runs,at,proof,ref}=portView
  el('portExamples').setAttribute('aria-label',tr('开关示例','Switch examples'))
  for(const b of el('portExamples').children){
    const name=b.dataset.example
    b.textContent=tr(...portNames[name])
    b.setAttribute('aria-pressed',Object.entries(PORT_EXAMPLES[name]).every(([k,v])=>k==='cursor'||s[k]===v))
  }
  for(const [id,k] of [...portSelects,...portInputs])el('port'+id).value=s[k]
  const pct=v=>fmt(100*v,3)+'%'
  const clock=t=>t===null?'—':fmt(t,6)
  el('portSummary').innerHTML=[
    [tr('实际关断','Actual switch'),clock(r.cut?.cycles??null)+(r.cut?' T₀':''),!!r.cut],
    [tr('峰值位移','Peak travel'),pct(r.peak.u),r.hit===null],
    [portWhen(r),clock(r.hit)+(r.hit===null?'':' T₀'),r.hit===null]
  ].map(([name,v,pass])=>'<div data-pass="'+pass+'"><span>'+name+'</span><b>'+v+'</b></div>').join('')
  const slider=el('portCursor')
  slider.max=r.rows.length-1
  slider.value=Math.min(r.rows.length-1,Math.round(at.cycles*r.grid))
  slider.setAttribute('aria-valuetext',clock(at.cycles)+' T₀')
  el('portCut').disabled=!r.cut
  for(const [id,k] of [['Cut','cut'],['Peak','peak'],['End','end']])
    el('port'+id).setAttribute('aria-pressed',s.cursor===k&&(k!=='cut'||!!r.cut))
  portPath(portView)
  text('portReading','t = '+clock(at.cycles)+' T₀ · u/g = '+pct(at.u)+' · V/Vs = '+pct(at.term))
  text('portResidual',tr('源做功 ','Source work ')+fmt(at.work,6)+tr(' · 收支差 ',' · Residual ')+at.balance.toExponential(2))
  const energies=[
    ['mech','#55e3cf',tr('机械能','Mechanical')],['field','#e2b874',tr('场能','Field')],
    ['drive','#8479c9',tr('充电热','Drive heat')],['drain','#4287be',tr('放电热','Drain heat')],
    ['loss','#ed776a',tr('阻尼损耗','Damping')]
  ]
  el('portDetail').innerHTML=energies.map(([k,c,label])=>'<span><i style="background:'+c+'"></i>'+label+' '+fmt(at[k],6)+'</span>').join('')
  for(const [j,path] of runs.entries()){
    const row=el('portRows').rows[j]
    const chosen=path.div===s.drainDiv
    row.dataset.chosen=chosen
    row.querySelector('button').setAttribute('aria-pressed',chosen)
    const vals=[pct(path.peak.u),clock(path.peak.cycles),clock(path.hit),portWhen(path),fmt(path.final.drain,5)]
    vals.forEach((v,i)=>row.cells[i+1].textContent=v)
  }
  text('portConclusion',tr('第 41 区 · ','Lab 41 · ')+(proof.chosen.joint.proved?
    tr('排除达到 ','Travel stays below ')+s.pct+'% g':tr('当前位移界无结论','Inconclusive at this bound')))
  text('portBound',tr('本页取材料 ','This trace uses fit ')+s.fit+' · E = '+fmt(ref.youngGpa,4)+' GPa · σ = '+fmt(ref.stressMpa,4)+' MPa')
  text('portClock',tr('计划关断 ','Planned switch ')+clock(r.switchTime)+' T₀')
  const history=r.history?r.history.map(v=>v.steps+' → '+clock(v.hit)).join(' · '):''
  text('portResolution',r.history?tr('已加密，每周期步数与触限时刻 ','Refined, steps per period and stop time ')+history+
    (r.changed?tr(' · 粗细步判定不同',' · Classification changed'):''):tr('每周期 1024 步','1024 steps per period'))
  text('portScope',tr('放电时间常数基准 ','Nominal drain time ')+'T₀ / '+s.drainDiv+' · '+tr('最大收支差 ','Max residual ')+r.error.toExponential(2))
}

Object.assign(strings,{
  dualTag:['27 / 定位误差 · 充电时间选择','27 / Position uncertainty · Pulse selection'],
  dualTitle:['相同时间预算下的单次和双次读出','One or two readings in a fixed time'],
  dualIntro:['先充电 8 拍读一次，再充电 2 拍读一次。每次读完留 1 拍放空。对照两个读数各自允许的位移区间，找出重叠的部分。','Charge for eight ticks for the first reading and two for the second. Allow one reset tick after each reading. Find where the two sets of possible positions overlap.'],
  dualCircuit:['检测电路 ↗','Sense circuit ↗'],dualExport:['方案 CSV','Schedules CSV'],
  dualBudget:['总拍数上限','Tick budget'],dualTolerance:['每次码误差','Code tolerance'],dualPlan:['充电拍数 A 与 B','Charge ticks A and B'],
  dualTrade:['最坏跨度 nm · 对数轴','Worst span in nm · log scale'],
  dualSingle:['■ 单次','■ Single'],dualPair:['● 双次','● Pair'],dualFrontier:['─ 帕累托前沿','─ Pareto frontier'],
  dualSample:['按位置测量','At a position'],dualWorst:['复现最坏跨度','Worst observation'],
  dualTravel:['行程 x/g','Travel x/g'],dualErrorA:['偏移 A','Offset A'],dualErrorB:['偏移 B','Offset B'],
  dualScope:['固定极板位置，沿用 25 区的检测电路。每次均从零电荷开始，码偏移可独立取界内任意整数，包含同向偏移。跨度按最左与最右边界相减，包含中间的空隙。能耗取全行程的最大供能。动态运动另见 26 区。','The plate is clamped. The circuit from 25 starts each pulse empty. Each offset may be any integer in bounds, including a common shift. Span is the distance between outer endpoints, including any gaps. Energy is the maximum source work over the stroke. Section 26 covers motion.']
})
let dualState=dualSettings(DUAL_DEFAULT),dualEngine,dualVisible=false,dualKey='',dualView,dualPoints,dualRanking
const dualExamples=[
  ['单次 8 拍','One × 8',{firstTicks:8,secondTicks:0,tolerance:0}],
  ['加测 2 拍','Add 2',{tolerance:0}],
  ['允许 ±1 码','Allow ±1',{}],
  ['重复 8 拍','Repeat 8',{firstTicks:8,secondTicks:8,focus:'worst'}],
  ['单次更优','Single wins',{firstTicks:31,secondTicks:0,focus:'worst'},{holdRatio:8,parasiticPct:100}]
]
const dualLabel=p=>p.firstTicks+(p.secondTicks?' + '+p.secondTicks:'')
function setDual(patch){
  dualState=dualSettings({...dualState,...patch})
  renderDual(true)
}
function chooseDual(plan){
  setDual({firstTicks:plan.firstTicks,secondTicks:plan.secondTicks,firstOffset:0,secondOffset:0})
}
for(const [,,patch,circuit] of dualExamples){
  const b=document.createElement('button')
  b.onclick=()=>{
    dualState=dualSettings({...DUAL_DEFAULT,...patch})
    changeMeter({...METER_DEFAULT,...circuit})
    renderDual(true)
  }
  el('dualExamples').append(b)
}
for(let k=2;k<=PHASES;k++)el('dualBudget').add(new Option(k,k))
for(const e of DUAL_LIMITS)el('dualTolerance').add(new Option('± '+e,e))
el('dualBudget').onchange=e=>{
  const budget=+e.target.value
  if(dualView.plan.ticks<=budget){setDual({budget});return}
  const {firstTicks,secondTicks}=dualEngine.rank(budget,dualState.tolerance).best
  setDual({budget,firstTicks,secondTicks,firstOffset:0,secondOffset:0})
}
el('dualTolerance').onchange=e=>setDual({tolerance:+e.target.value,firstOffset:0,secondOffset:0})
el('dualPlan').onchange=e=>chooseDual(DUAL_PLANS[+e.target.value])
el('dualBestSingle').onclick=()=>chooseDual(dualView.ranking.single)
el('dualBestPair').onclick=()=>chooseDual(dualView.ranking.pair)
el('dualSample').onclick=()=>setDual({focus:'sample'})
el('dualWorst').onclick=()=>setDual({focus:'worst'})
el('dualU').oninput=e=>changeMeter({positionMilli:e.target.valueAsNumber})
el('dualOffsetA').onchange=e=>setDual({firstOffset:+e.target.value})
el('dualOffsetB').onchange=e=>setDual({secondOffset:+e.target.value})
el('dualCircuit').onclick=()=>jumpLab('meterLab')
el('dualExport').onclick=()=>save('pulse-schedules.csv',dualCsv(params,meterState,dualView),'text/csv')
el('dualPlot').onclick=e=>{
  const rect=el('dualPlot').firstElementChild.getBoundingClientRect()
  const x=(e.clientX-rect.left)*670/rect.width,y=(e.clientY-rect.top)*325/rect.height
  let chosen=null,best=18
  for(const point of dualPoints){
    const distance=Math.hypot(point.x-x,point.y-y)
    if(distance<best){chosen=point.row;best=distance}
  }
  if(chosen)chooseDual(chosen)
}
function renderDual(force=false){
  if(!force&&!dualVisible)return
  const s=dualState,m=meterState,scale=dualScale(params,m)
  const key=[m.senseTicks,m.holdRatio,m.parasiticPct].join('/')
  if(key!==dualKey){
    dualEngine=prepareDual(m)
    dualKey=key
  }
  dualView=dualEngine.inspect(s,m.positionMilli)
  const {ranking,plan,cells,first,second,diameter,radius,midpoint}=dualView
  const {rows,frontier,single,pair}=ranking
  el('dualDecode').hidden=!(s.firstTicks===1&&s.secondTicks===29&&s.tolerance===1&&
    m.senseTicks===4&&m.holdRatio===4&&m.parasiticPct===25)
  const nm=x=>Number((x*scale.nm).toPrecision(6))+' nm'
  const fj=x=>Number((x*scale.fj).toPrecision(6))+' fJ'
  el('dualExamples').setAttribute('aria-label',tr('读数方案','Measurement examples'))
  for(const [i,[zh,en]] of dualExamples.entries())el('dualExamples').children[i].textContent=tr(zh,en)
  text('dualParts','RCₛ₀ = '+m.senseTicks+tr(' 拍',' ticks')+' · H = '+m.holdRatio+' Cₛ₀ · '+tr('寄生 ','Stray ')+m.parasiticPct+'%')
  el('dualBudget').value=s.budget
  el('dualTolerance').value=s.tolerance
  if(dualRanking!==ranking){
    const options=el('dualPlan')
    options.replaceChildren(...[...rows].sort((a,b)=>a.id-b.id).map(p=>new Option(dualLabel(p),p.id)))
    for(const id of ['dualOffsetA','dualOffsetB']){
      el(id).replaceChildren()
      for(let n=-s.tolerance;n<=s.tolerance;n++)el(id).add(new Option((n>0?'+':'')+n,n))
    }
    dualRanking=ranking
  }
  el('dualPlan').value=plan.id
  text('dualCount',rows.length+tr(' 个方案 · 前沿 ',' plans · frontier ')+frontier.length)
  for(const [id,item,title] of [['dualBestSingle',single,tr('最佳单次','Best single')],['dualBestPair',pair,tr('最佳双次','Best pair')]]){
    const b=el(id)
    b.disabled=!item
    b.setAttribute('aria-pressed',String(item===plan))
    b.innerHTML=title+(item?' · '+dualLabel(item)+'<b>'+nm(item.diameter)+'</b>':'<b>—</b>')
  }
  const worst=s.focus==='worst'
  el('dualSample').setAttribute('aria-pressed',String(!worst))
  el('dualWorst').setAttribute('aria-pressed',String(worst))
  el('dualInputs').hidden=worst
  el('dualB').hidden=!s.secondTicks
  el('dualOffsetA').value=s.firstOffset
  el('dualOffsetB').value=s.secondOffset
  el('dualU').value=m.positionMilli
  el('dualU').setAttribute('aria-valuetext',fmt(m.positionMilli/1000,3))
  text('dualPosition',fmt(m.positionMilli/1000,3))
  text('dualObservation',(worst?tr('最坏读数 ','Worst observation '):tr('当前读数 ','Observed '))+
    first+(second===null?'':' / '+second))
  el('dualRanges').innerHTML=cells.map(c=>'<span>'+(c.leftClosed?'[':'(')+fmt(c.left,7)+', '+fmt(c.right,7)+(c.rightClosed?']':')')+'</span>').join('')
  const metrics=[
    [tr('本次跨度','Observed span'),nm(diameter)],
    [tr('中点估计 ± 误差界','Midpoint ± bound'),fmt(midpoint*scale.nm,3)+' ± '+nm(radius)],
    [tr('全行程最坏跨度','Worst span'),nm(plan.diameter)],
    [tr('供能上限','Max source energy'),fj(plan.charge)],
    [tr('跨度排名','Span rank'),(rows.indexOf(plan)+1)+' / '+rows.length]]
  el('dualMetrics').innerHTML=metrics.map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+v+'</dd></div>').join('')
  const slots=[]
  for(const length of [plan.firstTicks,plan.secondTicks])if(length){
    for(let i=0;i<length;i++)slots.push('charge')
    slots.push('reset')
  }
  el('dualPulses').innerHTML=Array.from({length:PHASES},(_,i)=>'<i class="'+(slots[i]??(i<s.budget?'idle':'outside'))+'"></i>').join('')
  text('dualTimes',plan.ticks+' / '+s.budget+tr(' 拍 · ',' ticks · ')+Number((plan.ticks*scale.ns).toPrecision(6))+
    ' ns · '+tr('青色充电，橙色放空','Teal charge, orange reset'))
  const better=pair&&Math.abs(pair.diameter-single.diameter)>1e-12?
    (pair.diameter<single.diameter?tr('双次方案的最坏跨度更小。','The best pair has a smaller worst span.'):
    tr('单次方案的最坏跨度更小。','The best single has a smaller worst span.')):
    pair?tr('两类最优跨度相同。','The best spans are equal.'):tr('至少四拍才可读两次。','Two readings require at least four ticks.')
  text('dualNotes',better+tr('图中每个点代表一个方案，点击可切换。前沿上的方案无法同时降低能耗和最坏跨度。',' Each point selects a schedule. No other schedule improves both energy and worst span for a point on the frontier.'))
  plotDual(ranking,plan,scale)
}
function plotDual(ranking,plan,scale){
  const {rows,frontier}=ranking
  const logMin=Math.log10(rows[0].diameter*scale.nm)-.08
  const logMax=Math.log10(rows.at(-1).diameter*scale.nm)+.08
  const full=Math.max(...rows.map(p=>p.charge))*scale.fj*1.035
  const x=fj=>86+557*fj/full,y=log=>270-245*(log-logMin)/(logMax-logMin)
  let svg='<svg aria-hidden="true" viewBox="0 0 670 325" width="100%">'
  const grid=(a,b,c,d)=>'<path d="M'+a+' '+b+'L'+c+' '+d+'" stroke="#33586a"/>'
  const label=(a,b,v,anchor='middle')=>'<text x="'+a+'" y="'+b+'" fill="#d2e4eb" text-anchor="'+anchor+'">'+v+'</text>'
  for(let i=0;i<=3;i++){
    const value=full*i/3
    svg+=grid(x(value),23,x(value),275)+label(x(value),305,Number(value.toPrecision(3)),i===3?'end':'middle')
  }
  svg+=label(40,305,'fJ')
  for(let i=0;i<=3;i++){
    const t=logMin+(logMax-logMin)*i/3
    svg+=grid(86,y(t),643,y(t))+label(73,y(t)+6,Number((10**t).toPrecision(3)),'end')
  }
  dualPoints=rows.map(row=>({row,x:x(row.charge*scale.fj),y:y(Math.log10(row.diameter*scale.nm))}))
  const coords=dualPoints.filter(p=>frontier.includes(p.row)).map(p=>p.x+','+p.y).join(' ')
  svg+='<polyline fill="none" stroke="#fff" stroke-opacity=".8" stroke-width="1.5" points="'+coords+'"/>'
  for(const p of dualPoints){
    const title='<title>'+dualLabel(p.row)+' · '+fmt(p.row.diameter*scale.nm,3)+' nm · '+fmt(p.row.charge*scale.fj,3)+' fJ</title>'
    svg+=p.row.secondTicks?'<circle cx="'+p.x+'" cy="'+p.y+'" r="4" fill="#51e3cf" opacity=".72">'+title+'</circle>':
      '<rect x="'+(p.x-4)+'" y="'+(p.y-4)+'" width="8" height="8" fill="#ffad6b">'+title+'</rect>'
  }
  const mark=dualPoints.find(p=>p.row===plan)
  svg+='<circle cx="'+mark.x+'" cy="'+mark.y+'" r="10" fill="none" stroke="#fff" stroke-width="3"/>'
  el('dualPlot').innerHTML=svg+'</svg>'
}
new IntersectionObserver(entries=>{
  dualVisible=entries.at(-1).isIntersecting
  if(dualVisible)renderDual()
},{rootMargin:'100px'}).observe(el('dualLab'))

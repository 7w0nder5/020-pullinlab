Object.assign(strings,{
  barrierTag:['37 / 连续梁 · 能量界','37 / Continuous beam · Energy bound'],
  barrierTitle:['恒压阶跃下的长期位移上界','Long-term travel bound under a voltage step'],
  barrierIntro:['给平直、静止的梁施加恒压阶跃。初始能量为零，之后能量不增加。如果梁的最大位移首次达到 A 需要正能量，就能排除这一位移。沿曲线改变 A，查看对应的电压上限。','Apply a constant voltage step to a flat beam at rest. Its energy starts at zero and cannot increase. If the beam would need positive energy when its maximum displacement first reaches A, it cannot reach A. Vary A on the plot to read the voltage bound.'],
  barrierExport:['两条曲线 CSV','Both curves CSV'],barrierRecord:['判定记录 JSON','Decision JSON'],
  barrierEnds:['使用端部修正','Use clamp correction'],
  barrierCurve:['判据电压上限 / V','Test limit / V'],barrierLegend:['实线含端部修正 · 虚线基础界','Solid corrected · Dashed basic'],
  barrierPct:['位移界 A','Travel A'],barrierMv:['阶跃','Step'],
  barrierLimit:['取当前上限','Use limit'],barrierNext:['上限 + 1 mV','Limit + 1 mV'],
  barrierBest:['最高点','Highest'],barrierTight:['最小界','Tightest'],
  barrierChecks:['三项余量','Three margins'],
  barrierPrecise:['前两项可等于零，最后一项必须严格为正。判定使用精确分数。','The first two may be zero. The last must be strictly positive. Decisions use exact fractions.'],
  barrierMath:['系数和精确余量','Multipliers and exact margins'],
  barrierTightText:['当前电压下最小可证的整数界','Tightest verified integer bound at this voltage'],
  barrierImprovement:['端部修正对最高点的影响','Change in the peak limit'],
  barrierScope:['只适用于两端固支、恒压、能量不增且最大位移连续的模型解，在解存在期间有效。端部修正利用固支处位移和斜率为零，梁模型本身不变。界限依赖所用判据和整数网格，不能用来确定实物工作电压。','Applies while a clamped constant-voltage solution exists, with nonincreasing energy and continuous maximum displacement. The correction uses zero displacement and zero slope at the clamps without changing the beam. The bounds depend on these tests and this grid. They do not establish an operating voltage for hardware.']
})
const barrierNames={
  edge:['9.708 V · 通过','9.708 V · Pass'],next:['再加 1 mV','Add 1 mV'],plain:['基础界','Basic bound'],
  tight:['9.5 V · 最小界','9.5 V · Tightest'],low:['8 V','8 V'],tension:['无伸长','No stretching'],long:['长梁','Long beam']
}
let barrierState={...BARRIER_DEFAULT},barrierView=null,barrierData=null
function barrierChange(patch){
  barrierState=barrierSettings({...barrierState,...patch})
  renderBarrier()
}
for(const key of Object.keys(barrierNames)){
  const b=document.createElement('button')
  b.dataset.example=key
  b.onclick=()=>barrierChange(BARRIER_EXAMPLES[key])
  el('barrierExamples').append(b)
}
for(let length=220;length<=300;length+=10)el('barrierLength').add(new Option(String(length),String(length)))
el('barrierModel').onchange=e=>barrierChange({model:e.target.value})
el('barrierLength').onchange=e=>barrierChange({lengthUm:Number(e.target.value)})
el('barrierEnds').onchange=e=>barrierChange({ends:e.target.checked})
el('barrierPct').oninput=e=>barrierChange({pct:e.target.valueAsNumber})
el('barrierMv').oninput=e=>barrierChange({mv:e.target.valueAsNumber})
el('barrierLimit').onclick=()=>barrierChange({mv:barrierView.selected.limit})
el('barrierNext').onclick=()=>barrierChange({mv:barrierView.selected.limit+1})
el('barrierTight').onclick=()=>barrierChange({pct:barrierView.tight})
el('barrierBest').onclick=()=>{
  const {pct,limit}=barrierView.maxima[Number(barrierState.ends)]
  barrierChange({pct,mv:limit})
}
el('barrierExport').onclick=()=>save('barriers.csv',barrierCsv(barrierView),'text/csv')
el('barrierRecord').onclick=()=>save('barrier.json',barrierRecord(barrierView),'application/json')
el('barrierGraph').onclick=e=>{
  const svg=e.currentTarget.querySelector('svg')
  const {x}=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse())
  barrierChange({pct:Math.max(1,Math.min(79,Math.round((x-54)/7.5)))})
}
function barrierPlot({settings,curves,active,selected}){
  const x=r=>54+7.5*r.pct,y=r=>274-r.limit/50
  let svg='<svg viewBox="0 0 700 348" width="100%">'
  for(let i=0;i<=4;i++){
    const py=274-60*i
    svg+='<path stroke="#345566" d="M54 '+py+' H654"/><text x="42" y="'+(py+6)+'" text-anchor="end">'+i*3+'</text>'
    svg+='<text x="'+(54+150*i)+'" y="302" text-anchor="middle">'+20*i+'%</text>'
  }
  const py=274-settings.mv/50
  svg+='<path stroke="#f2f6f8" stroke-width="2" stroke-dasharray="4 5" d="M54 '+py+' H654"/>'
  for(const p of active)if(p.limit>=settings.mv){
    svg+='<rect x="'+(x(p)-3.4)+'" y="'+y(p)+'" width="6.8" height="'+(py-y(p))+'" fill="#55e3cf" opacity=".25"/>'
  }
  svg+=flexPolyline(curves[0],x,y,'#ffb371',true)+flexPolyline(curves[1],x,y,'#55e3cf')
  svg+='<path d="M'+x(selected)+' 34 V274" stroke="#cce0eb" stroke-dasharray="4 4"/>'+
    '<circle cx="'+x(selected)+'" cy="'+y(selected)+'" r="7" fill="#fff" stroke="#0b2432" stroke-width="2"/>'+
    '<text x="350" y="340" text-anchor="middle">'+tr('位移界 A / 初始气隙','Travel bound / initial gap')+'</text>'
  el('barrierGraph').innerHTML=svg+'</svg>'
}
function renderBarrier(){
  const s=barrierState
  if(!barrierData||barrierData.ref.model!==s.model||barrierData.ref.lengthUm!==s.lengthUm)
    barrierData=barrierFamily(FLEX_DATA,BARRIER_DATA,s.model,s.lengthUm)
  barrierView=barrierStudy(barrierData,s)
  const {selected,result,maxima,tight}=barrierView
  el('barrierExamples').setAttribute('aria-label',tr('判据示例','Bound examples'))
  for(const b of el('barrierExamples').children){
    const key=b.dataset.example
    b.textContent=tr(...barrierNames[key])
    b.setAttribute('aria-pressed',Object.entries(BARRIER_EXAMPLES[key]).every(([k,v])=>s[k]===v))
  }
  el('barrierModel').value=s.model
  el('barrierLength').value=s.lengthUm
  el('barrierEnds').checked=s.ends
  el('barrierPct').value=s.pct
  el('barrierMv').value=s.mv
  el('barrierTight').disabled=tight===null
  text('barrierPctText',s.pct+'% g')
  text('barrierMvText',s.mv+' mV')
  el('barrierPct').setAttribute('aria-valuetext',s.pct+'%')
  el('barrierMv').setAttribute('aria-valuetext',s.mv+' mV')
  barrierPlot(barrierView)
  el('barrierVerdict').dataset.proved=result.proved
  text('barrierVerdict',result.proved?tr('已排除达到 ','Cannot reach ')+s.pct+'% g':
    tr('当前判据无结论','Selected test inconclusive'))
  text('barrierMeaning',result.proved?
    tr('在模型假设下，梁上每一点朝电极方向的位移都严格小于当前界。','Under the model assumptions, travel toward the electrode stays strictly below this bound at every point.'):
    tr('至少一项余量没有通过。单凭这个结果无法判断梁是否会达到该位置。','At least one margin failed. This alone cannot tell whether the beam will reach this position.'))
  text('barrierCut',s.pct+'% g · '+tr('本档上限 ','Limit ')+selected.limit+' mV')
  const labels=[tr('弯曲','Bending'),tr('轴向','Axial'),tr('势能','Potential')]
  const margins=el('barrierMargins')
  margins.replaceChildren()
  for(const [i,value] of result.margins.entries()){
    const row=document.createElement('div')
    row.dataset.pass=result.checks[i]
    const digits=value!==0&&Math.abs(value)<.001?value.toExponential(3):fmt(value,5)
    row.innerHTML='<dt>'+labels[i]+'</dt><dd>'+digits+' · '+
      (result.checks[i]?tr('通过','Pass'):tr('未通过','Fail'))+'</dd>'
    margins.append(row)
  }
  text('barrierConstants',['c','d','ℓ','S₀'].map((k,i)=>k+' = '+fmt(selected.values[i]/1e6,6)).join(' · '))
  el('barrierFractions').innerHTML=result.exact.margins.map(x=>'<li>'+x+'</li>').join('')
  text('barrierSmallest',tight===null?
    tr('1% 至 79% 之间没有通过的档位。','No tested bound from 1% through 79% passed.'):
    s.mv+' mV · '+tr('全梁最大位移低于 ','Maximum travel below ')+tight+'% g')
  text('barrierGain',maxima[0].limit+' → '+maxima[1].limit+' mV · +'+(maxima[1].limit-maxima[0].limit)+' mV')
}

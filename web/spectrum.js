Object.assign(strings,{
  spectrumTag:['35 / 固支梁 · 频率与读出','35 / Clamped beam · Frequency and readout'],
  spectrumTitle:['为什么整片电极会漏掉第二阶振动？','Why does a full electrode miss the second mode?'],
  spectrumIntro:['选择一个振型，移动读出电极的分界，比较左右信号的和与差。四个频率都除以这根梁的零偏基频。改变中点位移，观察第一阶如何在吸合点降到零。','Select a mode and move the electrode split to compare the sum and difference signals. All frequencies use the zero-bias fundamental of this beam as their unit. Move the midpoint to see the first mode soften to zero at pull-in.'],
  spectrumExport:['四阶频率 CSV','Four modes CSV'],spectrumProfile:['振型 CSV','Shape CSV'],
  spectrumSpatial:['沿梁位置 s','Position s'],spectrumSpatialKey:['实线振型 · 虚线灵敏度','Solid mode · Dashed sensitivity'],
  spectrumSplit:['电极分界','Split'],
  spectrumLaw:['第一阶频率比','Fundamental ratio'],spectrumLawKey:['实线求解 · 虚线四次方根','Solid solution · Dashed fourth root'],
  spectrumLevel:['中点 / 临界位移','Midpoint / critical'],
  spectrumScope:['直流偏压覆盖全梁。假设质量均匀，忽略阻尼、边缘场和读出负载。振型沿梁的均方值为 1，左端第一瓣取正。信号是单位模态位移下的归一化电容变化。频率比来自小振动模型，未用动态实测校准。','Uniform DC bias and mass. Damping, fringe fields and readout loading are omitted. Each mode has unit mean square and a positive first lobe on the left. Signals are normalized capacitance changes per unit modal displacement. Small-signal frequency ratios have no dynamic measurement calibration.']
})
let spectrumState={...SPECTRUM_DEFAULT},spectrumView=null
const spectrumNames={
  odd:['第二阶抵消','Mode 2 cancellation'],even:['第一阶叠加','Mode 1 addition'],offset:['分界偏移','Offset split'],
  limit:['接近吸合','Near pull-in'],neutral:['临界点','At the fold'],fourth:['第四阶','Mode 4'],zero:['零偏压','Zero bias']
}
function spectrumChange(patch){
  spectrumState=spectrumSettings({...spectrumState,...patch})
  renderSpectrum()
}
for(const key of Object.keys(spectrumNames)){
  const b=document.createElement('button')
  b.dataset.example=key
  b.onclick=()=>spectrumChange(SPECTRUM_EXAMPLES[key])
  el('spectrumExamples').append(b)
}
for(let mode=1;mode<=4;mode++){
  const b=document.createElement('button')
  b.onclick=()=>spectrumChange({mode})
  el('spectrumModes').append(b)
}
for(let l=220;l<=300;l+=10)el('spectrumLength').add(new Option(String(l),String(l)))
el('spectrumModel').onchange=e=>spectrumChange({model:e.target.value})
el('spectrumLength').onchange=e=>spectrumChange({lengthUm:Number(e.target.value)})
el('spectrumSplit').oninput=e=>spectrumChange({splitPct:e.target.valueAsNumber})
el('spectrumLevel').oninput=e=>spectrumChange({level:SPECTRUM_LEVELS[e.target.valueAsNumber]})
el('spectrumExport').onclick=()=>save('spectrum.csv',spectrumCsv(spectrumView),'text/csv')
el('spectrumProfile').onclick=()=>save('shape.csv',spectrumShapeCsv(spectrumView),'text/csv')
el('spectrumFold').onclick=()=>{
  const {model,lengthUm}=spectrumState
  flexStateView=flexSettings({model,lengthUm,order:12,midpointPct:null})
  renderFlex()
  jumpLab('flex')
}
function spectrumX(e){
  const svg=e.currentTarget.querySelector('svg')
  return new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse()).x
}
function spectrumDrag(e){
  const splitPct=Math.max(0,Math.min(100,Math.round((spectrumX(e)-56)/4.6)))
  if(splitPct!==spectrumState.splitPct)spectrumChange({splitPct})
}
el('spectrumShape').onpointerdown=e=>{
  if(!e.isPrimary||e.button!==0)return
  e.currentTarget.setPointerCapture(e.pointerId)
  spectrumDrag(e)
}
el('spectrumShape').onpointermove=e=>{
  if(e.currentTarget.hasPointerCapture(e.pointerId))spectrumDrag(e)
}
const spectrumLogX=margin=>56-450*Math.log10(margin)/11
el('spectrumScaling').onclick=e=>{
  const px=spectrumX(e)
  const distance=r=>Math.abs(px-spectrumLogX(r.deficit))
  const rows=spectrumView.family.points.slice(0,-1)
  spectrumChange({level:rows.reduce((a,b)=>distance(a)<distance(b)?a:b).level})
}

function spectrumSpatialPlot({shape,settings}){
  const limit=Math.ceil(Math.max(...shape.flatMap(p=>[Math.abs(p.shape),Math.abs(p.sensitivity)])))
  const x=p=>56+460*p.s,y=v=>116-91*v/limit,split=56+4.6*settings.splitPct
  let svg='<svg viewBox="0 0 552 273" width="100%">'
  for(const v of [-limit,0,limit]){
    svg+='<path d="M56 '+y(v)+' H516" stroke="#446071"/><text x="44" y="'+(y(v)+6)+'" text-anchor="end">'+v+'</text>'
  }
  svg+='<rect x="56" y="25" width="'+(split-56)+'" height="182" fill="#55e3cf" opacity=".08"/>'+
    '<rect x="'+split+'" y="25" width="'+(516-split)+'" height="182" fill="#c4b4ff" opacity=".11"/>'
  svg+=flexPolyline(shape,x,p=>y(p.shape),'#55e3cf')
  svg+=flexPolyline(shape,x,p=>y(p.sensitivity),'#ffb371',true)
  svg+='<path stroke="#55e3cf" stroke-width="8" d="M56 222 H'+split+'"/>'+
    '<path stroke="#c4b4ff" stroke-width="8" d="M'+split+' 222 H516"/>'+
    '<path d="M'+split+' 16 V226" stroke="white" stroke-width="2"/>'+
    '<circle cx="'+split+'" cy="222" r="7" fill="white"/>'
  for(const pct of [0,25,50,75,100])svg+='<text x="'+(56+4.6*pct)+'" y="258" text-anchor="middle">'+pct+'%</text>'
  el('spectrumShape').innerHTML=svg+'</svg>'
}
function spectrumScalingPlot({family,selected}){
  const rows=family.points.slice(0,-1)
  const x=p=>spectrumLogX(p.deficit),y=r=>55-65*Math.log10(r)
  let svg='<svg viewBox="0 0 552 273" width="100%">'
  for(const v of [1,.1,.01]){
    svg+='<path stroke="#446071" d="M56 '+y(v)+' H506"/><text x="48" y="'+(y(v)+5)+'" text-anchor="end">'+v+'</text>'
  }
  for(const exponent of [0,2,4,6,8,10]){
    const px=spectrumLogX(10**-exponent)
    svg+='<text x="'+px+'" y="231" text-anchor="middle">'+(exponent?'1e−'+exponent:'1')+'</text>'
  }
  svg+='<text x="276" y="265" text-anchor="middle">'+tr('相对电压裕量 δ','Relative voltage margin δ')+'</text>'
  svg+=flexPolyline(rows,x,p=>y(p.modes[0].ratio),'#55e3cf')
  svg+=flexPolyline(rows,x,p=>y(p.estimate),'#ffb371',true)
  for(const r of rows)svg+='<circle cx="'+x(r)+'" cy="'+y(r.modes[0].ratio)+'" r="3" fill="#55e3cf"/>'
  if(selected.deficit){
    const px=x(selected),py=y(selected.modes[0].ratio)
    svg+='<path stroke="white" stroke-dasharray="4 4" fill="none" d="M56 '+py+' H'+px+' V209"/>'+
      '<circle cx="'+px+'" cy="'+py+'" r="6" fill="white" stroke="#143447" stroke-width="2"/>'
  }else svg+='<text x="500" y="32" text-anchor="end">'+tr('零点在对数图外','Zero is off the log scale')+'</text>'
  el('spectrumScaling').innerHTML=svg+'</svg>'
}
function spectrumList(id,entries){
  el(id).innerHTML=entries.map(([key,val])=>'<div><dt>'+key+'</dt><dd>'+val+'</dd></div>').join('')
}
function renderSpectrum(){
  spectrumView=spectrumStudy(FLEX_DATA,spectrumState,spectrumView?.family)
  const {settings:s,selected:r,branch:b,family,signal:g}=spectrumView
  el('spectrumModel').value=s.model
  el('spectrumLength').value=s.lengthUm
  text('spectrumFold',tr('查看第 17 区吸合点 · ','Open fold in 17 · ')+fmt(family.fold.voltage,6)+' V')
  el('spectrumExamples').setAttribute('aria-label',tr('实验示例','Examples'))
  for(const button of el('spectrumExamples').children){
    const key=button.dataset.example
    button.textContent=tr(...spectrumNames[key])
    button.setAttribute('aria-pressed',Object.entries(SPECTRUM_EXAMPLES[key]).every(([k,v])=>s[k]===v))
  }
  const modes=el('spectrumModes')
  modes.setAttribute('aria-label',tr('阶次与频率比','Modes and frequency ratios'))
  for(const [i,m] of r.modes.entries()){
    const button=modes.children[i]
    button.innerHTML=tr('第 '+(i+1)+' 阶','Mode '+(i+1))+' · '+
      (m.odd?tr('反对称','Odd'):tr('对称','Even'))+'<b>'+fmt(m.ratio,6)+'</b>'
    button.setAttribute('aria-pressed',i+1===s.mode)
  }
  el('spectrumSplit').value=s.splitPct
  text('spectrumPercent',s.splitPct+'%')
  el('spectrumLevel').value=SPECTRUM_LEVELS.indexOf(s.level)
  el('spectrumLevel').setAttribute('aria-valuetext',s.level/1000+'%')
  text('spectrumLevelText',s.level/1000+'%')
  spectrumSpatialPlot(spectrumView)
  spectrumScalingPlot(spectrumView)
  spectrumList('spectrumSignals',[
    [tr('左侧 L','Left L'),fmt(g.left,6)],[tr('右侧 R','Right R'),fmt(g.right,6)],
    [tr('和 L + R','Sum L + R'),fmt(g.sum,6)],[tr('差 L − R','Diff L − R'),fmt(g.difference,6)]
  ])
  spectrumList('spectrumValues',[
    [tr('裕量 δ','Margin δ'),r.deficit?r.deficit.toExponential(3):'0'],
    [tr('基频比','Fundamental'),fmt(r.modes[0].ratio,6)],
    [tr('近似值','Estimate'),fmt(r.estimate,6)],
    [tr('对数斜率','Log slope'),r.exponent===null?'—':fmt(r.exponent,6)]
  ])
  text('spectrumParity',b.odd?tr('反对称振动 · 整片求和为零','Odd mode · The full electrode cancels'):
    tr('对称振动 · 居中时差分为零','Even mode · A centered split cancels the difference'))
  text('spectrumReason',(b.odd?
    tr('左右镜像位置的信号反号。移动分界可以改变差分读数，整片信号仍为零。','Mirror points have opposite signs. Moving the split changes the difference while the sum remains zero.'):
    tr('左右镜像位置同号。移动分界后，两侧积分一般不同。','Mirror points share the same sign. Moving the split generally unbalances the integrals.'))+
    tr(' 当前差分对分界位置的导数为 ',' The local derivative of L − R with respect to the split fraction is ')+fmt(g.slope,6)+tr('。','.'))
  text('spectrumPoint',tr('偏压 ','Bias ')+fmt(r.point.voltage,7)+' V · '+fmt(100*r.point.u,5)+'% g')
  text('spectrumApprox',r.deficit?
    tr('令 δ = 1 − V/Vπ。基频比近似为 ','With δ = 1 − V/Vπ the estimate is ')+fmt(family.factor,5)+' δ¹⁄⁴'+
    tr('，相对偏差为 ','. Relative error ')+fmt(100*(r.estimate/r.modes[0].ratio-1),5)+'%'+
    tr('。斜率取相邻的两个正裕量点。','. The slope uses adjacent positive margins.'):
    tr('在吸合点，基频和电压裕量都为零。对数和相对偏差在此无定义。','At pull-in, both the fundamental and the margin vanish. The logarithms and relative error are undefined here.'))
}

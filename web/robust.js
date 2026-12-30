Object.assign(strings,{
  robustTag:['38 / 材料参数 · 配对与范围','38 / Material parameters · Pairs and ranges'],
  robustTitle:['模量与预应力配对后的电压上限','Voltage limits for paired modulus and stress'],
  robustIntro:['第 18 区的 12 项模型拟合出十对模量和预应力。若把两项各自的极值任意组合，得到的点可能远离全部拟合点。比较全部梁长的拟合结果、十对参数的凸包和两项独立取值的矩形。','The 12-term fits in section 18 give ten pairs of modulus and stress. Two values can each be in range yet land far from every fit when combined. Compare the full fit, the convex hull of all ten pairs and their rectangular ranges.'],
  robustExport:['位移界 CSV','Limits CSV'],robustWitness:['参数与余量 CSV','Fits and margins CSV'],
  robustLength:['梁长上限 / µm','Max length / µm'],robustFit:['查看参数','Inspect fit'],
  robustLocate:['查看留出误差 ↗','Held error ↗'],
  robustPairs:['预应力 σ / MPa','Stress σ / MPa'],robustPairKey:['填色为凸包 · 虚框为矩形','Filled hull · Dashed box'],
  robustLimits:['本档上限与十组最低值之差 / mV','Limit above the paired minimum / mV'],
  robustLimitsKey:['1–9 为留出编号','1–9 are held fits'],
  robustWorst:['选最低项','Select minimum'],robustHighest:['取凸包最高点','Use hull peak'],
  robustBeyond:['本档凸包上限 + 1 mV','Hull limit + 1 mV'],
  robustScope:['固定一种梁模型和同一位移界。每对参数可用不同系数证明势能为正。恢复物理单位后势能随模量与预应力线性变化，因而十点的凸组合也满足。相同材料和截面下缩短梁长会增强该界。范围只反映所选静态拟合，不代表统计置信区间或实物额定值。','Use one beam model and the same travel bound for all ten fits. Each pair can use different proof coefficients. In physical units the potential is affine in modulus and stress, so positivity extends to every convex combination. Shorter beams of the same material and section retain the bound. These ranges describe the selected fits only. They are neither confidence intervals nor hardware ratings.']
})
let robustState={...ROBUST_DEFAULT},robustView=null
const robustNames={
  paired:['保留配对','Keep pairs'],corner:['拼接最小值','Combine minima'],next:['再加 1 mV','Add 1 mV'],
  shift:['改变位移界','Change travel'],middle:['留出 260 µm','Omit 260 µm'],tie:['两项并列','Tied limits'],long:['长梁','Long beam']
}
function robustChange(patch){
  robustState=robustSettings({...robustState,...patch})
  renderRobust()
}
for(const key of Object.keys(robustNames)){
  const b=document.createElement('button')
  b.dataset.example=key
  b.onclick=()=>robustChange(ROBUST_EXAMPLES[key])
  el('robustExamples').append(b)
}
for(let length=220;length<=300;length+=10)el('robustLength').add(new Option(String(length),String(length)))
for(let i=0;i<=10;i++)el('robustFit').add(new Option('',String(i)))
el('robustModel').onchange=e=>robustChange({model:e.target.value})
el('robustLength').onchange=e=>robustChange({lengthUm:Number(e.target.value)})
el('robustFit').onchange=e=>robustChange({fit:Number(e.target.value)})
el('robustPct').oninput=e=>robustChange({pct:e.target.valueAsNumber})
el('robustMv').oninput=e=>robustChange({mv:e.target.valueAsNumber})
el('robustWorst').onclick=()=>robustChange({fit:robustView.test.point.limiting[0]})
el('robustHighest').onclick=()=>{
  const r=robustView.family.peaks.paired
  robustChange({pct:r.pct,mv:r.paired,fit:r.limiting[0]})
}
el('robustBeyond').onclick=()=>robustChange({mv:robustView.test.point.paired+1})
el('robustExport').onclick=()=>save('paired-bounds.csv',robustCsv(robustView),'text/csv')
el('robustWitness').onclick=()=>save('material-checks.csv',robustFitCsv(robustView),'text/csv')
el('robustLocate').onclick=()=>{
  const {model,omit}=robustView.selected.ref
  if(omit===null)return
  refitView=refitSettings({model,order:12,lengthUm:omit})
  renderRefit()
  jumpLab('refit')
}
function robustLabel(r){
  return r.id===0?tr('0 · 全组','0 · Full'):r.id===10?tr('× · 矩形左下角','× · Lower corner'):
    r.id+tr(' · 留出 ',' · Omit ')+r.omit+' µm'
}
function robustScatterPlot({family,settings}){
  const {fits,hull}=family
  const a=fits[10],b=Math.max(...fits.map(r=>r.youngGpa)),h=Math.max(...fits.map(r=>r.stressMpa))
  const x=r=>85+411*(r.youngGpa-a.youngGpa)/(b-a.youngGpa)
  const y=r=>219-188*(r.stressMpa-a.stressMpa)/(h-a.stressMpa)
  let svg='<svg viewBox="0 0 552 292" width="100%">'+
    '<rect x="85" y="31" width="411" height="188" fill="none" stroke="#a6bfc7" stroke-dasharray="6 4"/>'+
    '<polygon points="'+hull.map(i=>x(fits[i])+','+y(fits[i])).join(' ')+'" fill="#55e3cf" fill-opacity=".24" stroke="#55e3cf" stroke-width="2"/>'
  for(const i of [0,.5,1]){
    svg+='<text x="'+(85+i*411)+'" y="251" text-anchor="middle">'+fmt(a.youngGpa+i*(b-a.youngGpa),2)+'</text>'+
      '<text x="64" y="'+(225-i*188)+'" text-anchor="end">'+fmt(a.stressMpa+i*(h-a.stressMpa),3)+'</text>'
  }
  svg+='<text x="289" y="285" text-anchor="middle">E / GPa</text>'
  for(const r of fits){
    const px=x(r),py=y(r)
    svg+=r.id===10?'<path stroke="#ffb371" stroke-width="4" d="M77 211 L93 227 M77 227 L93 211"/>':
      '<circle cx="'+px+'" cy="'+py+'" r="'+(r.id?5:7)+'" fill="'+(r.id?'#55e3cf':'#c4b4ff')+'" stroke="#102f40"/>'
  }
  const selected=fits[settings.fit]
  svg+='<circle cx="'+x(selected)+'" cy="'+y(selected)+'" r="11" fill="none" stroke="white" stroke-width="2.5"/>'
  const host=el('robustScatter')
  host.innerHTML=svg+'</svg>'
  host.onclick=e=>{
    const chart=host.querySelector('svg')
    const point=new DOMPoint(e.clientX,e.clientY).matrixTransform(chart.getScreenCTM().inverse())
    const dist=r=>Math.hypot(x(r)-point.x,y(r)-point.y)
    robustChange({fit:fits.reduce((a,b)=>dist(a)<=dist(b)?a:b).id})
  }
}
function robustBarPlot({settings,test:{point}}){
  const changes=point.limits.slice(0,10).map(v=>v-point.paired)
  const top=Math.max(1,...changes)
  let svg='<svg viewBox="0 0 552 292" width="100%">'
  for(let i=0;i<10;i++){
    const x=15+i*53,h=changes[i]*163/top
    const color=i===0?'#c4b4ff':changes[i]?'#55e3cf':'#ffb371'
    if(i===settings.fit)svg+='<rect x="'+(x-4)+'" y="14" width="48" height="245" rx="6" fill="none" stroke="white" stroke-width="2"/>'
    svg+='<rect x="'+x+'" y="'+(214-h)+'" width="40" height="'+(h+4)+'" rx="2" fill="'+color+'"/>'+
      '<text x="'+(x+20)+'" y="'+(201-h)+'" text-anchor="middle">'+changes[i]+'</text>'+
      '<text x="'+(x+20)+'" y="247" text-anchor="middle">'+i+'</text>'
  }
  svg+='<text x="276" y="284" text-anchor="middle">'+tr('编号 · 0 为全组','Fit ID · 0 uses all lengths')+'</text>'
  const host=el('robustBars')
  host.innerHTML=svg+'</svg>'
  host.onclick=e=>{
    const chart=host.querySelector('svg')
    const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(chart.getScreenCTM().inverse())
    robustChange({fit:Math.min(9,Math.max(0,Math.round((p.x-35)/53)))})
  }
}
function renderRobust(){
  robustView=robustStudy(REFIT_DATA,ROBUST_DATA,robustState)
  const {settings:s,family:f,test,selected,tight}=robustView
  const r=selected.ref,p=test.point
  el('robustExamples').setAttribute('aria-label',tr('参数示例','Material examples'))
  for(const b of el('robustExamples').children){
    const key=b.dataset.example
    b.textContent=tr(...robustNames[key])
    b.setAttribute('aria-pressed',Object.entries(ROBUST_EXAMPLES[key]).every(([k,v])=>s[k]===v))
  }
  el('robustLength').value=s.lengthUm
  el('robustModel').value=s.model
  for(const fit of f.fits)el('robustFit').options[fit.id].textContent=robustLabel(fit)
  el('robustFit').value=s.fit
  el('robustLocate').disabled=r.omit===null
  for(const [name,v,label] of [['robustMv',s.mv,s.mv+' mV'],['robustPct',s.pct,s.pct+'% g']]){
    el(name).value=v
    el(name).setAttribute('aria-valuetext',label)
    text(name+'Text',label)
  }
  el('robustSummary').innerHTML=[
    ['full',tr('全组拟合','Full fit')],['paired',tr('配对凸包','Paired hull')],['corner',tr('独立矩形','Independent box')]
  ].map(([key,label])=>'<div data-pass="'+test[key]+'"><span>'+label+'</span><b>'+p[key]+' mV</b><span>'+
    (test[key]?tr('通过','Pass'):tr('无结论','Inconclusive'))+'</span></div>').join('')
  robustScatterPlot(robustView)
  robustBarPlot(robustView)
  text('robustMaterial','E = '+fmt(r.youngGpa,4)+' GPa · σ = '+fmt(r.stressMpa,5)+' MPa')
  text('robustDelta',tr('限制上限的编号 ','Limiting IDs ')+p.limiting.join(' / ')+tr(' · 凸包比矩形高 ',' · Hull exceeds box by ')+(p.paired-p.corner)+' mV')
  text('robustSelected',robustLabel(r)+' · '+selected.limit+' mV')
  const a=f.fits[f.lowE].omit,b=f.fits[f.lowS].omit
  text('robustSource',(selected.result.proved?tr('本点通过。','This point passes. '):tr('本点无结论。','Inconclusive at this point. '))+
    tr('矩形左下角的模量来自留出 '+a+' µm 的拟合，预应力来自留出 '+b+' µm 的拟合。','The lower corner combines modulus from the fit omitting '+a+' µm and stress from the fit omitting '+b+' µm.'))
  text('robustBound',tight===null?tr('凸包没有通过的档位','No passing hull bound'):
    tr('凸包最小可证界 · ','Tightest hull bound · ')+tight+'% g')
  text('robustMeaning',tr('本档十组中通过 ','Passing fits here ')+test.witnesses.slice(0,10).filter(w=>w.result.proved).length+
    '/10 · '+tr('全组上限比凸包高 ','Full fit exceeds hull by ')+(p.full-p.paired)+' mV'+
    tr('。判据未通过时，不能据此断定梁会触限。','. An inconclusive test cannot predict a stop.'))
}

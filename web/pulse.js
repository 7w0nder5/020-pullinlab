Object.assign(strings,{
  pulseTag:['41 / 连续梁 · 单脉冲与放电','41 / Continuous beam · Pulse and discharge'],
  pulseTitle:['脉宽与被动放电下的位移界','Travel bound for a pulse followed by passive discharge'],
  pulseIntro:['梁起初平直、静止且未充电。经电阻 R 接入一次恒压，随后只允许被动放电。比较十组材料参数都能通过的电压上限。点左图改变脉宽，观察上限和储能分支的变化。','Start with a flat, uncharged beam at rest. Apply a constant voltage once through R, then allow only passive discharge. Check the voltage limit common to all ten material pairs. Select a pulse width on the left to see how the voltage and energy bounds change.'],
  pulseLength:['梁长 / µm','Length / µm'],pulseExport:['位移界 CSV','Travel CSV'],pulseTiming:['脉宽 CSV','Timing CSV'],
  pulseSave:['判定记录','Save proof'],pulseLast:['最后通过的一格','Last passing tick'],
  pulseNext:['再宽一格','Add one tick'],pulseLocate:['查限制材料 ↗','Inspect fit ↗'],
  pulseCurve:['可证电压上限 / V','Certified limit / V'],pulseLegend:['青色联合 · 橙色分开','Teal joint · Orange separate'],
  pulseStorage:['机械能因子 F','Mechanical factor F'],pulseStorageKey:['虚线为分支交点','Dashed at branch change'],
  pulseWidth:['脉宽 / 格','Pulse ticks'],pulseMv:['源电压','Supply'],
  pulseShunt:['并联电容 / Cg₀','Shunt / Cg₀'],
  pulseScope:['Cg₀ 为平直梁的初始电容。每格为 R Cg₀ 的 1/1024。上界适用于模型解存在期间的通电和被动放电阶段。左图在 24 V 处截顶，零脉宽没有有限电压上限。未计外扰、再次充电和开关注能。','Cg₀ is the initial beam capacitance. One tick equals R Cg₀ / 1024. Bounds cover charging and passive discharge while the solution exists. The left plot clips at 24 V. A zero-width pulse has no finite limit. Disturbances, recharging and switch energy injection are excluded.']
})
let pulseState={...PULSE_DEFAULT},pulseView=null
const pulseNames={
  edge:['14.761 V','14.761 V'],next:['加 1 mV','Add 1 mV'],delay:['12 V 末格','Last tick at 12 V'],
  noShunt:['移除并联电容','No shunt'],long:['任意脉宽','Any duration'],thin:['长梁','Long beam'],stress:['不计伸长','No stretching']
}
function pulseChange(patch){
  pulseState=pulseSettings({...pulseState,...patch})
  renderPulse()
}
for(const key of Object.keys(pulseNames)){
  const b=document.createElement('button')
  b.dataset.example=key
  b.onclick=()=>pulseChange(PULSE_EXAMPLES[key])
  el('pulseExamples').append(b)
}
for(let n=220;n<=300;n+=10)el('pulseLength').add(new Option(String(n),String(n)))
el('pulseModel').onchange=e=>pulseChange({model:e.target.value})
el('pulseLength').onchange=e=>pulseChange({lengthUm:Number(e.target.value)})
for(const [key,id] of [['width','Width'],['pct','Pct'],['mv','Mv'],['shuntPct','Shunt']])
  el('pulse'+id).oninput=e=>pulseChange({[key]:e.target.valueAsNumber})
el('pulseLast').onclick=()=>{if(pulseView.last!==null)pulseChange({width:pulseView.last})}
el('pulseNext').onclick=()=>{if(pulseState.width<8192)pulseChange({width:pulseState.width+1})}
el('pulseExport').onclick=()=>save('pulse-bounds.csv',pulseCsv(pulseView),'text/csv')
el('pulseTiming').onclick=()=>save('pulse-timing.csv',pulseTimingCsv(pulseView),'text/csv')
el('pulseSave').onclick=()=>save('pulse.json',pulseRecord(pulseView),'application/json')
el('pulseLocate').onclick=()=>{
  const {model,lengthUm,pct}=pulseState
  const fit=pulseView.chosen.joint.limiting[0]
  robustChange({model,lengthUm,pct,fit})
  jumpLab('robustLab')
}
function pulseAxes(xLabel,xAt,yAt){
  let svg='<svg viewBox="0 0 552 282" width="100%">'
  for(let i=0;i<=4;i++){
    const x=70+112*i,y=222-50*i
    svg+='<path d="M70 '+y+' H518 M'+x+' 22 V222" stroke="#365467" fill="none"/>'+
      '<text x="'+x+'" y="246" text-anchor="middle">'+xAt(i/4)+'</text>'+
      '<text x="60" y="'+(y+5)+'" text-anchor="end">'+yAt(i/4)+'</text>'
  }
  return svg+'<text x="294" y="277" text-anchor="middle">'+xLabel+'</text>'
}
function pulseChart(view){
  const {settings:s,chosen:{budget:b}}=view
  const rows=pulseSchedule(view)
  let svg=pulseAxes(tr('通电时长 / (R Cg₀)','Duration / (R Cg₀)'),x=>8*x,y=>24*y)
  const x=n=>70+448*n/8192,y=v=>222-200*Math.min(v??24000,24000)/24000
  for(const key of ['base','joint']){
    svg+='<polyline fill="none" stroke="'+(key==='joint'?'#55e3cf':'#ffb371')+'" stroke-width="3" points="'+
      rows.map(r=>x(r.width)+','+y(r[key])).join(' ')+'"/>'
  }
  svg+='<path d="M70 '+y(s.mv)+' H518 M'+x(s.width)+' 22 V222" stroke="#fff" stroke-dasharray="4 4"/>'+
    '<circle cx="'+x(s.width)+'" cy="'+y(s.mv)+'" r="5" stroke="#0a202f" fill="white" stroke-width="2"/>'
  const chart=el('pulseGraph')
  chart.innerHTML=svg+'</svg>'
  chart.onclick=e=>{
    const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(chart.querySelector('svg').getScreenCTM().inverse())
    pulseChange({width:Math.max(0,Math.min(8192,Math.round((p.x-70)*8192/448)))})
  }
  const u=z=>70+448*z/b.ca,v=f=>222-200*f/(b.ca-b.c0)
  const curve=Array.from({length:121},(_,i)=>{
    const q=i/120*b.ca
    const f=q<=b.c0?q*q*(1/b.c0-1/b.ca):2*q-b.c0-q*q/b.ca
    return u(q)+','+v(f)
  }).join(' ')
  svg=pulseAxes(tr('归一化电荷上界 Z','Normalized charge bound Z'),x=>fmt(x*b.ca,2),y=>fmt(y*(b.ca-b.c0),3))
  svg+='<path d="M'+u(b.c0)+' 22 V222" stroke="#ffb371" stroke-width="2.5" stroke-dasharray="5 4"/>'+
    '<polygon points="70,222 '+curve+' 518,222" fill="#55e3cf" opacity=".12"/>'+
    '<polyline points="'+curve+'" fill="none" stroke="#55e3cf" stroke-width="3"/>'+
    '<path d="M70 '+v(b.factor)+' H'+u(b.charge)+' V222" fill="none" stroke="white" stroke-dasharray="4 4"/>'+
    '<circle cx="'+u(b.charge)+'" cy="'+v(b.factor)+'" r="5" stroke="#0a202f" fill="white" stroke-width="2"/>'
  el('pulseEnvelope').innerHTML=svg+'</svg>'
}
function renderPulse(){
  pulseView=pulseStudy(REFIT_DATA,PULSE_DATA,pulseState)
  const {settings:s,chosen:{base,joint,budget:b},last,forever,tight,baseLast}=pulseView
  el('pulseExamples').setAttribute('aria-label',tr('脉宽示例','Pulse examples'))
  for(const b of el('pulseExamples').children){
    const key=b.dataset.example
    b.textContent=tr(...pulseNames[key])
    b.setAttribute('aria-pressed',Object.entries(PULSE_EXAMPLES[key]).every(([k,v])=>s[k]===v))
  }
  el('pulseModel').value=s.model
  el('pulseLength').value=s.lengthUm
  el('pulseLast').disabled=last===null
  el('pulseNext').disabled=s.width===8192
  for(const [name,v,suffix] of [['Width',s.width,''],['Mv',s.mv,' mV'],['Pct',s.pct,'% g'],['Shunt',s.shuntPct,'%']]){
    const input=el('pulse'+name)
    input.value=v
    input.setAttribute('aria-valuetext',v+suffix)
    text(input.id+'Text',v+suffix)
  }
  el('pulseSummary').innerHTML=[
    [tr('分开估计','Separate'),base.limit,base.proved],
    [tr('联合估计','Joint'),joint.limit,joint.proved],
    [tr('任意脉宽','Any width'),forever,s.mv<=forever]
  ].map(([label,limit,pass])=>'<div data-pass="'+pass+'"><span>'+label+'</span><b>'+(limit===null?'∞':limit+' mV')+
    '</b><span>'+(pass?tr('通过','Pass'):tr('无结论','Inconclusive'))+'</span></div>').join('')
  pulseChart(pulseView)
  const name=n=>n===null?tr('任意时长','Any duration'):n===8192?tr('至少 8192 格','At least 8192 ticks'):n+tr(' 格',' ticks')
  text('pulseDuration',tr('联合脉宽界 · ','Joint width bound · ')+name(last))
  text('pulseEnergy','Z ≈ '+fmt(b.charge,5)+' · F ≈ '+fmt(b.factor,6))
  text('pulseConclusion',joint.proved?tr('排除达到 ','Travel stays below ')+s.pct+'% g':tr('当前档位无结论','Inconclusive at this bound'))
  text('pulseText',tr('限制材料 ','Limiting fits ')+joint.limiting.join(' / ')+tr(' · 分开估计的脉宽界 ',' · Separate width bound ')+name(baseLast))
  text('pulseTight',tight===null?tr('79 档均无结论','All 79 tests inconclusive'):tr('最小可证位移界 · ','Tightest certified travel · ')+tight+'% g')
  text('pulseBranch',(b.low?tr('电荷上界在初段','Charge bound in the early branch'):tr('电荷上界在后段','Charge bound in the late branch'))+
    ' · c₀ = '+fmt(b.c0,2)+' · cₐ = '+fmt(b.ca,3))
}

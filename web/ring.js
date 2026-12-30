Object.assign(strings,{
  ringTag:['36 / 固支梁 · 非线性瞬态','36 / Clamped beam · Nonlinear transient'],
  ringTitle:['不同振型阶数下的梁中点轨迹','Midpoint response versus mode count'],
  ringIntro:['在静止梁上施加电压阶跃。比较只用第一阶和保留多阶时的中点运动。先看 92.5% 的结果，再在 92.4% 下比较四项与六项。','Apply a voltage step to a beam at rest. Compare midpoint motion for one mode and several modes. Start at 92.5%, then compare four and six terms at 92.4%.'],
  ringExport:['两条轨迹 CSV','Both traces CSV'],ringProfileExport:['当前梁形 CSV','Current shape CSV'],
  ringTerms:['对称振型数','Even modes'],ringDrive:['阶跃 / Vπ','Step / Vπ'],ringDamping:['基频阻尼比','Unbiased damping ratio'],
  ringTrace:['中点位移 / 气隙','Midpoint / gap'],ringPeak:['峰值','Peak'],ringEnd:['末点','End'],ringTick:['时间','Time'],
  ringSpatial:['多项解的梁形','Shape in the multimode solution'],ringSpatialKey:['虚线为其中的第一阶分量','Dashed first-mode component'],
  ringCompare:['独立复算 · 触限时刻 / T₀','Independent check · Stop time / T₀'],
  ringLedger:['展开当前时刻的能量收支','Inspect energy at this instant'],
  ringBalance:['所有项采用同一个无量纲能量单位。电势项包含理想电压源的功，并以初始构型为零点。机械能、电势项与耗散之和应为零。','All terms use the same dimensionless energy unit. The electric potential includes ideal source work and uses the initial shape as its zero. Mechanical energy, electric potential and dissipation should sum to zero.'],
  ringScope:['T₀ 是零偏压下的基频周期。梁中点首次走完气隙的 80% 即停止计算，最长算四个周期。「未触限」只描述这段时间。偏压均匀、初始状态对称，只计算对称振型，采用质量比例阻尼。模型未考虑接触反弹，未用动态实测校准。','T₀ is the fundamental period at zero bias. Each trace ends when the midpoint reaches 80% of the gap or after four periods. A trace that stays clear in this window gives no long-term guarantee. Uniform bias and symmetric initial conditions allow only symmetric modes. Damping is proportional to mass. The model excludes rebound and lacks calibration against measured motion.']
})
let ringState={...RING_DEFAULT},ringView=null
const ringNames={
  split:['92.5% · 分歧','92.5% · Split'],four:['92.4% · 四项','92.4% · Four'],six:['92.4% · 六项','92.4% · Six'],
  early:['半周期','Half cycle'],lossless:['无阻尼','No damping'],damped:['强阻尼','High damping'],tension:['无伸长','No stretching']
}
function ringChange(patch){
  ringState=ringSettings({...ringState,tick:null,...patch})
  renderRing(true)
}
for(const key of Object.keys(ringNames)){
  const b=document.createElement('button')
  b.dataset.example=key
  b.onclick=()=>ringChange(RING_EXAMPLES[key])
  el('ringExamples').append(b)
}
for(let l=220;l<=300;l+=10)el('ringLength').add(new Option(String(l),String(l)))
el('ringModel').onchange=e=>ringChange({model:e.target.value})
el('ringLength').onchange=e=>ringChange({lengthUm:Number(e.target.value)})
el('ringTerms').onchange=e=>ringChange({count:Number(e.target.value)})
el('ringDrive').oninput=e=>ringChange({voltagePermille:e.target.valueAsNumber})
el('ringDamping').oninput=e=>ringChange({dampingMilli:e.target.valueAsNumber})
el('ringTick').oninput=e=>ringChange({tick:e.target.valueAsNumber})
el('ringEnd').onclick=()=>ringChange({tick:null})
el('ringPeak').onclick=()=>ringChange({tick:ringView.many.peak})
el('ringExport').onclick=()=>save('motion.csv',ringCsv(ringView),'text/csv')
el('ringProfileExport').onclick=()=>save('motion-shape.csv',ringShapeCsv(ringView),'text/csv')
el('ringHistory').onclick=e=>{
  const svg=e.currentTarget.querySelector('svg')
  const x=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse()).x
  const limit=ringView.many.rows.length-1
  ringChange({tick:Math.min(limit,Math.max(0,Math.round((x-57)/115*RING_STEPS)))})
}
function ringTraceSvg({one,many}){
  const x=r=>57+r.cycles*115,y=r=>210-225*r.u
  let svg='<svg viewBox="0 0 552 271" width="100%">'
  for(let j=0;j<=4;j++){
    const v=j/5,py=y({u:v})
    svg+='<path d="M57 '+py+' H517" stroke="'+(j===4?'#ffb371':'#426071')+'"/>'+
      '<text x="47" y="'+(py+5)+'" text-anchor="end">'+j*20+'%</text>'+
      '<text x="'+x({cycles:j})+'" y="241" text-anchor="middle">'+j+'</text>'
  }
  svg+='<text text-anchor="middle" x="285" y="265">t / T₀</text>'
  for(const run of [one,many]){
    const color=run===one?'#ffb371':'#55e3cf'
    const trace=run.rows.filter((r,j)=>j%4===0||j===run.peak||j===run.rows.length-1)
    svg+=flexPolyline(trace,x,y,color,run===one)
    if(run.hit!==null)svg+='<circle cx="'+x(run.rows.at(-1))+'" cy="30" r="6" fill="'+color+'"/>'
  }
  el('ringHistory').innerHTML=svg+'<path id="ringCross" stroke="#fff" stroke-dasharray="4 5" fill="none"/>'+
    '<circle id="ringCursor" fill="#fff" stroke="#102f40" stroke-width="2" r="6"/></svg>'
}
function ringSpatialSvg({current,shape}){
  const x=p=>47+458*p.s
  let svg='<svg viewBox="0 0 552 271" width="100%">'
  svg+='<path stroke="#9db6c0" stroke-width="8" d="M47 224 H505"/>'+
    '<path fill="#abc3ce" d="M35 19 H47 V62 H35Z M505 19 H517 V62 H505Z"/>'+
    '<path stroke="#6b8595" d="M47 40 H505 M276 40 V224" stroke-dasharray="4 6"/>'+
    '<path stroke="#ffb371" stroke-dasharray="8 8" d="M47 187.2 H505"/>'
  svg+=flexPolyline(shape,x,p=>40+184*p.q,'#55e3cf')
  svg+=flexPolyline(shape,x,p=>40+184*p.fundamental,'#d7beff',true)
  svg+='<circle cx="276" cy="'+(40+184*current.u)+'" fill="white" r="5"/>'+
    '<text x="276" y="25" text-anchor="middle">'+fmt(100*current.u,3)+'% g</text>'+
    '<text x="276" y="259" text-anchor="middle">'+tr('固定电极','Fixed electrode')+'</text>'
  el('ringShape').innerHTML=svg+'</svg>'
}
function ringDisplayRun(id,run){
  const label=run.count+tr(' 项',' mode'+(run.count>1?'s':''))
  const status=run.hit===null?tr('窗内未触限','Clear in window'):tr('触限 ','Stop ')+fmt(run.hit,6)+' T₀'
  const peak=run.rows[run.peak]
  text(id,label+' · '+status)
  text(id+'Peak',tr('采样峰值 ','Sample peak ')+fmt(peak.u*100,4)+'% g · '+fmt(peak.cycles,6)+' T₀')
  el(id).parentElement.classList.toggle('flex-unstable',run.hit!==null)
}
function ringCheckTable(s){
  const points=ringReferences(RING_CHECKS,s)
  const host=el('ringReference')
  host.replaceChildren()
  text('ringNote',points.length?
    tr('解析振型与自适应积分 · 按保留项数排列','Analytic modes with adaptive integration · By retained mode count'):
    tr('此设置没有独立记录。选择 92.5% 示例可查看 1 至 16 项对照。','No matching reference. Choose the 92.5% example for checks from 1 to 16 modes.'))
  for(const {count,hit} of points){
    const item=document.createElement('div')
    item.classList.toggle('ring-selected',s.count===count)
    item.innerHTML='<span>'+count+tr(' 项',' mode'+(count===1?'':'s'))+'</span><b>'+
      (hit===null?tr('未触限','Clear'):fmt(hit,6))+'</b>'
    host.append(item)
  }
}
function renderRing(){
  const previous=ringView
  ringView=ringStudy(FLEX_DATA,ringState,ringView)
  const {settings:s,index,current:r,one,many,basis}=ringView
  el('ringExamples').setAttribute('aria-label',tr('瞬态示例','Transient examples'))
  for(const button of el('ringExamples').children){
    const key=button.dataset.example
    button.textContent=tr(...ringNames[key])
    button.setAttribute('aria-pressed',Object.entries(RING_EXAMPLES[key]).every(([k,v])=>s[k]===v))
  }
  el('ringModel').value=s.model
  el('ringLength').value=s.lengthUm
  el('ringTerms').value=s.count
  el('ringDrive').value=s.voltagePermille
  el('ringDamping').value=s.dampingMilli
  el('ringTick').max=many.rows.length-1
  el('ringTick').value=index
  text('ringVolts',fmt(basis.fold.voltage*s.voltagePermille/1000,6)+' V · Vπ = '+fmt(basis.fold.voltage,6)+' V')
  text('ringDriveText',fmt(s.voltagePermille/10,1)+'%')
  text('ringDampingText',fmt(s.dampingMilli/1000,3))
  for(const [id,label] of [['ringDrive','ringDriveText'],['ringDamping','ringDampingText']])
    el(id).setAttribute('aria-valuetext',el(label).textContent)
  text('ringTime',fmt(r.cycles,6)+' T₀')
  el('ringTick').setAttribute('aria-valuetext',el('ringTime').textContent)
  text('ringLegend',tr('实线 '+s.count+' 项 · 虚线 1 项','Solid '+s.count+' modes · Dashed 1 mode'))
  if(previous?.many!==many||previous?.one!==one)ringTraceSvg(ringView)
  const x=57+r.cycles*115,y=210-225*r.u
  el('ringCross').setAttribute('d','M57 '+y+' H'+x+' V210')
  el('ringCursor').setAttribute('cx',x)
  el('ringCursor').setAttribute('cy',y)
  ringSpatialSvg(ringView)
  text('ringPoint',tr('中点 ','Midpoint ')+fmt(100*r.u,4)+'% g · C/C₀ = '+fmt(r.cap,6))
  ringDisplayRun('ringOne',one)
  ringDisplayRun('ringMany',many)
  ringCheckTable(s)
  spectrumList('ringEnergy',[
    [tr('动能','Kinetic'),fmt(r.kinetic,6)],[tr('弯曲和预张力','Bending and tension'),fmt(r.linear,6)],
    [tr('轴向伸长','Stretching'),fmt(r.stretch,6)],[tr('电势项','Electric potential'),fmt(r.electrical,6)],
    [tr('累计耗散','Dissipation'),fmt(r.loss,6)],[tr('收支差','Balance'),r.balance.toExponential(2)]
  ])
}

Object.assign(strings,{
  meterLoading:['检测反作用 ↗','Probe loading ↗'],
  meterTag:['25 / 电容读出 · 电荷共享','25 / Capacitive readout · Charge sharing'],
  meterTitle:['同一读数对应的两段位移','Two displacement intervals for a single code'],
  meterIntro:['固定极板位置，先给检测电容充电，再接入已放空的保持电容。分别点两个橙色区间，查看同一码值对应的位移。再把充电时间缩短到 2 拍。','Hold the plate still. Charge the sense capacitor, then connect the discharged hold capacitor. Select each orange interval to see which positions give the same code. Now shorten the charge time to two ticks.'],
  meterSweep:['行程 CSV','Stroke CSV'],meterBins:['区间 CSV','Interval CSV'],
  meterPosition:['行程 x/g','Travel x/g'],meterTrack:['充电拍数','Charge ticks'],
  meterDesired:['查码','Code'],meterLock:['锁定','Lock'],meterAuto:['跟随行程','Follow travel'],
  meterHardware:['① 充电 · 检测支路','① Charge · Sense branch'],
  meterCapture:['② 共享 · 保持电压','② Share · Held voltage'],
  meterBalance:['③ 放空 · 单次能量','③ Reset · Energy per read'],
  meterScope:['静态虚拟实验。用 01 区的间隙、面积、弹簧和频率换算单位。检测电极面积以驱动极板为基准，Cₛ₀ 是其零位电容。每拍为 T₀/512，每次测量前两只电容均放空。零位校准为 1024 码。这里固定极板位置，忽略开关注入、漏电和噪声。','Static simulation. Gap, area, stiffness and frequency come from 01. Sense area is relative to the drive plate. Cₛ₀ denotes the zero-travel sense capacitance. One tick is T₀/512. Both capacitors start empty. Zero travel calibrates to 1024. The plate is clamped. Switch injection, leakage and noise are omitted.']
})
const meterExamples=[
  ['双区间','Two intervals',{}],['短充电','Short charge',{trackTicks:2}],
  ['长充电','Long charge',{trackTicks:16,senseTicks:2}],
  ['同一顶码','One top bin',{trackTicks:31,positionMilli:800}],
  ['峰顶','At the peak',{code:1143,positionMilli:520}],
  ['不可达','Out of range',{code:1536}]
]
const meterFields=[
  ['senseTicks','RCₛ₀ / 拍','RCₛ₀ / ticks'],['holdRatio','保持 / Cₛ₀','Hold / Cₛ₀'],
  ['parasiticPct','寄生 / Cₛ₀','Stray / Cₛ₀'],['areaPct','检测面积比','Sense area ratio'],['biasPct','激励 / Vπ','Bias / Vπ']
]
let meterState=meterSettings(METER_DEFAULT)
function changeMeter(patch){
  meterState=meterSettings({...meterState,...patch})
  renderMeter()
  renderLoading()
  renderBurst()
  renderEnvelope()
  renderDual()
}
for(const [key] of meterFields){
  const label=document.createElement('label'),name=document.createElement('span'),box=document.createElement('select')
  box.id='meter-'+key
  for(const x of METER_CHOICES[key])box.add(new Option(x+(key.endsWith('Pct')?'%':''),x))
  box.onchange=()=>changeMeter({[key]:Number(box.value)})
  label.append(name,box)
  el('meterSettings').append(label)
}
for(const [,,patch] of meterExamples){
  const b=document.createElement('button')
  b.onclick=()=>changeMeter({...METER_DEFAULT,...patch})
  el('meterPresets').append(b)
}
el('meterPosition').oninput=e=>changeMeter({positionMilli:e.target.valueAsNumber})
el('meterTrack').oninput=e=>changeMeter({trackTicks:e.target.valueAsNumber})
el('meterForm').onsubmit=e=>{e.preventDefault();changeMeter({code:el('meterCode').valueAsNumber})}
el('meterAuto').onclick=()=>changeMeter({code:null})
el('meterSweep').onclick=()=>save('meter-stroke.csv',meterSweepCsv(probeData().config,meterState),'text/csv')
el('meterBins').onclick=()=>save('meter-bins.csv',meterBinsCsv(meterState),'text/csv')
function plotMeter(s){
  const {curve,u,raw,selected:{code,cells}}=s
  const floor=Math.min(1024,curve.end),span=curve.top-floor
  const x=t=>82+554*t/STOP,y=v=>251-213*(v-floor)/span
  const low=curve.minCode,high=curve.maxCode
  let svg='<svg viewBox="0 0 660 322" width="100%" aria-hidden="true">'
  const line=(x1,y1,x2,y2,color,dash='')=>'<line x1="'+x1+'" y1="'+y1+'" x2="'+x2+'" y2="'+y2+'" stroke="'+color+'" stroke-width="1.6" stroke-dasharray="'+dash+'"/>'
  const label=(x,y,value,anchor='middle',color='#c6dce5')=>'<text x="'+x+'" y="'+y+'" fill="'+color+'" text-anchor="'+anchor+'">'+value+'</text>'
  const dot=(a,b,r,fill)=>'<circle cx="'+a+'" cy="'+b+'" r="'+r+'" fill="'+fill+'"/>'
  for(const t of [0,.2,.4,.6,.8]){
    svg+=line(x(t),25,x(t),265,'#254552')+label(x(t),293,fmt(t,1))
  }
  for(const v of [floor,(floor+curve.top)/2,curve.top]){
    svg+=line(82,y(v),636,y(v),'#345567')+label(73,y(v)+6,Math.round(v),'end')
  }
  if(code>=low&&code<=high){
    const cy=y(Math.min(curve.top,Math.max(floor,code)))
    svg+=line(82,cy,636,cy,'#ffad6b','6 5')
  }
  svg+='<polyline fill="none" stroke="#51e3cf" stroke-width="4" stroke-linejoin="round" points="'+
    Array.from({length:401},(_,i)=>x(i/500)+','+y(curve.rawAt(i/500))).join(' ')+'"/>'
  for(const cell of cells){
    const mid=(cell.left+cell.right)/2,cy=y(curve.rawAt(mid))
    svg+=line(x(mid),cy,x(mid),265,'#ffad6b','5 4')+dot(x(mid),cy,9,'#ffad6b')
  }
  svg+=line(x(u),y(raw),x(u),265,'white')+dot(x(u),y(raw),5,'#fff')
  svg+=label(350,318,'x / g')
  el('meterPlot').innerHTML=svg+'</svg>'
}
el('meterPlot').onclick=e=>{
  const rect=el('meterPlot').firstElementChild.getBoundingClientRect()
  changeMeter({positionMilli:Math.round(Math.min(800,Math.max(0,((e.clientX-rect.left)*660/rect.width-82)*800/554)))})
}
function renderMeter(){
  const {config}=probeData()
  const s=meterStudy(config,meterState),{curve,selected,settings}=s
  el('meterPresets').setAttribute('aria-label',tr('电路示例','Meter examples'))
  for(const [i,[zh,en,patch]] of meterExamples.entries()){
    const b=el('meterPresets').children[i]
    b.textContent=tr(zh,en)
    b.setAttribute('aria-pressed',Object.entries({...METER_DEFAULT,...patch}).every(([k,v])=>settings[k]===v))
  }
  for(const [k,zh,en] of meterFields){
    const control=el('meter-'+k)
    control.previousElementSibling.textContent=tr(zh,en)
    control.value=settings[k]
  }
  el('meterPosition').value=settings.positionMilli
  el('meterTrack').value=settings.trackTicks
  text('meterU',fmt(s.u,3))
  el('meterPosition').setAttribute('aria-valuetext',fmt(s.u,3))
  text('meterT',settings.trackTicks)
  text('meterShape',curve.peak===0?tr('单调下降','Falling'):curve.peak===STOP?tr('单调上升','Rising'):tr('先升后降','Rises then falls'))
  text('meterDomain',tr('码域 ','Code range ')+curve.minCode+' – '+curve.maxCode+' · '+curve.count+tr(' 个码',' codes'))
  text('meterPhysical',tr('白点 ','White ')+fmt(config.gapUm*s.u,3)+' µm  ·  '+fmt(s.raw,3)+' → '+s.actual+
    '  ·  '+tr('局部增益 ','Local gain ')+fmt(s.gain,2)+tr(' 码 / u',' codes / u'))
  plotMeter(s)
  el('meterCode').value=selected.code
  el('meterAuto').setAttribute('aria-pressed',settings.code===null)
  const cells=selected.cells
  text('meterResult',tr('码 ','Code ')+selected.code+' · '+[tr('不可达','Unreachable'),tr('一个连续区间','One interval'),tr('两个分离区间','Two intervals')][cells.length])
  const box=el('meterRanges')
  box.replaceChildren()
  for(const [i,cell] of cells.entries()){
    const {left,right,leftClosed,rightClosed}=cell
    const label=(leftClosed?'[':'(')+fmt(left,6)+', '+fmt(right,6)+(rightClosed?']':')')
    const b=document.createElement('button')
    const grid=Math.round((left+right)*500)
    const inside=meterCode(curve.rawAt(grid/1000))===selected.code
    b.textContent=label+'  '+(inside?'↗':tr('无滑块刻度','No slider tick'))
    b.disabled=!inside
    b.title=tr('位移区间宽度 ','Width ')+fmt(1000*config.gapUm*(right-left),3)+' nm'
    b.onclick=()=>{
      changeMeter({positionMilli:grid})
      box.children[i]?.focus({preventScroll:true})
    }
    box.append(b)
  }
  text('meterCenters',tr('恰好等于码中心的位置 ','At the exact code center ')+
    (selected.roots.map(u=>fmt(u,6)).join('  /  ')||tr('无','None')))
  text('meterTip',!cells.length?tr('目标码超出范围。选择「跟随行程」恢复。','The code is outside the range. Select Follow travel to return.'):
    tr('橙色标记为区间中点。[ ] 包含边界，( ) 排除边界。点区间移到最近的可用刻度。','Orange dots mark midpoints. [ ] includes the endpoint, ( ) excludes it. Choose an interval to move to the nearest available tick.'))
  const info=[
    [tr('峰值位置 x/g','Peak x/g'),fmt(curve.peak,6)],
    [tr('峰值 → 终点','Peak → end'),fmt(curve.top,3)+' → '+fmt(curve.end,3)],
    [tr('双区间码数','Codes with two intervals'),curve.sharedCount+(curve.sharedCount?'  ('+curve.sharedMin+'–'+(curve.maxCode-1)+')':'')]
  ]
  el('meterStats').innerHTML=info.map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+v+'</dd></div>').join('')
  const unit=(x,u)=>Number(x.toPrecision(6))+' '+u
  text('meterParts','Cₛ₀ = '+unit(s.cs,'fF')+' · R = '+unit(s.resistance,'MΩ')+' · '+unit(s.bias,'V')+' × '+unit(s.trackNs,'ns'))
  text('meterSignal',unit(s.c,'fF')+' + '+unit(s.h,'fF')+' · '+unit(s.charge,'fC')+' · '+unit(s.before,'V')+' → '+unit(s.after,'V'))
  text('meterHeat',tr('供能 ','In ')+unit(s.source,'fJ')+' · '+tr('充电 / 共享 / 放空 ','Charge / share / reset ')+
    [s.charging,s.sharing,s.reset].map(v=>Number(v.toPrecision(5))).join(' / ')+' fJ')
}

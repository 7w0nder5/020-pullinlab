Object.assign(strings,{
  tubeTag:['31 / 连续时间验证 · 速度峰值','31 / Continuous-time checks · Peak speed'],
  tubeTitle:['只看整数拍会漏掉超速吗？','Can edge samples miss excess speed?'],
  tubeIntro:['选「拍间超限」。只看相邻两个整数拍，速度都低于上限。检查两拍之间的连续轨迹，结论会翻转。图中纵坐标减去了两端最大速度的上界。','Select Between ticks. Both integer samples satisfy the cap. Check the continuous trajectory between them to see the verdict reverse. The graph subtracts the upper bound on the faster endpoint.'],
  tubeEnvelope:['在 30 区检查 500 ppm ↗','Check 500 ppm in 30 ↗'],tubeTicks:['逐拍 CSV','Ticks CSV'],tubeSamples:['细分 CSV','Detail CSV'],
  tubeInput:['速度上限 / ppm 每拍','Cap / ppm per tick'],tubeApply:['应用上限','Apply cap'],tubeOffset:['拍内偏移','Offset'],
  tubeUnits:['速度差 / 10⁻¹² 间隙每拍','Difference / 10⁻¹² gap per tick'],
  tubeList:['拍内峰值确定高于两端的时段','Ticks with a peak above both edges'],
  tubeZoom:['峰值附近','Near peak'],
  tubeScope:['固定四周期斜坡、终值 96% Vπ、阻尼比 0.025、首拍 0、检测面积 25%、激励 20% Vπ。每种顺序计算 6144 拍，逐拍验证位移、速度和 384 个读数。区间计算使用 240 位二进制小数、38 阶泰勒余项，并用 42 阶复算。图上 129 个点用于观察，连续上界来自区间计算，阈值可调到每拍 0.0000001 ppm。所有结果仅适用于所列理想模型。','Fixed four-period ramp to 96% Vπ, damping ratio 0.025, phase zero, 25% sense area and 20% Vπ probe bias. Each order covers 6144 ticks and 384 readings. The interval solver uses 240 fractional bits and an order-38 Taylor remainder, checked again at order 42. The 129 plot points are for inspection. Interval evaluation supplies the continuous bound. Adjust the cap in steps of 0.0000001 ppm per tick. Results apply only to this ideal model.']
})
const tubeNames={missed:['拍间超限','Between ticks'],reverse:['交换顺序','Reverse order'],boundary:['区间跨界','Boundary'],
  limit:['每拍 500 ppm','500 ppm'],largest:['最大差值','Largest gap'],close:['最小差值','Smallest gap']}
const tubeWords={within:['未超限','Within'],over:['超限','Over'],boundary:['跨界','Boundary']}
let tubeData
function getTubeData(){return tubeData??={AB:tubeSummary(TUBE_DATA.AB),BA:tubeSummary(TUBE_DATA.BA)}}
let tubeState=tubeSettings(TUBE_DEFAULT),tubeView,tubePoint=0,tubeNear=true,tubeWindow=[0,128],tubeShown
let tubeFormState
const tubeBracket=(bounds,scale=1e6)=>bounds.map(x=>(x/scale).toFixed(6)).join(' – ')
function changeTube(s){
  tubeState=tubeSettings(s)
  renderTube(true)
}
for(const key of Object.keys(TUBE_EXAMPLES)){
  const b=document.createElement('button')
  b.dataset.example=key
  b.onclick=()=>{tubeShown=null;tubeNear=true;changeTube(TUBE_EXAMPLES[key])}
  el('tubeExamples').append(b)
}
el('tubeForm').onsubmit=e=>{
  e.preventDefault()
  const cap=Math.round(el('tubeInput').valueAsNumber*1e7)
  changeTube({...tubeState,cap})
}
el('tubeTicks').onclick=()=>save('peak-ticks.csv',tubeTicksCsv(TUBE_DATA[tubeState.order]),'text/csv')
el('tubeSamples').onclick=()=>save('peak-detail.csv',tubeSamplesCsv(tubeView),'text/csv')
el('tubeEnvelope').onclick=()=>{
  const {config,drive,meter,burst,envelope}=envelopeCase(tubeState.order==='AB'?'ramp':'reverse')
  burstState=burstSettings({...burst,index:Math.floor(tubeView.event.tick/32)})
  meterState=meter
  envelopeState=envelope
  loadProbe({...probeData(),config,drive})
  jumpLab('envelopeLab')
}
el('tubeZoom').onclick=()=>{tubeNear=!tubeNear;tubePoint=tubePeakPoint();drawTube()}
el('tubeCursor').oninput=e=>{tubePoint=e.target.valueAsNumber;drawTube()}
el('tubeGraph').onclick=e=>{
  const r=el('tubeGraph').firstElementChild.getBoundingClientRect()
  const x=((e.clientX-r.left)*660/r.width-144)/482
  const [a,b]=tubeWindow
  tubePoint=Math.round(a+Math.max(0,Math.min(1,x))*(b-a))
  drawTube()
}
function tubePeakPoint(){
  const {from,to}=tubeView.event
  return Math.round((from+to)/1024)
}
function renderTube(){
  const {order,index,cap}=tubeState
  const next=order+'/'+index
  tubeView=tubeStudy(getTubeData(),tubeState)
  if(tubeShown!==next){
    tubeShown=next
    tubePoint=tubePeakPoint()
  }
  const {event:r,count,peakTick,local,global}=tubeView
  el('tubeExamples').setAttribute('aria-label',tr('峰速示例','Peak examples'))
  for(const b of el('tubeExamples').children){
    const key=b.dataset.example
    b.textContent=tr(...tubeNames[key])
    b.setAttribute('aria-pressed',String(Object.keys(tubeState).every(k=>TUBE_EXAMPLES[key][k]===tubeState[k])))
  }
  if(tubeFormState!==tubeState){
    el('tubeInput').value=(cap/1e7).toFixed(7)
    tubeFormState=tubeState
  }
  text('tubeOrder',burstOrderName(order)+tr(' · 全程最高速度在第 ',' · Run peak in tick ')+peakTick+tr(' 拍',''))
  text('tubeLocal',tr('第 ','Tick ')+r.tick+tr(' 拍',''))
  text('tubeInterval',tr('峰值与端点 · ppm 每拍','Peak and edges · ppm per tick'))
  const items=[[tr('两端最大值','Faster edge'),tubeBracket(r.edges)],[tr('拍内最高值','Peak in tick'),tubeBracket(r.peak)],
    [tr('超出量 ×10¹²','Excess ×10¹²'),r.excess.join(' – ')],[tr('拍内时刻','Peak offset'),'['+r.from+', '+r.to+'] / 65536'],
    [tr('全程最高值','Run peak'),tubeBracket(tubeData[order].peak)]]
  el('tubeReadings').innerHTML=items.map(([a,b])=>'<div><dt>'+a+'</dt><dd>'+b+'</dd></div>').join('')
  const verdict=v=>'<b data-result="'+v+'">'+tr(...tubeWords[v])+'</b>'
  const line=(name,v)=>'<div><strong>'+name+'</strong>'+verdict(v.edges)+verdict(v.peak)+'</div>'
  el('tubeDecision').innerHTML='<div><span></span><span>'+tr('整数拍','Edges')+'</span><span>'+tr('连续','Continuous')+
    '</span></div>'+line(tr('本拍','Tick'),local)+line(tr('全程','Run'),global)
  text('tubeExplain',tr('上界不高于上限时判为未超限。只有下界高于上限才能判为超限。其余情况显示跨界。','An upper bound at or below the cap passes. A lower bound above the cap proves an excess. Anything in between is marked Boundary.'))
  text('tubeCount',(index+1)+' / '+count+' · '+tr('选择起始拍号','Select a starting tick'))
  const choices=el('tubeChoices')
  choices.setAttribute('aria-label',tr('有拍内峰值的起始拍号','Ticks with interior peaks'))
  if(choices.children.length!==count){
    choices.replaceChildren()
    for(let i=0;i<count;i++){
      const b=document.createElement('button')
      b.onclick=()=>changeTube({...tubeState,index:i})
      choices.append(b)
    }
  }
  for(const e of tubeData[order].events){
    const b=choices.children[e.index]
    b.textContent=e.tick
    b.setAttribute('aria-pressed',String(e.index===index))
    b.title=tubeBracket(e.peak)+' ppm'
  }
  drawTube()
}

function drawTube(){
  const {samples,edges,peak}=tubeView.event
  const center=tubePeakPoint(),ref=edges[1],cap=(tubeState.cap-10*ref)/10
  let start=tubeNear?Math.max(0,Math.min(112,center-8)):0
  let end=tubeNear?start+16:128
  if(tubePoint<start||tubePoint>end){
    tubeNear=false
    start=0
    end=128
  }
  tubeWindow=[start,end]
  const visible=samples.slice(start,end+1)
  let hi=peak[1]-ref,lo=Math.min(0,...visible.map(a=>a[0]-ref))
  const delta=Math.max(1,hi-lo)
  const limitVisible=cap>=lo-.1*delta&&cap<=hi+.1*delta
  if(limitVisible){lo=Math.min(lo,Math.floor(cap));hi=Math.max(hi,Math.ceil(cap))}
  const x=j=>144+(j-start)*482/(end-start),y=v=>248-(v-lo)*202/(hi-lo)
  const label=(a,b,value,align='middle')=>'<text x="'+a+'" y="'+b+'" text-anchor="'+align+'">'+value+'</text>'
  const line=(a,b,c,d,stroke='#3d6071',w=1,dash='')=>'<line x1="'+a+'" y1="'+b+'" x2="'+c+'" y2="'+d+'" stroke="'+stroke+'" stroke-width="'+w+'" stroke-dasharray="'+dash+'"/>'
  let svg='<svg viewBox="0 0 660 304" aria-hidden="true">'
  for(const v of [lo,hi])svg+=line(144,y(v),626,y(v))+label(131,y(v)+7,v,'end')
  if(lo<0&&hi>0)svg+=line(144,y(0),626,y(0),'#8fabb7',1.4)
  for(let i=0;i<=4;i++){
    const j=start+(end-start)*i/4
    svg+=line(x(j),30,x(j),256)+label(x(j),291,j)
  }
  svg+=label(99,291,'/128','end')
  if(limitVisible)svg+=line(144,y(cap),626,y(cap),'#ffab68',3,'8 4')
  const points=visible.map(([a,b],j)=>[x(start+j),y((a+b)/2-ref)])
  svg+='<polyline points="'+points.map(p=>p.join(',')).join(' ')+'" fill="none" stroke="#54e6d1" stroke-width="3"/>'
  for(const [a,b] of points)svg+='<circle cx="'+a+'" cy="'+b+'" r="'+(tubeNear?4:1.5)+'" fill="#54e6d1"/>'
  const px=x(tubePoint),py=points[tubePoint-start][1]
  svg+=line(px,20,px,261,'white',1.5)+'<circle cx="'+px+'" cy="'+py+'" r="6.5" fill="#092b39" stroke="white" stroke-width="3"/>'
  el('tubeGraph').innerHTML=svg+'</svg>'
  el('tubeCursor').value=tubePoint
  text('tubeNumber',tubePoint+'/128')
  el('tubeZoom').setAttribute('aria-pressed',String(tubeNear))
  text('tubeNow',tubeBracket(samples[tubePoint])+tr(' ppm/拍',' ppm/tick'))
  text('tubeLegend',tr('绿点为速度区间中点，连线辅助读图。','Green dots show midpoint speeds. Lines guide the eye. ')+
    (limitVisible?tr('橙色虚线为上限。','The dashed orange line marks the cap.'):tr('上限在图外。','The cap is outside this view.')))
}


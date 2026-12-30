Object.assign(strings,{
  burstTag:['29 / 运动中的双次读出','29 / Two readings in motion'],
  burstTitle:['两次采样之间的极板位移','Plate travel between readings'],
  burstIntro:['点「四周期斜坡」，查看第 65 组。A 充电 1 拍，B 充电 29 拍，各用 1 拍放空。把两次读数送入第 28 区的静态解码器，检查返回区间是否包含第二次采样时的仿真位置。','Choose Four-period ramp and inspect frame 65. Charge A for one tick and B for 29 ticks, allowing one reset tick after each. Check whether the static decoder in section 28 returns an interval containing the simulated position at the second sample.'],
  burstDecode:['在 28 区解码 ↗','Decode in 28 ↗'],burstCsv:['两种顺序 CSV','Both orders CSV'],burstAll:['九种偏移 CSV','All offsets CSV'],
  burstOrder:['顺序','Order'],burstPhase:['首拍','First tick'],burstArea:['检测面积比','Sense area'],burstBias:['激励 / Vπ','Bias / Vπ'],
  burstHeading:['第二次采样位置与区间的距离','Final position relative to interval'],burstIndex:['组号','Frame'],
  burstWorst:['最大偏差','Largest miss'],burstMiss:['下次未覆盖','Next miss'],burstReject:['下一次拒绝','Next rejection'],
  burstScope:['驱动波形取自第 04 区。检测电极面积和激励电压取自第 25 区，其余电路参数按第 28 区固定。交换充电顺序会改变检测力，两种顺序分别积分。返回区间以初始间隙的 1/65536 为单位向外取整。每格固定两个读数的码偏移，只统计两次采样都完成的组。','The drive follows 04. Only area and bias follow 25. All other circuit parameters use the calibration in 28. Each order has its own trajectory because the charge schedule changes the sense force. Intervals round outward in units of 1/65536 gap. Counts include complete pairs only. Each cell applies a fixed pair of code offsets.']
})
const burstNames={ramp:['四周期斜坡','Four-period ramp'],reverse:['长脉冲在先','Long first'],step:['阶跃','Step'],
  rescue:['长码加一','Long code +1'],return:['回程','Return'],partial:['末尾缺码','Unpaired sample'],alone:['仅检测激励','Probe alone']}
const burstWords={cover:['覆盖','Covered'],reject:['拒绝','Rejected'],miss:['未覆盖','Missed']}
const burstSigned=(x,n)=>(x>0?'+':'')+fmt(x,n)
const burstOrderName=order=>order==='AB'?tr('短 → 长','Short → long'):tr('长 → 短','Long → short')
let burstState=burstSettings(BURST_DEFAULT),burstVisible=false,burstKey,burstView,burstFocus
function changeBurst(patch){
  burstState=burstSettings({...burstState,...patch})
  renderBurst(true)
}
for(const name of Object.keys(BURST_CASES)){
  const b=document.createElement('button')
  b.dataset.example=name
  b.onclick=()=>{
    const {config,drive,meter,burst}=burstCase(name)
    burstState=burst
    meterState=meter
    loadProbe({...probeData(),config,drive})
    renderBurst(true)
  }
  el('burstExamples').append(b)
}
for(const [id,choices,field] of [['burstPhase',Array.from({length:PHASES},(_,i)=>i),'phase'],
  ['burstArea',METER_CHOICES.areaPct,'areaPct'],['burstBias',METER_CHOICES.biasPct,'biasPct']]){
  for(const x of choices)el(id).add(new Option(x+(field==='phase'?'':'%'),x))
  el(id).onchange=e=>{
    const value=Number(e.target.value)
    if(field==='phase')changeBurst({phase:value,index:null})
    else{
      burstState=burstSettings({...burstState,index:null})
      changeMeter({[field]:value})
      renderBurst(true)
    }
  }
}
for(const order of BURST_ORDERS){
  el('burstOrder').add(new Option(order,order))
  const b=document.createElement('button')
  b.onclick=()=>changeBurst({order})
  el('burstSummary').append(b)
}
el('burstOrder').onchange=e=>changeBurst({order:e.target.value})
el('burstCursor').oninput=e=>changeBurst({index:e.target.valueAsNumber})
el('burstWorst').onclick=()=>changeBurst({index:null})
for(const [button,state] of [['burstMiss','miss'],['burstReject','reject']]){
  el(button).onclick=()=>{
    const {frames}=burstView.primary,start=burstFocus?.index??-1
    for(let k=1;k<=frames.length;k++){
      const index=(start+k)%frames.length
      if(frames[index].decision.state===state){changeBurst({index});return}
    }
  }
}
el('burstPlot').onclick=e=>{
  const {frames}=burstView.primary,rect=el('burstPlot').firstElementChild.getBoundingClientRect()
  const x=((e.clientX-rect.left)*660/rect.width-116)/510
  if(frames.length)changeBurst({index:Math.round(Math.max(0,Math.min(1,x))*(frames.length-1))})
}
el('burstCsv').onclick=()=>save('burst.csv',burstCsv(burstView),'text/csv')
el('burstAll').onclick=()=>save('burst-offsets.csv',burstCsv(burstView,true),'text/csv')
el('burstDecode').onclick=()=>{
  if(!burstFocus)return
  const {first,second}=burstFocus.decision
  changeDecoder(first,second,0)
  jumpLab('decoderLab')
}
const burstCells=[]
for(const a of [null,-1,0,1])for(const b of [null,-1,0,1]){
  const cell=a===null||b===null
  const node=document.createElement(cell?'span':'button')
  if(cell)node.textContent=a===null&&b===null?'A/B':burstSigned(a??b,0)
  else{
    node.onclick=()=>changeBurst({shortError:a,longError:b,index:burstFocus.index})
    burstCells.push(node)
  }
  el('burstOffsets').append(node)
}
function renderBurst(force=false){
  if(!force&&!burstVisible)return
  const {config,drive}=probeData(),{biasPct,areaPct}=meterState
  const {order,phase,shortError,longError,index}=burstState
  const key=JSON.stringify([config,drive,biasPct,areaPct,order,phase,shortError,longError])
  if(key!==burstKey){
    burstView=burstCompare(config,drive,meterState,{...burstState,index:null})
    burstKey=key
  }
  const {primary,other}=burstView,{run,frames,counts,orphan}=primary,d=run.device,nm=d.gapUm*1000
  burstFocus=index===null?primary.selected:frames[index]??null
  const f=burstFocus
  el('burstExamples').setAttribute('aria-label',tr('双次动测实例','Moving pair examples'))
  for(const b of el('burstExamples').children){
    const name=b.dataset.example,item=burstCase(name)
    b.textContent=tr(...burstNames[name])
    const active=item.drive===drive&&Object.keys(config).every(k=>config[k]===item.config[k])&&
      item.meter.biasPct===biasPct&&item.meter.areaPct===areaPct&&
      Object.keys(item.burst).every(k=>k==='index'||item.burst[k]===burstState[k])
    b.setAttribute('aria-pressed',String(active))
  }
  for(const [i,o] of BURST_ORDERS.entries())el('burstOrder').options[i].text=burstOrderName(o)
  el('burstOrder').value=order
  el('burstPhase').value=phase
  el('burstArea').value=areaPct
  el('burstBias').value=biasPct
  text('burstDrive',tr(...names[drive])+' · '+d.voltagePct+'% Vπ · ζ '+fmt(d.zeta,3)+' · '+d.gapUm+' µm')
  for(const [i,o] of BURST_ORDERS.entries()){
    const r=o===order?primary:other,c=r.counts,b=el('burstSummary').children[i]
    b.setAttribute('aria-pressed',String(o===order))
    const label=[tr('覆盖 ','Covered ')+c.cover,tr('未覆盖 ','Missed ')+c.miss,tr('拒绝 ','Rejected ')+c.reject]
    const max=r.worst?fmt(Math.abs(r.worst.decision.error)*nm,3)+' nm':'—'
    b.innerHTML='<b>'+burstOrderName(o)+' · '+r.frames.length+tr(' 组',' pairs')+'</b><span>'+label.join('　')+
      '</span><span>'+tr('最大偏差 ','Largest miss ')+max+'</span>'
  }
  el('burstCursor').max=Math.max(0,frames.length-1)
  el('burstCursor').value=f?.index??frames.length-1
  el('burstCursor').disabled=!frames.length
  text('burstNumber',f?.index??'—')
  text('burstAxis',tr('橙色为未覆盖，灰线为拒绝','Orange marks misses, grey marks rejections'))
  el('burstWorst').setAttribute('aria-pressed',String(index===null))
  el('burstMiss').disabled=!counts.miss
  el('burstReject').disabled=!counts.reject
  el('burstDecode').disabled=!f
  el('burstOffsets').hidden=!f
  for(const b of burstCells)b.disabled=!f
  if(f){
    const {a,b,u,atEnd,decision:r}=f
    const labels=[['','A · 1','B · 29'],[tr('采样拍','Tick'),a.tick,b.tick],
      [tr('动态码','Moving'),a.code,b.code],[tr('各自采样位置的静态码','Fixed at each sample'),a.stationary,b.stationary],
      [tr('第二次采样位置的静态码','Fixed at second sample'),atEnd?.[0]??'—',atEnd?.[1]??'—'],
      [tr('送入解码器','Reported'),r.first,r.second]]
    text('burstVerdict','#'+f.index+' · '+tr(...burstWords[r.state])+
      (r.status?' · status '+r.status:' · '+burstSigned(r.error*nm,3)+' nm'))
    el('burstCompare').innerHTML=labels.map(([l,x,y])=>'<span>'+l+'</span><b>'+x+'</b><b>'+y+'</b>').join('')
    const range=r.status?'—':[r.lo,r.hi].map(n=>fmt(n*nm/65536,3)).join(' – ')+' nm'
    text('burstPosition',tr('第二次采样位置 ','Final ')+fmt(u*nm,3)+' nm · '+tr('返回区间 ','Interval ')+range)
    text('burstNote',tr('采样间位移 ','Between samples ')+burstSigned(f.deltaU*nm,3)+' nm · '+fmt(f.us,5)+' µs · '+
      tr('本组供能 ','Pair input ')+fmt(f.supplied*d.energyPJ*1000,3)+' fJ'+
      tr('。仿真位置低于区间下界，距离记为负。','. Distance is negative below the interval.'))
    const legend=tr('行是 A 偏移，列是 B 偏移。','Rows shift A, columns shift B. ')
    text('burstLegend',legend+tr('数值为有符号偏差，单位 nm。','Numbers give signed misses in nm.'))
    el('burstOffsets').setAttribute('aria-label',legend)
    for(const [i,result] of f.offsets.entries()){
      const button=burstCells[i],{state,shortError:x,longError:y}=result
      const distance=result.error*nm
      button.textContent=state==='miss'?(Math.abs(distance)<.005?(distance>0?'+<.005':'−<.005'):burstSigned(distance,2)):
        state==='cover'?tr('覆盖','Hit'):tr('拒绝','Reject')
      button.dataset.state=state
      button.setAttribute('aria-pressed',String(result===r))
      button.title='A '+burstSigned(x,0)+' · B '+burstSigned(y,0)+' · '+tr(...burstWords[state])+
        (state==='miss'?' '+burstSigned(distance,6)+' nm':'')
      button.setAttribute('aria-label',button.title)
    }
  }else{
    text('burstVerdict','#'+index+tr(' 超出完整组范围',' exceeds the complete frame count'))
    for(const id of ['burstCompare','burstPosition','burstLegend'])text(id,'')
    text('burstNote',tr('选择最大偏差，返回完整读数。','Choose Largest miss to return to a complete pair.'))
  }
  const note=[run.hitUs===null?tr('满 12 周期','12 periods'):tr('触限于 ','Stop at ')+fmt(run.hitUs,5)+' µs',
    orphan?tr('未配对样本在第 ','Unpaired sample at tick ')+orphan.tick+tr(' 拍',''):tr('无未配对样本','No unpaired sample'),
    run.endState.charging?tr('终点仍在充电','Charging at end'):tr('终点已放空','Empty at end'),
    tr('检测电源总供能 ','Total probe input ')+fmt(run.endState.supplied*d.energyPJ,4)+' pJ']
  text('burstEnd',note.join(' · '))
  drawBurst(primary,f)
  renderEnvelope()
}
function drawBurst(result,focus){
  const {frames,run,worst}=result,nm=run.device.gapUm*1000
  const scale=Math.max(.1,Math.ceil(Math.abs(worst?.decision.error??0)*nm*10)/10)
  const x=i=>116+510*i/Math.max(1,frames.length-1)
  const y=z=>139-z*nm*95/scale
  const label=(a,b,value,align='middle')=>'<text x="'+a+'" y="'+b+'" text-anchor="'+align+'">'+value+'</text>'
  const line=(a,b,c,d,color='#385868',w=1)=>'<line x1="'+a+'" y1="'+b+'" x2="'+c+'" y2="'+d+'" stroke="'+color+'" stroke-width="'+w+'"/>'
  let svg='<svg viewBox="0 0 660 295" aria-hidden="true">'
  for(const a of [1,0,-1]){
    const j=139-a*95
    svg+=line(116,j,626,j)+label(108,j+6,a*scale,'end')
  }
  svg+=label(108,20,'nm','end')+label(108,285,'#','end')
  for(let j=0;j<=4;j++){
    const i=Math.round(j*(frames.length-1)/4)
    svg+=label(x(i),285,i)+line(x(i),32,x(i),254)
  }
  if(focus)svg+=line(x(focus.index),16,x(focus.index),262,'white',1.6)
  for(const {index,decision:r} of frames){
    const a=x(index)
    if(r.status)svg+=line(a,245,a,257,'#a8bdc7',2)
    else if(r.error===0)svg+=line(a,136,a,142,'#51e3cf',2.5)
    else svg+=line(a,139,a,y(r.error),'#ffa55b',2.2)+
      '<circle cx="'+a+'" cy="'+y(r.error)+'" r="2.3" fill="#ffa55b"/>'
  }
  if(focus){
    const r=focus.decision
    svg+='<circle cx="'+x(focus.index)+'" cy="'+(r.status?251:y(r.error))+'" r="6" stroke="white" stroke-width="2" fill="#143849"/>'
  }
  el('burstPlot').innerHTML=svg+'</svg>'
}
new IntersectionObserver(entries=>{
  burstVisible=entries.at(-1).isIntersecting
  if(burstVisible)renderBurst()
},{rootMargin:'300px'}).observe(el('burstLab'))

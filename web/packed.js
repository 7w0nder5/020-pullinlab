Object.assign(strings,{
  packedTag:['43 / 数字电路 · 压缩脉宽表','43 / Digital logic · Compressed pulse table'],
  packedTitle:['用 16 位读口还原毫伏上限','Recover the voltage limit through a 16-bit port'],
  packedIntro:['每块记录 64 个脉宽格共用的基准降幅和各格的差额。点左图的一列改变脉宽。右图逐拍显示怎样按字扣减电压，点一拍可查看参与计数的位。','Each block stores a base decrement and residuals for 64 pulse-width bins. Pick a column on the left to change the width. The right plot shows the voltage dropping one word at a time. Select a clock to see which bits contribute.'],
  packedProfile:['配置','Profile'],packedExport:['时钟 CSV','Clocks CSV'],packedBlock:['块 CSV','Block CSV'],
  packedMatch:['设到上限','Set to limit'],packedProve:['核对脉宽判据 ↗','Check pulse bound ↗'],
  packedKey:['青色计入 · 灰色略过','Teal used · Gray skipped'],
  packedTrace:['逐拍累加器 / mV','Accumulator / mV'],packedTick:['时钟','Clock'],
  packedPrev:['上一拍','Back'],packedNext:['下一拍','Step'],packedEnd:['到应答','Reply'],
  packedWire:['串口回放 · 16 字节','UART replay · 16 bytes'],packedFrame:['帧号','Frame'],packedLoad:['载入此帧','Load frame'],
  packedNote:['8 组配置覆盖 65,544 个脉宽地址，含零宽度。上限截到 24000 mV。脉宽超过 8192 格或电压超过 24000 mV 时拒绝请求。应答延迟为 1 至 26 拍。回放帧由离线数字仿真验证。实际梁参数、存储故障及开关动作不在此电路内。','The eight profiles cover 65,544 pulse-width addresses including zero. Limits are capped at 24000 mV. The circuit rejects widths above 8192 bins or voltages above 24000 mV. A reply takes 1 to 26 clocks. Offline digital simulation checks the replay frames. The circuit excludes beam variation, memory faults and physical switching.']
})
let packedState={...PACKED_DEFAULT},packedView=null
const packedNames={
  edge:['临界电压','At the limit'],next:['跨块一格','Next block'],long:['六层差额','Six planes'],
  flat:['常数块','Flat block'],last:['末地址','Last address'],reject:['越界输入','Invalid width'],trim:['七格前缀','Seven ticks']
}
function packedChange(patch){
  packedState=packedSettings({...packedState,...patch})
  renderPacked()
}
for(const key of Object.keys(packedNames)){
  const b=document.createElement('button')
  b.dataset.example=key
  b.onclick=()=>packedChange(PACKED_EXAMPLES[key])
  el('packedExamples').append(b)
}
PACKED_PROFILES.forEach((p,i)=>el('packedProfile').add(new Option('',String(i))))
el('packedProfile').onchange=e=>packedChange({profile:Number(e.target.value)})
for(const [id,key] of [['Width','width'],['Mv','mv'],['Frame','frame']]){
  const input=el('packed'+id)
  input.onchange=()=>{
    if(input.reportValidity())packedChange({[key]:input.valueAsNumber})
    else input.value=packedState[key]
  }
}
el('packedCursor').oninput=e=>packedChange({cursor:e.target.valueAsNumber})
el('packedPrev').onclick=()=>packedChange({cursor:packedView.at.tick-1})
el('packedNext').onclick=()=>packedChange({cursor:packedView.at.tick+1})
el('packedEnd').onclick=()=>packedChange({cursor:packedView.query.latency})
el('packedMatch').onclick=()=>packedChange({mv:packedView.query.limit})
el('packedProve').onclick=()=>{
  const {settings:{width,mv},profile}=packedView
  pulseChange({...profile,width,mv})
  jumpLab('pulseLab')
}
el('packedLoad').onclick=()=>packedChange(packedFrame(PACKED_DATA,packedState.frame))
el('packedExport').onclick=()=>save('packed-clocks.csv',packedCsv(packedView),'text/csv')
el('packedBlock').onclick=()=>save('packed-block.csv',packedBlockCsv(packedView),'text/csv')

function packedPaint(view){
  const {query:q,cycles,at,slots}=view
  const x0=60,dx=7.25
  let svg='<svg viewBox="0 0 552 266" width="100%">'
  const lanes=Math.max(q.depth,1),height=186/lanes
  for(let p=0;p<lanes;p++){
    const y=217-(p+1)*height
    svg+='<text x="49" y="'+(y+height/2+2)+'" text-anchor="end">'+(q.depth?1<<p:0)+'</text>'
    for(let k=0;k<64;k++){
      const used=k<q.prefix&&!q.invalid
      const selected=at.item?.plane===p&&(k>>4)===at.item.quarter
      const color=slots[k].bits[p]?(used?'#55e3cf':'#8596a6'):p<q.depth?'#284354':'#132f3f'
      svg+='<rect x="'+(x0+dx*k+.5)+'" y="'+y+'" height="'+(height-7)+'" width="6.2" rx="1" fill="'+color+'" '+
        (selected?'stroke="#ffb371"':'')+'/>'
    }
  }
  for(let j=0;j<=4;j++){
    const x=x0+dx*j*16
    svg+='<path d="M'+x+' 24 V217" stroke="#628395"/>'+
      '<text x="'+x+'" y="244" text-anchor="middle">'+(slots[0].width-1+j*16)+'</text>'
  }
  if(!q.invalid)svg+='<path d="M'+(x0+dx*q.prefix)+' 12 V219" stroke="white" stroke-width="2"/>'
  const grid=el('packedGrid')
  grid.innerHTML=svg+'</svg>'
  const click=(box,e)=>new DOMPoint(e.clientX,e.clientY).matrixTransform(box.querySelector('svg').getScreenCTM().inverse())
  grid.onclick=e=>{
    const k=Math.min(63,Math.max(0,Math.floor((click(grid,e).x-x0)/dx)))
    packedChange({width:slots[k].width})
  }
  const min=q.invalid?0:q.limit,max=q.invalid?1:Math.max(cycles[1].value,min+1)
  const x=t=>76+434*t/q.latency,y=v=>211-176*(v-min)/(max-min)
  svg='<svg viewBox="0 0 552 266" width="100%">'
  for(const amount of [...new Set([min,Math.round((max+min)/2),max])]){
    svg+='<path d="M76 '+y(amount)+' H510" stroke="#365467"/>'+
      '<text x="68" y="'+(y(amount)+5)+'" text-anchor="end">'+amount+'</text>'
  }
  let d='M'+x(1)+' '+y(cycles[1].value)
  for(const r of cycles){
    if(r.tick>1)d+=' H'+x(r.tick)+' V'+y(r.value)
    if(r.tick===0||r.tick===q.latency||r.tick%Math.ceil(q.latency/6)===0&&q.latency-r.tick>=Math.ceil(q.latency/12))
      svg+='<text x="'+x(r.tick)+'" y="244" text-anchor="middle">'+r.tick+'</text>'
  }
  svg+='<path d="'+d+'" stroke="#55e3cf" fill="none" stroke-width="3"/>'
  for(const r of cycles.slice(1))svg+='<circle cx="'+x(r.tick)+'" cy="'+y(r.value)+'" r="3.5" fill="#55e3cf"/>'
  svg+='<path d="M'+x(at.tick)+' 17 V218" stroke="white" stroke-dasharray="4 4"/>'
  if(at.value!==null)svg+='<circle cx="'+x(at.tick)+'" cy="'+y(at.value)+'" r="6" fill="#ffb371"/>'
  const chart=el('packedChart')
  chart.innerHTML=svg+'</svg>'
  chart.onclick=e=>packedChange({cursor:Math.max(0,Math.min(q.latency,Math.round((click(chart,e).x-76)*q.latency/434)))})
}
function renderPacked(){
  packedView=packedStudy(PACKED_DATA,packedState)
  const {settings:s,query:q,at,packet,sample,reuse}=packedView
  el('packedExamples').setAttribute('aria-label',tr('查表示例','ROM examples'))
  for(const b of el('packedExamples').children){
    const k=b.dataset.example
    b.textContent=tr(...packedNames[k])
    b.setAttribute('aria-pressed',['profile','width','mv'].every(name=>s[name]===PACKED_EXAMPLES[k][name]))
  }
  for(const [j,p] of PACKED_PROFILES.entries())el('packedProfile').options[j].text=
    j+' · '+(p.model==='stretch'?tr('伸长','Stretch'):tr('应力','Stress'))+' · '+p.lengthUm+' µm · '+p.pct+'% g · '+p.shuntPct+'% Cg₀'
  for(const [id,v] of [['Profile',s.profile],['Width',s.width],['Mv',s.mv],['Frame',s.frame]])el('packed'+id).value=v
  for(const id of ['Match','Prove'])el('packed'+id).disabled=q.invalid
  el('packedCursor').max=q.latency
  el('packedCursor').value=at.tick
  el('packedPrev').disabled=at.tick===0
  for(const id of ['Next','End'])el('packed'+id).disabled=at.response
  const verdict=r=>r.invalid?tr('越界','Invalid'):r.proved?tr('通过','Pass'):tr('无结论','Inconclusive')
  el('packedSummary').innerHTML=[
    [tr('块 / 前缀长度','Block / prefix'),q.invalid?'—':q.block+' / '+q.prefix,!q.invalid],
    [tr('应答延迟','Response latency'),q.latency+tr(' 拍',' clocks'),true],
    [verdict(q),q.invalid?'—':q.limit+' mV',q.proved]
  ].map(([label,value,ok])=>'<div data-pass="'+ok+'"><span>'+label+'</span><b>'+value+'</b></div>').join('')
  const i=at.item
  const stages={accept:tr('接收请求','Accept'),descriptor:tr('读描述字','Descriptor'),fetch:tr('取首字','Fetch'),decode:tr('扣减','Subtract')}
  text('packedHead',tr('差额位权','Bit weights')+' · '+q.depth+tr(' 层',' planes'))
  text('packedRead','t = '+at.tick+' / '+q.latency)
  text('packedAction',stages[at.stage]+(at.value===null?'':' · '+at.value+' mV')+(at.response?' · '+verdict(q):''))
  text('packedFormula',q.invalid?tr('越界 · 禁止读取差额','Invalid · No residual fetch'):
    q.base+' − '+q.bias+' × '+q.prefix+' − '+(q.base-q.bias*q.prefix-q.limit)+' = '+q.limit+' mV')
  packedPaint(packedView)
  el('packedWord').innerHTML=i?Array.from({length:16},(_,k)=>{
    const bit=(i.word>>k)&1
    return '<span data-bit="'+bit+'" data-used="'+(k<i.size)+'"><small>'+(i.quarter*16+k+1)+'</small>'+bit+'</span>'
  }).join(''):''
  text('packedStatus',i?tr('字地址 ','Word address ')+i.address+' · '+i.ones+' × '+(1<<i.plane)+' = '+(i.ones<<i.plane)+' mV · '+
    tr('引用块 ','Used by blocks ')+reuse.join(', '):q.invalid?tr('输入不在表内。上图显示回退地址，不产生有效电压上限。','Input outside the table. The fallback address shown above supplies no valid limit.'):
    q.items.length?tr('从第 3 拍开始处理差额字。','Residual words start at clock 3.'):tr('只读描述字即可应答。','The descriptor alone determines the response.'))
  text('packedPacket',packet.map(n=>n.toString(16).padStart(4,'0')).join(' '))
  text('packedReply','#'+s.frame+' · '+tr('配置 ','Profile ')+sample.profile+' · '+sample.width+tr(' 格',' ticks')+' · '+sample.mv+' mV · '+verdict(sample))
}

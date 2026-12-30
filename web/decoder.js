Object.assign(strings,{
  decoderTag:['28 / 数字电路 · 定点解码器','28 / Digital logic · Fixed-point decoder'],
  decoderTitle:['位移区间求交与定点取整','Interval intersection and fixed-point rounding'],
  decoderIntro:['两次充电分别持续 1 拍和 29 拍，读数误差允许 ±1 码。只读表按 RCₛ₀ 为 4 拍、保持比 4、寄生比 25% 计算。点「先取整的误判」，比较两个分界编号。','The two charge times are 1 and 29 ticks. The lookup table allows ±1 code per reading and assumes RCₛ₀ of 4 ticks, a hold ratio of 4 and 25% parasitic capacitance. Choose Rounding error to compare the boundary indices.'],
  decoderPair:['在 27 区载入固定方案 ↗','Load fixed design in 27 ↗'],
  decoderCsv:['逐拍 CSV','Clocks CSV'],decoderRecords:['串口 CSV','Serial CSV'],
  decoderA:['短码 A','Short A'],decoderB:['长码 B','Long B'],decoderSubmit:['解码','Decode'],
  decoderWait:['暂停接收拍数','Stall ticks'],decoderHandshake:['解码器握手','Decoder handshake'],
  decoderTimingNote:['移动游标查看时钟沿之前的信号。输入于第 0 拍接收，结果从第 4 拍起可取。接收端暂停时，输出保持不变。','Move the cursor to inspect signals before each edge. Input is accepted on edge 0. Output is available from edge 4 and stays stable during a stall.'],
  decoderSerial:['PL20D001 · 板级仿真记录','PL20D001 · Board simulation records'],
  decoderPrevious:['← 上一条','← Previous'],decoderNext:['下一条 →','Next →'],
  decoderScope:['分界编号从 0 到 1210。比较编号后，只对非空交集的外端点做向外取整，定点单位为初始间隙的 1/65536。串口回放扫描 326,013 组输入，只发送 3,636 组可行记录。上方手动暂停仅用于单笔握手实验，不改变固定回放的时钟。12 MHz 为离线数字回放约束，未连接实板。','Cut indices run from 0 to 1210. Compare indices first, then round the outer endpoints of a nonempty intersection outward in units of 1/65536 gap. Serial replay scans 326,013 pairs and sends the 3,636 feasible records. The manual stall affects only the transaction above. The 12 MHz constraint applies to offline digital replay. No physical board was connected.'],
  dualDecode:['把读数送到 28 区 ↗','Send readings to 28 ↗']
})
const decoderExamples=[
  ['最宽区间','Widest interval',1023,1026,0],['先取整的误判','Rounding error',711,1808,0],
  ['末端分支','Tail branch',625,1832,0],['暂停 5 拍','Stall 5',970,1258,5],
  ['双越界','Both out of range',8191,0,2],['最后一条','Last record',1025,1028,15]
]
const decoderStages={accept:['接收请求','Accept'],join:['分界求交','Intersect'],lower:['下界','Lower'],
  upper:['上界','Upper'],hold:['等待接收','Waiting'],transfer:['交付结果','Transfer'],idle:['可再次请求','Ready again']}
const decoderSequenceData=decoderSequence(decodeOfflineBytes(DECODER_DATA))
let decoderState=decoderSettings(DECODER_DEFAULT),decoderGrid,decoderView,decoderVisible=false,decoderEdge=4
let decoderFormState
function changeDecoder(first,second,stalls){
  decoderState=decoderSettings({first,second,stalls})
  decoderEdge=stalls?4+Math.floor(stalls/2):4
  renderDecoder(true)
}
for(const [,,a,b,wait] of decoderExamples){
  const button=document.createElement('button')
  button.onclick=()=>changeDecoder(a,b,wait)
  el('decoderExamples').append(button)
}
el('decoderForm').onsubmit=e=>{
  e.preventDefault()
  changeDecoder(el('decoderA').valueAsNumber,el('decoderB').valueAsNumber,+el('decoderWait').value)
}
for(let i=0;i<=15;i++)el('decoderWait').add(new Option(i,i))
el('decoderWait').onchange=()=>{
  if(el('decoderForm').reportValidity())el('decoderForm').requestSubmit()
  else el('decoderWait').value=decoderState.stalls
}
el('dualDecode').onclick=()=>{
  changeDecoder(dualView.first,dualView.second,0)
  jumpLab('decoderLab')
}
el('decoderPair').onclick=()=>{
  dualState=dualSettings({...DUAL_DEFAULT,firstTicks:1,secondTicks:29,focus:'worst'})
  changeMeter(METER_DEFAULT)
  jumpLab('dualLab')
}
el('decoderCsv').onclick=()=>save('decoder-clocks.csv',decoderStepsCsv(decoderView),'text/csv')
el('decoderRecords').onclick=()=>save('decoder-frames.csv',decoderFramesCsv(decoderSequenceData),'text/csv')
function decoderMove(direction){
  const {rows}=decoderSequenceData
  const index=decoderView.frame?.id
  const row=rows[index===undefined?(direction>0?0:rows.length-1):index+direction]
  if(row)changeDecoder(row.first,row.second,decoderState.stalls)
}
el('decoderPrevious').onclick=()=>decoderMove(-1)
el('decoderNext').onclick=()=>decoderMove(1)
el('decoderCursor').oninput=e=>showDecoderEdge(+e.target.value)
el('decoderTiming').onclick=e=>{
  const rect=el('decoderTiming').firstElementChild.getBoundingClientRect()
  const index=Math.floor(((e.clientX-rect.left)*700/rect.width-134)*decoderView.steps.length/550)
  showDecoderEdge(Math.max(0,Math.min(decoderView.nextEdge,index)))
}
function showDecoderEdge(edge){
  const {steps}=decoderView
  decoderEdge=edge
  const current=steps[edge]
  el('decoderCursor').max=steps.length-1
  el('decoderCursor').value=edge
  el('decoderCursor').setAttribute('aria-label',tr('解码器时钟沿','Decoder clock edge'))
  text('decoderFocus',tr('第 ','Edge ')+edge+tr(' 拍 · ',' · ')+tr(...decoderStages[current.stage]))
  const keys=['request','ready','response','take']
  const n=steps.length,w=550/n
  let svg='<svg viewBox="0 0 700 246" width="100%" aria-hidden="true">'
  svg+='<rect x="'+(134+edge*w)+'" y="4" width="'+w+'" height="235" fill="#2e5061"/>'
  for(const s of steps){
    const x=134+s.edge*w
    svg+='<path d="M'+x+' 5v230" stroke="#426272"/>'
    if(n<12||s.edge%2===0)svg+='<text x="'+(x+w/2)+'" y="26" text-anchor="middle">'+s.edge+'</text>'
  }
  for(const [i,key] of keys.entries()){
    const y=72+i*51
    svg+='<text x="117" y="'+(y-6)+'" text-anchor="end">'+key+'</text>'
    let path=''
    for(const s of steps){
      const pos=y-(s[key]?27:0)
      path+=(s.edge?'V'+pos:'M134 '+pos)+'H'+(134+(s.edge+1)*w)
    }
    svg+='<path d="'+path+'" fill="none" stroke="'+(i<2?'#51e3cf':'#ffad6b')+'" stroke-width="3.4"/>'
  }
  el('decoderTiming').innerHTML=svg+'</svg>'
  const chart=el('decoderTiming')
  chart.scrollLeft=Math.max(0,chart.scrollWidth*(134+(edge+.5)*w)/700-chart.clientWidth/2)
  const signals=keys.map(k=>k+' '+Number(current[k]))
  if(current.response)signals.push('status '+current.status,'tail '+Number(current.tail),'Q16 '+current.lower+' … '+current.upper)
  text('decoderSignals',signals.join(' · '))
}
function renderDecoder(force=false){
  if(!force&&!decoderVisible)return
  decoderGrid??=decoderTable()
  const r=decoderReading(decoderGrid,decoderSequenceData,decoderState)
  decoderView=r
  el('decoderExamples').setAttribute('aria-label',tr('解码实例','Decoder examples'))
  for(const [i,[zh,en,a,b,w]] of decoderExamples.entries()){
    const button=el('decoderExamples').children[i]
    button.textContent=tr(zh,en)
    button.setAttribute('aria-pressed',String(a===decoderState.first&&b===decoderState.second&&w===decoderState.stalls))
  }
  // Visibility and language changes can repaint between typing and submit.
  // Refresh the form only when a new transaction or project replaces it.
  if(decoderFormState!==decoderState){
    el('decoderA').value=decoderState.first
    el('decoderB').value=decoderState.second
    el('decoderWait').value=decoderState.stalls
    decoderFormState=decoderState
  }
  text('decoderTransfer',tr('交付 ','Transfer ')+r.returnEdge+' · '+tr('再请求 ','Next ')+r.nextEdge)
  showDecoderEdge(Math.min(decoderEdge,r.nextEdge))
  text('decoderStatus',r.status+' · '+[r.tail?tr('可行，使用末端分支','Valid via tail'):tr('可行','Valid'),
    tr('短码越界','Short out of range'),tr('长码越界','Long out of range'),tr('区间无交集','No intersection')][r.status])
  const bounds=pair=>pair?pair.join(' → '):'—'
  const items=[[tr('短码分界','Short cuts'),bounds(r.a)],[tr('长码分界','Long cuts'),r.b.map(bounds).join(' / ')||'—'],
    [tr('交集分界','Joint cuts'),bounds(r.interval)],[tr('定点输出','Fixed bounds'),r.interval?bounds(r.fixed):'—'],
    [tr('定点宽度','Fixed width'),r.interval?r.width:'—']]
  el('decoderRanks').innerHTML=items.map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+v+'</dd></div>').join('')
  text('decoderBounds',r.real?'x/g  '+r.real.map(x=>fmt(x,8)).join(' … '):
    r.roundedOnly?tr('提前取整会放行 ','Rounding first admits ')+r.roundedOnly.join(' … '):
    'A 625–1025 · B 1023–1835')
  text('decoderExplain',r.real?tr('向外取整增加的跨度为 ','Outward rounding adds ')+fmt(r.padding*65536,5)+tr(' 个定点单位。',' fixed units.'):
    r.roundedOnly?tr('两个原始区间错开，向外取整后才出现重叠。','The original intervals are disjoint. Only outward rounding creates overlap.'):
    tr('先检查 A，再检查 B。无效输出保持为零。','A is checked before B. Invalid bounds are held at zero.'))
  const f=r.frame
  el('decoderPrevious').disabled=f?.id===0
  el('decoderNext').disabled=f?.id===decoderSequenceData.rows.length-1
  text('decoderRecord',f?'#'+f.id+' · '+tr('字节偏移 ','Byte offset ')+f.offset+' · TX '+tr('起始拍 ','start tick ')+f.tick:
    tr('无串口记录，向前或向后跳到末条或首条。','No record. Previous and Next jump to the last or first record.'))
  el('decoderBytes').innerHTML=f?[f.first,f.second,f.lower,f.upper].map((v,i)=>
    '<div>'+['A','B','lower','upper'][i]+'<b>'+v.toString(16).toUpperCase().padStart(4,'0').match(/../g).join(' ')+'</b></div>').join(''):''
}
new IntersectionObserver(entries=>{
  decoderVisible=entries.at(-1).isIntersecting
  if(decoderVisible)renderDecoder()
},{rootMargin:'200px'}).observe(el('decoderLab'))

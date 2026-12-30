Object.assign(strings,{
  uartTag:['14 / FPGA 串口回放','14 / FPGA serial replay'],
  uartTitle:['接收时钟偏差与起始位漏检','Receiver clock error and missed start bits'],
  uartIntro:['发送端固定为 1 Mbaud、8N1，接收端按自身波特率的 16 倍采样。在同一段 TX 波形上移动采样点。找到接收时钟偏慢的边界，再调慢 1 ppm，检查停止位。','The sender uses 1 Mbaud, 8N1. The receiver samples at 16 times its own baud rate. Move the sampling points along the same TX trace. At the slowest setting that still works, slow the receiver by another 1 ppm and check the stop bit.'],
  uartExport:['逐字节 CSV','Bytes CSV'],uartMatched:['时钟匹配','Matched clocks'],uartLimit:['慢端边界','Slow bound'],
  uartLate:['再慢 1 ppm','1 ppm slower'],uartEarly:['快端越界','Past fast bound'],uartData:['数据位错','Data error'],
  uartPpm:['接收频偏 / ppm','Receiver error / ppm'],uartPhase:['接收初相 / 16','Receiver phase / 16'],
  uartByte:['字节编号 0–81927','Byte 0–81927'],uartGo:['查看','Inspect'],uartFirst:['首个错误','First error'],
  uartPrev:['← 前一字节','← Previous'],uartNext:['后一字节 →','Next byte →'],uartNextError:['下一处错误','Next error'],
  uartScale:['一格为 1 µs，含 12 个发送时钟。S 为起始位，P 为停止位。橙点表示采样越界。字节以十六进制显示。','Each division is 1 µs or 12 TX clocks. S marks start, P marks stop. Orange dots indicate samples outside their bit. Bytes are hexadecimal.'],
  uartChoose:['从 5,120 条记录中选择一帧','Choose one of 5,120 frames'],
  uartRule:['报警规则','Trip rule'],uartFind:['定位首次报警字段','Locate trip field'],
  uartReplay:['回放原始断电指令 ↗','Replay original command ↗'],
  uartScope:['波形来自 12 MHz 数字回放的 RTL 和综合后通用网表。两者的 315,088 次跳变逐拍相同。接收器假设边沿理想、无抖动，恰好同拍时读取新电平。频偏只改变串口解码，不改变报警和断电。未接入实板。','RTL and generic netlist simulations at 12 MHz produced the same 315,088 TX edges. This model assumes ideal edges, no jitter and the new level at exact coincidences. Receiver drift changes decoding only. The trip and switch are upstream. No board was connected.']
})
const uartFields={
  header:['流头','Header'],id:['编号','Path ID'],phase:['相位','Phase'],rule:['规则','Rule'],delay:['延迟','Delay'],
  trip:['首报拍','Trip tick'],cut:['断电拍','Cut tick'],run:['连续计数','Streak'],flags:['标志','Flags'],
  index:['首报序号','Trip index'],samples:['有效拍数','Valid count']
}
let uartState={...UART_DEFAULT},uartCapture,uartRun,uartPending=false
const uartHex=v=>v<0?'—':v.toString(16).padStart(2,'0').toUpperCase()
const uartValue=v=>v<0?'—':'0x'+uartHex(v)
const uartWrong=i=>!uartRun.stop[i]||uartRun.received[i]!==uartCapture.bytes[i]
function changeUart(delta){
  uartState=uartSettings({...uartState,...delta})
  renderUart()
}
for(const [id,errorPpm,byte] of [['uartMatched',0,0],['uartLimit',-43750,129],['uartLate',-43751,129],['uartEarly',55556,2939],['uartData',75000,83]])
  el(id).onclick=()=>changeUart({errorPpm,phase:0,byte})
el('uartForm').onsubmit=e=>{
  e.preventDefault()
  changeUart({errorPpm:el('uartPpm').valueAsNumber,byte:el('uartByte').valueAsNumber,phase:+el('uartPhase').value})
}
el('uartFirst').onclick=()=>changeUart({byte:uartRun.first})
el('uartPrev').onclick=()=>changeUart({byte:uartState.byte-1})
el('uartNext').onclick=()=>changeUart({byte:uartState.byte+1})
el('uartNextError').onclick=()=>{
  for(let i=1;i<=UART_LENGTH;i++){
    const byte=(uartState.byte+i)%UART_LENGTH
    if(uartWrong(byte)){changeUart({byte});break}
  }
}
el('uartExport').onclick=()=>save('uart.csv',txCsv(uartCapture,uartRun),'text/csv')
atlasChoices(el('uartPhase'),0,15,String)
atlasChoices(el('uartOffset'),0,31,String)
for(const id of UART_CASES)el('uartCase').add(new Option('#'+id,String(id)))
for(const delay of CUT_DELAYS)el('uartDelay').add(new Option(delay*10/CUT_RATE+' µs',String(delay)))
atlasChoices(el('uartRule'),0,3,i=>NOISE_RULES[i].join(' / N '))
el('uartFind').onclick=()=>{
  const frame=uartFrameIndex(...['uartCase','uartOffset','uartRule','uartDelay'].map(id=>+el(id).value))
  changeUart({byte:8+16*frame+8})
  el('uartReadout').scrollIntoView({block:'center'})
}
el('uartReplay').onclick=()=>{
  if(!uartCapture||uartState.byte<8)return
  const {id,phase,delay,rule}=txProbe(uartCapture,uartRun,uartState.byte).frame
  const {config,drive}=populationCase(id)
  cutState=cutoffSettings({rule,delay})
  cutFocus=true
  loadProbe({config:{...config,holdSamples:NOISE_RULES[rule][1]},drive,phase,front:FRONTS[3]})
  jumpLab('cutoff')
}

function plotUart(probe){
  const {samples,events}=probe
  const host=el('uartPlot')
  const extent=144,x=t=>18+t*5.5,y=level=>level?45:119
  const layers=[]
  let level=1,path='M 5 '+y(level)
  for(const t of events){level=1-level;path+=' H '+x(t)+' V '+y(level)}
  path+=' H '+x(extent)
  for(let j=0;j<12;j++){
    const name=j===0?'S':j===9?'P':j>9?'':'D'+(j-1)
    layers.push('<path d="M '+x(j*12)+' 29 V 142" stroke="#3d5664" stroke-dasharray="4 4"/>')
    layers.push('<text x="'+x(j*12+6)+'" y="20" fill="#c5dce6" text-anchor="middle">'+name+'</text>')
  }
  layers.push('<path d="'+path+'" fill="none" stroke="#5be8cd" stroke-width="3"/>')
  for(const point of samples){
    const color=point.inside?'#f4ffff':'#ffab69'
    layers.push('<path d="M '+x(point.x)+' 32 V 135" stroke="'+color+'" opacity=".45"/>')
    layers.push('<circle cx="'+x(point.x)+'" cy="'+y(point.value)+'" r="6" stroke="#092130" stroke-width="2" fill="'+color+'"/>')
    layers.push('<text x="'+x(point.x)+'" y="160" fill="'+color+'" text-anchor="middle">'+point.value+'</text>')
  }
  host.innerHTML='<svg width="100%" viewBox="0 0 828 170" aria-hidden="true" font-size="16" font-family="monospace">'+layers.join('')+'</svg>'
  host.setAttribute('aria-label',samples.length?tr('采样顺序 ','Sample order ')+samples.map(s=>s.value).join(' '):tr('漏收，未采样','Missed start, no samples'))
  text('uartBits','TX '+uartValue(probe.original)+' → RX '+uartValue(probe.received)+' · '+tr('起始拍 ','Start tick ')+probe.start+
    (samples.length?' · '+tr('停止位 ','Stop bit ')+Number(probe.stop):''))
}
function showUartFrame(probe){
  const f=probe.frame
  el('uartReplay').hidden=!f
  const group=el('uartRecord')
  group.replaceChildren()
  if(!f){
    text('uartFrame',tr('流头','Header')+' · PL20v001')
    return
  }
  for(const [id,key] of [['uartCase','id'],['uartOffset','phase'],['uartRule','rule'],['uartDelay','delay']])el(id).value=f[key]
  text('uartFrame',tr('发送帧 ','Sent frame ')+f.frame+' · #'+f.id+' · '+tr('相位 ','Phase ')+f.phase+' · '+NOISE_RULES[f.rule].join(' / N ')+
    ' · '+tr('首报拍 ','Trip tick ')+(f.trip??'—')+' · '+tr('断电拍 ','Cut tick ')+(f.cut??'—'))
  group.setAttribute('aria-label',tr('发送帧字段','Sent frame fields'))
  for(let j=0;j<16;j++){
    const byte=f.offset+j
    const b=document.createElement('button')
    b.textContent=uartHex(uartCapture.bytes[byte])
    b.title='#'+byte+' · '+tr(...uartFields[UART_FIELDS[j]])+' · '+b.textContent
    b.setAttribute('aria-label',b.title)
    b.className=uartWrong(byte)?'bad':''
    b.setAttribute('aria-pressed',String(probe.byte===byte))
    b.tabIndex=probe.byte===byte?0:-1
    b.onclick=()=>{changeUart({byte});group.children[j].focus({preventScroll:true})}
    group.append(b)
  }
  atlasArrow(group)
}

function explainUart(probe){
  const {byte,original,received,field,stop,samples}=probe
  text('uartReadout','#'+byte+' · '+tr(...uartFields[field])+' · '+uartValue(original)+' → '+uartValue(received))
  let title,why
  if(received<0){
    title=tr('漏收起始位','Missed start')
    why=tr('起始位下降沿到来时，接收器仍在处理上一段数据。这一字节没有自己的接收采样点。','The receiver was still busy at this falling edge. No samples belong to this byte.')
  }else if(!stop){
    title=tr('停止位读成了 0','Stop bit read as 0')
    why=samples[9].x>=120?tr('采样太晚，已经进入下一字节的起始位。下一次下降沿到来时，接收器还没有空闲。','The late stop sample lands in the next start bit. Its falling edge arrived while the receiver was busy.'):
      tr('采样太早，仍处在数据最高位 D7。','The early stop sample still sees data bit D7.')
  }else if(received!==original){
    title=tr('停止位正确，数据已改变','Valid stop, changed data')
    const mismatch=samples.filter(s=>s.bit>0&&s.bit<9&&s.expected!==s.value).map(s=>'D'+(s.bit-1)).join(', ')
    why=tr('读错的数据位为 ','Changed data bits ')+mismatch
  }else{
    title=tr('整字节接收正确','Byte received correctly')
    why=samples.every(s=>s.inside)?tr('起始位、8 个数据位和停止位都在各自的时间窗内采样。','The start, eight data bits and stop were sampled within their intended windows.'):
      tr('有采样点越界，但相邻电平相同，读数碰巧未变。','Some samples lie outside their intended bits. Adjacent levels happen to agree.')
  }
  text('uartVerdict',title)
  text('uartWhy',why)
  text('uartMargin',samples.length?tr('停止位采样在第 ','Stop sample at tick ')+samples[9].x.toFixed(7)+
    tr(' 拍，有效区间为 [108, 120)。',' · Target window [108, 120).'):tr('请回看前一字节的停止位。','Inspect the previous stop bit.'))
}
async function loadUart(){
  uartPending=true
  try{
    uartCapture=unpackTx(await unpackOffline(UART_DATA))
    if(!singleSection||currentSection==='uart')renderUart()
    renderLink(currentSection==='linkLab')
    renderFaults(currentSection==='faultLab')
    if(pendingLinkJump)jumpLab(pendingLinkJump)
  }catch(error){
    text('uartStatus',tr('串口波形解压失败，请检查离线包。','Cannot unpack the TX trace. Check the offline package.'))
    console.error(error)
  }finally{uartPending=false}
}
function renderUart(){
  if(!uartCapture){
    text('uartStatus',tr('正在读取本页的 TX 波形…','Reading the embedded TX trace…'))
    if(!uartPending)loadUart()
    return
  }
  el('uartOutput').hidden=false
  el('uartExport').disabled=false
  el('uartLink').disabled=false
  const {errorPpm,phase,byte}=uartState
  el('uartPpm').value=errorPpm
  el('uartPhase').value=phase
  el('uartByte').value=byte
  if(!uartRun||uartRun.settings.errorPpm!==errorPpm||uartRun.settings.phase!==phase)
    uartRun=receiveTx(uartCapture,uartState)
  const {good,badData,badStop,missed,extra,first}=uartRun
  el('uartPrev').disabled=byte===0
  el('uartNext').disabled=byte===UART_LENGTH-1
  el('uartFirst').disabled=el('uartNextError').disabled=first===null
  const counts=[[tr('正确','Correct'),good],[tr('数据错','Data error'),badData],[tr('停止位错','Bad stop'),badStop],[tr('漏收','Missed'),missed],[tr('额外起始','Extra starts'),extra]]
  el('uartCounts').innerHTML=counts.map(([label,n],j)=>'<div class="'+(j>0&&n?'error':'')+'"><span>'+label+'</span><b>'+atlasNumber(n)+'</b></div>').join('')
  text('uartStatus','TX 1,000,000 · RX '+atlasNumber(1000000+errorPpm)+' baud · '+
    (first===null?tr('全部 81,928 字节正确','All 81,928 bytes correct'):tr('首个错误在字节 #','First error at byte #')+first))
  const probe=txProbe(uartCapture,uartRun,byte)
  plotUart(probe)
  explainUart(probe)
  showUartFrame(probe)
}

Object.assign(strings,{
  linkTag:['23 / 数字电路 · 12 倍时钟接收','23 / Digital logic · 12× receiver'],
  linkTitle:['丢了一个字节，为什么等到帧末才报错？','Why wait until the end of a record to report a lost byte?'],
  linkIntro:['选择「漏一字节」，看看第 24 个有效字节到来时发生了什么。再选「坏停止位」，比较错误位置、接收计数和下一次同步。','Choose Dropped byte and inspect the 24th accepted byte. Switch to Bad stop and compare the error position, accepted count and next sync.'],
  linkExport:['接收脉冲 CSV','Receiver CSV'],linkPulse:['脉冲序号','Pulse index'],linkGo:['定位','Go'],
  linkPrev:['上一拍输出','Prev pulse'],linkNext:['下一拍输出','Next pulse'],
  linkFlow:['关键事件 · 点击定位','Key events · Select to inspect'],
  linkToUart:['回到 14 区对照 ↗','Compare in 14 ↗'],uartLink:['在 23 区按 12 倍时钟接收此字节 ↗','Inspect this byte on the 12× receiver in 23 ↗'],
  linkScope:['固定 12 MHz、1 Mbaud、8N1。上图白点为引脚采样值，下图为经过两拍同步后接收逻辑看到的电平。字节或错误先锁存，解析器下一拍处理。脉冲序号从 0 起，包含起始位和停止位错误。原始发送流只有一个报头，四组故障实验另附完整报头和首帧。数字仿真未覆盖实板和亚稳态。','Fixed 12 MHz clock, 1 Mbaud, 8N1. White dots mark pin samples. The lower trace shows the level seen by the logic after two synchronizer clocks. The parser handles each registered byte or error on the next clock. Pulse indices start at zero and include start and stop errors. The original stream has one header. Each fault sequence appends a fresh header and the first record. The digital simulation excludes hardware measurements and metastability.']
})
const linkLabels={
  captured:['原始时序','Original timing'],clean:['连续发送','Back to back'],
  dropped_byte:['漏一字节','Dropped byte'],bad_stop:['坏停止位','Bad stop'],
  header_interference:['报头受扰','Header change'],false_start:['短起始位','Short start']
}
const linkReasons=[
  null,
  ['起始位只持续了三拍。第六拍确认时已经回到高电平，不接收字节。','The low lasts three clocks. At the six-clock check the pin is high again. No byte is accepted.'],
  ['停止位采到低电平，整字节作废。接收器先等待空闲高电平，解析器重新搜索完整报头。','The stop sample is low. The byte is discarded. The receiver waits for high idle and the parser searches for a new header.'],
  ['报头的第四个字节应为 0x30，实际为 0x58。接收器保留这次计数，解析器重新搜索报头。','The fourth header byte is 0x58 instead of 0x30. It counts as received. Header matching restarts.'],
  ['缺少首字节后，下一帧的首字节补到了第 16 个位置。字节帧格式都正确，拼出的器件编号却不在记录表内。','After a missing first byte, the next record supplies byte 16. Every UART word is framed correctly, but the assembled case ID is outside the table.'],
  ['字段可解码，记录顺序与预期不同。','The record is well formed but out of sequence.']
]
const linkNames=[null,['起始位错误','Start error'],['停止位错误','Stop error'],['报头不符','Header mismatch'],['字段错误','Field error'],['顺序错误','Order error']]
let linkState=linkSettings(LINK_DEFAULT),linkResult,linkVisible=false,linkMarks=[],linkEvents=[]
function linkStep(pulse){
  linkState=linkSettings({...linkState,pulse})
  renderLink(true)
}
function linkSummaryLabel(r){
  if(r.code)return 'E'+r.code+' · '+tr(...linkNames[r.code])
  if(r.flags&8)return tr('末帧 · 完成','Last record · Done')
  if(r.flags&4)return tr('有效帧 ','Record ')+r.latched
  if(r.flags&1)return tr('同步成功','In sync')
  if(r.synced)return tr('组帧中','Assembling record')
  return tr('搜索报头','Searching for header')
}
for(const scenario of Object.keys(linkLabels)){
  const b=document.createElement('button')
  b.dataset.scenario=scenario
  b.onclick=()=>{
    const pulse={clean:23,captured:23,bad_stop:8,dropped_byte:23,header_interference:3,false_start:0}[scenario]
    linkState=linkSettings({scenario,pulse})
    renderLink(true)
  }
  el('linkScenarios').append(b)
}
el('linkForm').onsubmit=e=>{e.preventDefault();linkStep(el('linkPulse').valueAsNumber)}
el('linkSlider').oninput=()=>linkStep(+el('linkSlider').value)
el('linkPrev').onclick=()=>linkStep(linkState.pulse-1)
el('linkNext').onclick=()=>linkStep(linkState.pulse+1)
el('linkExport').onclick=()=>save('receiver-'+linkState.scenario+'.csv',linkCsv(linkResult),'text/csv')
el('uartLink').onclick=()=>{
  linkState=linkSettings({scenario:'captured',pulse:uartState.byte})
  jumpLab('linkLab')
}
el('linkToUart').onclick=()=>{
  changeUart({byte:linkState.pulse})
  jumpLab('uart')
}
function renderLink(force=false){
  if(!linkVisible&&!force)return
  if(!uartCapture){
    text('linkStatus',tr('正在读取第 14 区发送波形…','Loading the TX waveform from 14…'))
    return
  }
  const {scenario,pulse}=linkState
  if(linkResult?.stimulus.scenario!==scenario){
    linkResult=linkReplay(uartCapture,scenario)
    linkMarks=[]
    linkEvents=[]
    for(const [i,r] of linkResult.rows.entries())if(r.flags){
      linkEvents.push(i)
      if(r.flags!==4||r.latched===0)linkMarks.push(i)
    }
  }
  const {rows,frames,syncs,errors,received,completions}=linkResult
  const r=rows[pulse],full=scenario==='clean'||scenario==='captured'
  el('linkOutput').hidden=false
  el('linkExport').disabled=false
  text('linkStatus','')
  el('linkScenarios').setAttribute('aria-label',tr('接收场景','Receiver scenarios'))
  for(const b of el('linkScenarios').children){
    const name=b.dataset.scenario
    b.textContent=tr(...linkLabels[name])
    b.setAttribute('aria-pressed',String(scenario===name))
  }
  const stats=[[tr('全程脉冲','All pulses'),rows.length],[tr('有效字节','Accepted'),received],
    [tr('同步次数','Syncs'),syncs],[tr('错误','Errors'),errors],[tr('有效帧','Records'),frames],[tr('完整流','Complete'),completions]]
  el('linkSummary').innerHTML=stats.map(([k,v])=>'<div>'+k+'<b>'+atlasNumber(v)+'</b></div>').join('')
  const label=linkSummaryLabel(r)
  text('linkByte','#'+pulse+'  ·  '+(r.byte===null?tr('字节无效','Invalid byte'):uartValue(r.byte)))
  text('linkTime',tr('起始拍 ','Start tick ')+r.start)
  text('linkVerdict',label)
  el('linkVerdict').classList.toggle('link-error',!!r.code)
  let why
  if(r.code)why=tr(...linkReasons[r.code])
  else if(r.flags&8)why=tr('末帧有效与全流完成同时置位，接收端回到报头搜索状态。','Record valid and stream complete assert together. The parser returns to header search.')
  else if(r.flags&4)why=tr('16 个字节已到齐。编号、相位、规则、延迟及结果字段通过检查。','All 16 bytes have arrived. Case, phase, rule, delay and result fields passed the checks.')
  else if(r.flags&1)why=tr('已接收完整 PL20v001。下一字节从第 0 帧开始。','The PL20v001 header is complete. The next byte starts record 0.')
  else if(r.synced)why=tr('本帧已收 ','Record progress ')+r.offset+' / 16 · '+tr('等待完整记录。','Waiting for the rest of the record.')
  else why=tr('已连续匹配报头 ','Header match ')+r.header+' / 8 · PL20v001'
  text('linkExplanation',why)
  const cells=[[tr('接收计数','Accepted'),r.before+' → '+r.received],
    [tr('错误位置','Error position'),r.code?r.before:'—'],
    [tr('解析后同步状态','After parsing'),r.synced?tr('已同步','In sync'):tr('搜索中','Searching')]]
  el('linkRead').innerHTML=cells.map(([k,v])=>'<dt>'+k+'</dt><dd>'+v+'</dd>').join('')
  const frame=r.fields
  text('linkFields',frame?'ID '+frame[1]+' · φ '+frame[2]+' · '+NOISE_RULES[frame[3]].join(' / N ')+' · D '+frame[4]+
    '\n'+tr('首报 ','Trip ')+(frame[5]===65535?'—':frame[5])+' · '+tr('切断 ','Cut ')+(frame[6]===65535?'—':frame[6])+
    ' · '+tr('样本 ','Samples ')+frame[10]:'')
  const stages=[[tr('起始确认','Start check'),r.start+8],[r.uartError?tr('接收报错','RX error'):tr('字节有效','Byte valid'),r.rxTick],
    [tr('解析器处理','Parser'),r.parserTick]]
  el('linkStages').innerHTML=stages.map(([k,v])=>'<div>'+k+'<b>'+v+'</b></div>').join('')
  for(const id of ['linkPulse','linkSlider']){
    el(id).max=rows.length-1
    el(id).value=pulse
  }
  el('linkSlider').setAttribute('aria-label',tr('脉冲序号','Pulse index'))
  el('linkSlider').setAttribute('aria-valuetext',pulse+' · '+label)
  el('linkPrev').disabled=pulse===0
  el('linkNext').disabled=pulse===rows.length-1
  el('linkToUart').hidden=!full
  el('linkToFault').hidden=!full||pulse<8
  const prev=linkEvents.findLast(i=>i<pulse),next=linkEvents.find(i=>i>pulse)
  for(const [id,idx,title] of [['linkBefore',prev,tr('上个事件','Prev event')],['linkAfter',next,tr('下个事件','Next event')]]){
    text(id,title)
    el(id).disabled=idx===undefined
    el(id).onclick=()=>linkStep(idx)
  }
  const marks=el('linkMarks')
  marks.setAttribute('aria-label',tr(...strings.linkFlow))
  if(marks.childElementCount!==linkMarks.length)marks.replaceChildren(...linkMarks.map(()=>document.createElement('button')))
  for(const [j,i] of linkMarks.entries()){
    const row=rows[i],b=marks.children[j]
    b.innerHTML='<span>#'+i+' · '+linkSummaryLabel(row)+'</span><b>'+tr('第 ','Tick ')+row.parserTick+tr(' 拍','')+'</b>'
    b.classList.toggle('link-error',!!row.code)
    b.setAttribute('aria-pressed',String(i===pulse))
    b.onclick=()=>linkStep(i)
  }
  text('linkNote',full?
    tr('仅列报头、首帧和末帧。用「上个事件」「下个事件」逐帧移动。前往 14 区时保留该区的独立接收频偏和初相。','The list shows sync and the first and last records. Use the event buttons to visit every record. Section 14 retains its own receiver rate and phase.'):
    tr('时间按复位解除后的首个上升沿为第 0 拍。错误位置取本次处理前的有效字节数。','Tick zero is the first rising edge outside reset. Error position counts bytes accepted before the current result.'))
  drawLink()
}
new IntersectionObserver(entries=>{
  linkVisible=entries.at(-1).isIntersecting
  if(linkVisible)renderLink()
},{rootMargin:'400px'}).observe(el('linkLab'))
function drawLink(){
  const host=el('linkPlot'),w=host.clientWidth
  if(!linkResult||w<90||linkResult.stimulus.scenario!==linkState.scenario)return
  const {row,levels,first,last,samples}=linkProbe(linkResult,linkState.pulse)
  const x=t=>4+(w-9)*(t-first)/(last-first)
  const y=(offset,v)=>offset+(v?0:35)
  const fragments=[]
  const label=(a,b,c,color='#d1e8ee',anchor='middle')=>
    fragments.push('<text x="'+a+'" y="'+b+'" font-size="11" fill="'+color+'" text-anchor="'+anchor+'">'+c+'</text>')
  const pin=48,logic=138
  label(2,14,tr('引脚电平','Pin level'),MINT,'start')
  label(w-1,14,tr('白点 · 采样','White · sample'),'#fff','end')
  label(2,120,tr('接收逻辑 · 延迟 2 拍','Logic · 2 clocks later'),ORANGE,'start')
  for(const [j,p] of samples.entries()){
    const left=x(p.tick-6),right=x(p.tick+6)
    if(j%2===0||row.uartError&&j===samples.length-1)
      fragments.push('<rect x="'+left+'" y="23" width="'+(right-left)+'" height="71" fill="'+
        (row.uartError&&j===samples.length-1?'#773e40':'#1d4253')+'"/>')
    label(x(p.tick),37,j===0?'S':j===9?'P':'D'+(j-1))
    fragments.push('<path d="M'+x(p.tick)+' '+y(pin,p.level)+' L'+x(p.logicTick)+' '+y(logic,p.level)+'" stroke="#acbeca" stroke-dasharray="2 4" opacity=".72"/>')
    label(x(p.logicTick),194,p.level)
  }
  for(const [offset,delay,color] of [[pin,0,MINT],[logic,2,ORANGE]]){
    let path='M'+x(first+delay)+' '+y(offset,levels[0])
    for(let i=1;i<levels.length-delay;i++)if(levels[i]!==levels[i-1])path+=' H'+x(first+i+delay)+' V'+y(offset,levels[i])
    fragments.push('<path d="'+path+' H'+x(last)+'" stroke="'+color+'" fill="none" stroke-width="2.5"/>')
    for(const p of samples)
      fragments.push('<circle cx="'+x(p.tick+delay)+'" cy="'+y(offset,p.level)+'" r="'+(w>350?4.5:3.3)+'" fill="'+(delay?ORANGE:'white')+'" stroke="#0d2635"/>')
  }
  host.innerHTML='<svg width="'+w+'" height="201" aria-hidden="true">'+fragments.join('')+'</svg>'
  host.setAttribute('aria-label',tr('引脚采样序列 ','Pin samples ')+samples.map(p=>p.level).join(' ')+' · '+el('linkVerdict').textContent)
}
new ResizeObserver(drawLink).observe(el('linkPlot'))

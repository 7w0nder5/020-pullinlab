Object.assign(strings,{
  faultTag:['24 / 数字电路 · 记录一致性','24 / Digital logic · Record consistency'],
  faultTitle:['一位数据变了，十帧一起看能发现吗？','Can ten records reveal a changed bit?'],
  faultIntro:['选择「首帧少一个样本」。15 变成 14 后，单帧的字段仍然合法。找到第一处差异，再勾选「十帧同位翻转」观察变化。','Choose One fewer sample. A count of 14 instead of 15 still satisfies the parser. Find the first discrepancy, then try Flip in all ten records.'],
  faultExport:['本组 CSV','Group CSV'],faultGridExport:['全图 CSV','Map CSV'],faultFrame:['帧编号','Record'],
  faultRepeat:['十帧同位翻转','Flip in all ten records'],faultNext:['下个可通过解析的帧','Next parser pass'],
  faultMapTitle:['单帧翻转 · 通过解析的次数','Single flips · Parser passes'],
  faultAxes:['字节 ↓  位 →','Byte ↓  Bit →'],
  faultGroupTitle:['十档延迟 · 点击任一帧移动翻转位置','Ten delays · Choose a record to move the flip'],
  faultReference:['去 23 区看原始字节 ↗','Original byte in 23 ↗'],
  linkToFault:['去 24 区翻转数据位 ↗','Flip a bit in 24 ↗'],
  faultScope:['上图每格统计 5,120 次独立翻转，位置从 0 起，D0 为最低位。下方十帧共用一条观测序列。比较末尾连续计数、样本数、首报拍、首报索引及标志低三位。切断拍和切断标志随延迟变化，不参加组内比较。组内一致不能保证与原始记录一致。','Each map cell covers 5,120 separate flips. Positions start at zero and D0 is the low bit. Ten records share a single observation sequence. The checker compares final streak, sample count, trip tick, first index and the low three flag bits. The delay-dependent cut tick and cut flag are excluded. Agreement within a group cannot establish agreement with the source.']
})
const faultExamples=[
  ['首帧少一个样本','One fewer sample',0,15,0,false],
  ['末帧才改变','Last record',9,15,0,false],
  ['字段越界','Field error',0,12,1,false],
  ['规则错序','Order error',0,5,0,false],
  ['共同变化','Common change',0,15,0,true]]
let faultState=faultSettings(FAULT_DEFAULT),faultTable,faultView,faultVisible=false
function changeFault(patch,focus=false){
  faultState=faultSettings({...faultState,...patch})
  renderFaults(true)
  if(focus)el('faultMap').querySelector('[aria-pressed=true]').focus({preventScroll:true})
}
for(const [i,[,,frame,offset,bit,repeat]] of faultExamples.entries()){
  const button=document.createElement('button')
  button.dataset.example=String(i)
  button.onclick=()=>changeFault({frame,offset,bit,repeat})
  el('faultExamples').append(button)
}
el('faultForm').onsubmit=e=>{e.preventDefault();changeFault({frame:el('faultFrame').valueAsNumber})}
el('faultRepeat').onchange=()=>changeFault({repeat:el('faultRepeat').checked})
el('faultNext').onclick=()=>changeFault({frame:faultNext(faultTable,faultState),repeat:false})
el('faultReference').onclick=()=>{
  linkState=linkSettings({scenario:'captured',pulse:8+faultState.frame*16+faultState.offset})
  jumpLab('linkLab')
}
el('linkToFault').onclick=()=>{
  const index=linkState.pulse-8
  faultState=faultSettings({frame:Math.floor(index/16),offset:index%16,bit:0,repeat:false})
  jumpLab('faultLab')
}
el('faultExport').onclick=()=>save('fault-group.csv',faultGroupCsv(faultView),'text/csv')
el('faultGridExport').onclick=()=>save('fault-map.csv',faultGridCsv(faultTable),'text/csv')
function setupFaultTable(){
  faultTable=faultGrid(uartCapture.bytes)
  const map=el('faultMap')
  const label=value=>{
    const span=document.createElement('span')
    span.textContent=value
    map.append(span)
  }
  label('#')
  for(let bit=7;bit>=0;bit--)label('D'+bit)
  for(let offset=0;offset<16;offset++){
    label(offset)
    for(let bit=7;bit>=0;bit--){
      const b=document.createElement('button')
      const cell=faultTable.cells[offset*8+bit]
      const passes=cell.mismatch+cell.consistent
      b.dataset.position=String(offset*8+bit)
      b.textContent=passes||'·'
      b.style.setProperty('--pass',String(passes/5120))
      b.className=passes?'fault-pass':''
      b.onclick=()=>changeFault({offset,bit},true)
      map.append(b)
    }
  }
  atlasArrow(map,8)
}
function renderFaults(force=false){
  if(!faultVisible&&!force)return
  if(!uartCapture){
    text('faultStatus',tr('正在解压原始发送波形…','Reading the transmitter trace…'))
    return
  }
  if(!faultTable)setupFaultTable()
  text('faultStatus','')
  el('faultOutput').hidden=false
  el('faultGridExport').disabled=el('faultExport').disabled=false
  const {frame,offset,bit,repeat}=faultState
  el('faultFrame').value=frame
  el('faultRepeat').checked=repeat
  el('faultExamples').setAttribute('aria-label',tr('翻转实例','Flip examples'))
  for(const [i,b] of Array.from(el('faultExamples').children).entries()){
    const [zh,en,f,o,k,m]=faultExamples[i]
    b.textContent=tr(zh,en)
    b.setAttribute('aria-pressed',String(frame===f&&offset===o&&bit===k&&repeat===m))
  }
  const map=el('faultMap')
  map.setAttribute('aria-label',tr(...strings.faultMapTitle))
  for(const b of map.querySelectorAll('button')){
    const c=faultTable.cells[+b.dataset.position],active=c.offset===offset&&c.bit===bit
    b.setAttribute('aria-pressed',String(active))
    b.tabIndex=active?0:-1
    b.title='#'+c.offset+' '+tr(...uartFields[UART_FIELDS[c.offset]])+' · D'+c.bit+' · '+
      tr('解析通过 ','Parser passes ')+(c.mismatch+c.consistent)+' / 5120'
    b.setAttribute('aria-label',b.title)
  }
  const c=faultTable.cells[offset*8+bit]
  const passes=c.mismatch+c.consistent
  const next=faultNext(faultTable,faultState)
  el('faultNext').disabled=next===null
  text('faultKey',tr('点号表示零次。颜色越亮，通过次数越多。','A dot means zero. Brighter cells pass more often.'))
  text('faultCounts','#'+offset+' D'+bit+' · E4 '+c.fields+' · E5 '+c.order+' · '+tr('通过 ','Pass ')+passes+' / 5120')
  faultView=faultStudy(uartCapture.bytes,faultState)
  const {action,first,mask,error,rows,selected:s,begin}=faultView
  const summary={
    fields:['E4 · 字段错误','E4 · Field error'],order:['E5 · 顺序错误','E5 · Order error'],
    mismatch:['单帧通过，组内发现差异','Parser pass · Group mismatch'],
    consistent:['内容已变，组内仍一致','Changed data · Group agrees']
  }
  text('faultVerdict',tr(...summary[action]))
  const field=tr(...uartFields[UART_FIELDS[offset]])
  text('faultChange','#'+frame+' · '+field+' [+'+offset+'] D'+bit+' · '+uartValue(s.source[offset])+' → '+uartValue(s.edited[offset]))
  const binary=(v,label)=>'<div><span>'+label+'</span>'+Array.from({length:8},(_,j)=>{
    const k=7-j
    return '<b'+(k===bit?' class="flipped"':'')+'>'+((v>>k)&1)+'</b>'
  }).join('')+'</div>'
  el('faultBits').innerHTML=binary(s.source[offset],tr('原值','Before'))+binary(s.edited[offset],tr('修改','After'))
  const reason=error?
    tr('帧 #'+error.index+' 在字节位置 '+error.position+' 被拒绝。解析器退出同步，本组没有完整核对结果。',
      'Record #'+error.index+' fails at byte position '+error.position+'. Sync is lost and this group cannot complete.'):
    mask?tr('序号 '+first+' 首次与第 0 条记录不同。只能定位差异出现的时刻，不能仅凭此决定哪条记录正确。',
      'Slot '+first+' first disagrees with slot 0. The detection point alone cannot identify the correct record.'):
    tr('十条记录的核对字段仍然一致。需要独立参考才能看见共同变化。','All ten signatures still agree. An independent reference is needed to reveal a common change.')
  text('faultExplain',reason)
  const metrics=[
    [tr('处理到的帧数','Records processed'),rows.filter(r=>r.consumed).length+' / 10'],
    [tr('首次差异序号','First differing slot'),first??'—'],
    [tr('整组差异掩码','Group mask'),mask??'—'],
    [tr('与首帧不同','Different from slot 0'),error?'—':rows.filter(r=>r.difference).length],
    [tr('解析错误位置','Parser error position'),error?.position??'—']]
  el('faultMetrics').innerHTML=metrics.map(([k,v])=>'<dt>'+k+'</dt><dd>'+v+'</dd>').join('')
  const group=el('faultGroup')
  group.setAttribute('aria-label',tr(...strings.faultGroupTitle))
  if(!group.childElementCount){
    for(let i=0;i<10;i++){
      const b=document.createElement('button')
      b.onclick=()=>{changeFault({frame:faultView.begin+i});b.focus({preventScroll:true})}
      group.append(b)
    }
    atlasArrow(group)
  }
  for(const [i,b] of Array.from(group.children).entries()){
    const r=rows[i]
    b.setAttribute('aria-pressed',String(r.index===frame))
    b.tabIndex=r.index===frame?0:-1
    const label=!r.consumed?tr('未处理','Skipped'):r.code?'E'+r.code:r.difference?
      tr('不同','Differs'):i===0?tr('基准','Base'):tr('一致','Equal')
    b.innerHTML='<span>'+i+' · D '+CUT_DELAYS[i]+'</span><b>'+uartHex(r.edited[offset])+'</b><span>'+label+'</span>'
    b.classList.toggle('fault-edited',r.changed)
    b.classList.toggle('fault-warning',!!(r.code||r.difference))
    b.title='#'+r.index+' · '+uartValue(r.source[offset])+' → '+uartValue(r.edited[offset])
    b.setAttribute('aria-label',b.title+' · '+label)
  }
  const diff=GROUP_FIELDS.filter((_,i)=>mask&(1<<i)).map(k=>tr(...uartFields[k]))
  text('faultGroupText','#'+begin+'–'+(begin+9)+' · '+tr('每格显示所选字节的十六进制值。下划线标出修改帧。','Cells show the selected byte in hex. Underlines mark edits.')+
    (diff.length?tr(' 差异字段为 ',' Changed fields ')+diff.join(' / '):''))
}
new IntersectionObserver(entries=>{
  faultVisible=entries.at(-1).isIntersecting
  if(faultVisible)renderFaults()
},{rootMargin:'350px'}).observe(el('faultLab'))

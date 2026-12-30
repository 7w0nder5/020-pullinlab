Object.assign(strings,{
  guardTag:['39 / 数字电路 · 电压界查表','39 / Digital logic · Voltage lookup'],
  guardTitle:['电压表读错地址与存储位翻转','Voltage lookup with wrong addresses and bit flips'],
  guardIntro:['每条记录包含 14 位电压、11 位地址和 6 位校验。点一位将它翻转，查看电路的判定。调节请求地址时，读地址会跟着变。单独修改读地址可模拟取错记录。','Each word has 14 voltage bits, 11 address bits and 6 check bits. Toggle a position to corrupt the read. Moving the request sets both addresses. Move the read address separately to fetch a different word.'],
  guardExport:['512 帧 CSV','512 frames CSV'],guardSweep:['三错 CSV','Triples CSV'],
  guardFrame:['串口记录','Replay frame'],guardMv:['阶跃电压','Voltage step'],
  guardRequest:['请求地址','Request'],guardSource:['实际读址','Read address'],
  guardLegend:['V 电压 · T 地址 · P 校验 · Σ 总奇偶。橙底为翻转，下划线为电路改动。','V voltage · T tag · P check · Σ overall parity. Orange marks flips. Underlines mark circuit changes.'],
  guardClear:['清除故障','Clear faults'],guardRestore:['恢复本帧','Reload frame'],
  guardRaise:['上限 + 1 mV','Limit + 1 mV'],guardGo:['查材料配对 ↗','Material pairs ↗'],
  guardOriginal:['配对上限','Paired limit'],guardCorrection:['电路改动位置','Circuit change'],guardOutput:['查表输出','Lookup output'],
  guardTriples:['同址三错 · 4,495 种组合','Same-address triples · 4,495 patterns'],
  guardScope:['只适用于理想阶跃的模型判据。一个存储字中，错一位可纠正，错两位会被拦截，错三位可能被当成错一位。地址比较要求请求端保持正确。串口记录来自 RTL 和通用综合网表仿真，未接实板。','For the ideal step model only. Within a stored word, the code corrects one bit error and rejects two. Three bit errors can look like one. Address checks require an intact request. Serial records come from RTL and generic netlist simulations. No board was connected.']
})
const guardArchive=prepareGuard(ROBUST_DATA,decodeOfflineBytes(GUARD_DATA))
let guardState={...GUARD_DEFAULT},guardView=null
const guardNames={
  clean:['原始记录','Clean'],next:['多 1 mV','Add 1 mV'],single:['一位错','One flip'],
  double:['两位错','Two flips'],address:['错址','Wrong address'],triple:['三错误放行','False pass'],
  missing:['三错被拦截','Blocked triple'],spare:['空地址','Unused word']
}
const guardReasons=[
  ['校验一致','Checks agree'],['按单错纠正','Single-error correction'],
  ['校验拒绝','Check failure'],['地址不符','Tag mismatch'],
  ['请求越界','Request out of range'],['上限越界','Limit out of range']
]
function guardChange(patch){
  guardState=guardSettings({...guardState,...patch})
  renderGuard()
}
for(const key of Object.keys(guardNames)){
  const b=document.createElement('button')
  b.dataset.example=key
  b.onclick=()=>guardChange(GUARD_EXAMPLES[key])
  el('guardExamples').append(b)
}
for(let i=1;i<=31;i++){
  const button=document.createElement('button')
  const type=i===31?'Σ':!(i&(i-1))?'P':i<20?'V':'T'
  button.dataset.position=i
  button.dataset.type=type
  button.innerHTML='<span>'+i+'</span><b></b><small>'+type+'</small>'
  button.onclick=()=>guardChange({flips:guardState.flips^(1<<(i-1))})
  el('guardBits').append(button)
}
el('guardFrame').oninput=e=>guardChange(guardArchive.rows[e.target.valueAsNumber].settings)
el('guardRequest').oninput=e=>guardChange({request:e.target.valueAsNumber,source:e.target.valueAsNumber})
el('guardSource').oninput=e=>guardChange({source:e.target.valueAsNumber})
el('guardMv').oninput=e=>guardChange({mv:e.target.valueAsNumber})
el('guardClear').onclick=()=>guardChange({flips:0,source:guardState.request})
el('guardRestore').onclick=()=>guardChange(guardArchive.rows[guardState.frame].settings)
el('guardRaise').onclick=()=>guardChange({mv:guardView.expected+1})
el('guardExport').onclick=()=>save('guard-frames.csv',guardCsv(guardArchive.rows),'text/csv')
el('guardSweep').onclick=()=>save('guard-triples.csv',guardTripleCsv(guardArchive.bounds,guardState.request,guardState.mv),'text/csv')
el('guardGo').onclick=()=>{
  if(!guardView.known)return
  const {model,lengthUm,pct}=guardView.beam
  const family=robustFamily(REFIT_DATA,ROBUST_DATA,model,lengthUm)
  robustChange({model,lengthUm,pct,mv:guardState.mv,fit:family.points[pct-1].limiting[0]})
  jumpLab('robustLab')
}
function renderGuard(){
  guardView=guardStudy(guardArchive.bounds,guardState)
  const {settings:s,beam,expected,known,reference,vertices,decoded:r,overclaim,changedLimit}=guardView
  const archived=guardArchive.rows[s.frame]
  const same=setup=>Object.entries(setup).every(([k,v])=>s[k]===v)
  el('guardExamples').setAttribute('aria-label',tr('故障示例','Fault examples'))
  for(const b of el('guardExamples').children){
    const key=b.dataset.example
    b.textContent=tr(...guardNames[key])
    b.setAttribute('aria-pressed',same(GUARD_EXAMPLES[key]))
  }
  for(const [key,id,suffix] of [['frame','Frame',' / 511'],['request','Request',''],['source','Source',''],['mv','Mv',' mV']]){
    const input=el('guard'+id)
    input.value=s[key]
    const value=s[key]+suffix
    input.setAttribute('aria-valuetext',value)
    text(input.id+'Text',value)
  }
  text('guardDevice',beam?(beam.model==='stretch'?tr('含拉伸','Stretching'):tr('预应力','Prestress'))+
    ' · '+beam.lengthUm+' µm · '+beam.pct+'% g':tr('未分配地址','Unassigned address'))
  text('guardOrigin',same(archived.settings)?tr('串口原帧','Archived frame'):tr('手动改动 · 软件复算','Edited · Software replay'))
  el('guardBits').setAttribute('aria-label',tr('接收字，选择一位翻转','Received word, select a bit to toggle'))
  for(const b of el('guardBits').children){
    const p=Number(b.dataset.position),bit=(r.received>>(p-1))&1
    const changed=p===r.changed
    b.querySelector('b').textContent=bit
    b.setAttribute('aria-pressed',vertices.includes(p))
    b.dataset.change=changed
    const label=tr('第 '+p+' 位','Position '+p)+' · '+b.dataset.type+' · '+bit+(changed?' → '+(1-bit):'')
    b.setAttribute('aria-label',label)
    b.title=label
  }
  text('guardXor','S = '+r.syndrome+' · '+(r.odd?tr('奇','Odd'):tr('偶','Even'))+' · '+tr('翻转 ','Flips ')+vertices.length)
  text('guardOriginal',beam?expected+' mV':'—')
  text('guardCorrection',r.changed?'#'+r.changed:tr('无','None'))
  text('guardOutput',r.status<2?r.limit+' mV':tr('已拦截','Blocked'))
  el('guardSummary').dataset.bad=r.status>=2||changedLimit
  const result=overclaim?tr('错误放行。原始配对判据无结论。','False pass. The original paired test is inconclusive.'):
    changedLimit?tr('上限被改写。当前电压下两种判定','Corrupted limit. At this voltage the decisions ')+
      (reference===r.proved?tr('一致。','agree.'):tr('不一致。','differ.')):
    r.status>=2?tr('输出被抑制。','Output suppressed.'):
    r.proved?tr('当前阶跃通过模型判据。','The step passes the model test.'):tr('当前阶跃无结论。','Inconclusive for this step.')
  text('guardVerdict',tr('状态 ','Status ')+r.status+' · '+tr(...guardReasons[r.status])+' · '+
    tr('标签 ','Tag ')+r.tag+' · '+result+(vertices.length>2?tr(' 已超出双错保证范围。',' Beyond the two-error guarantee.'):''))
  text('guardWireTitle',tr('串口原帧 #','Archived frame #')+s.frame+' · PL20G001')
  text('guardWireBytes',archived.bytes.map(x=>x.toString(16).padStart(2,'0')).join(' '))
  text('guardWireTime',tr('时钟 ','Ticks ')+archived.start+' – '+archived.stop+' · 1 Mbaud')
  el('guardGo').disabled=!known
  el('guardSweep').disabled=!known
  el('guardRaise').disabled=!beam
  if(known){
    const x=guardTriples(guardArchive.bounds,s.request,s.mv)
    text('guardCounts',tr('拦截 ','Blocked ')+(4495-x.counts[1])+tr(' · 上限升高 ',' · Raised ')+x.larger+tr(' · 降低 ',' · Lowered ')+x.smaller)
    text('guardClaims',tr('未被拦截的误放行 ','False passes among accepted words ')+x.overclaims+
      tr(' · 误判无结论 ',' · False inconclusives ')+x.underclaims)
  }else{
    text('guardCounts',tr('请选择 0–1421 的地址和 0–12000 mV 的电压。','Use address 0–1421 and a step of 0–12000 mV.'))
    text('guardClaims','')
  }
}

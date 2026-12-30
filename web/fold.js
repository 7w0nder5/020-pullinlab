Object.assign(strings,{
  foldTagline:['40 / 数字电路 · 地址与电压','40 / Digital logic · Voltage and address'],
  foldTitle:['31 位记录的地址标签接线与检错','Tag wiring and error detection in a 31-bit word'],
  foldExport:['四位冲突 CSV','Collisions CSV'],foldAll:['全表对照 CSV','Full comparison CSV'],
  foldIntro:['写入时，把选定的电压位与地址位做异或。读出时，用电压位还原地址。原先能绕过校验的三位翻转会造成地址标签不匹配。点接线按钮断开一条线，查看冲突数的变化。','XOR selected voltage bits into the stored tag and undo the operation on readout. A triple that escaped the original checks can now leave a mismatched tag. Toggle a connection to see what changes.'],
  foldWires:['电压位 V → 标签位 T','Voltage V → tag T'],
  foldHint:['编号从 0 开始。亮线为已接通，虚线为断开。','Indices start at zero. Solid lines are connected. Dashed lines are open.'],
  foldBefore:['原始','Direct'],foldAfter:['当前接线','Wired'],foldMetric:['本次查表','Lookup'],
  foldAttach:['接通全部','Connect all'],foldRemove:['全部断开','Disconnect all'],
  foldWitness:['载入三错冲突','Load a triple'],foldLoad:['取第 39 区输入','Use §39 input'],foldReturn:['在第 39 区改位 ↗','Edit flips in §39 ↗'],
  foldCosts:['同一串口回放 · 12 MHz 目标','Same serial replay · 12 MHz target'],
  foldTrade:['接通全部后，RAM 仍为 25 块，逻辑单元从 470 增至 479。三次布局最低频率从 24.23 降至 22.54 MHz。','With all taps, RAM stays at 25 blocks and logic cells rise from 470 to 479. Minimum frequency over three routes falls from 24.23 to 22.54 MHz.'],
  foldScope:['同一读址、请求完好、15 条线全接通时，可纠正单错，拦截二至四位翻转。错址时只保证拦截另加至多两位翻转。接线修改同时作用于写入和读出。枚举计数不代表故障概率。','With matched addresses, an intact request and all 15 taps, the design corrects one error and rejects two to four flips. A wrong address is covered with up to two extra flips. Edits affect both encoding and decoding. Pattern counts do not give fault probabilities.']
})
let foldState={...FOLD_DEFAULT},foldView=null
const foldRows=FOLD_DATA.trim().split('\n').slice(1).map(line=>line.split(',').map(Number))
const foldNames={triple:['三错','Triple'],quad:['四错','Quadruple'],cut:['断 V1','Open V1'],v8:['断 V8','Open V8'],
  five:['五错误放行','Five flips'],six:['六错误放行','Six flips'],other:['错址叠加三错','Wrong word + three'],one:['单错纠正','Single error']}
function foldChange(patch){
  foldState=foldSettings({...foldState,...patch})
  renderFold()
}
for(const key of Object.keys(foldNames)){
  const b=document.createElement('button')
  b.dataset.example=key
  b.onclick=()=>foldChange(FOLD_EXAMPLES[key])
  el('foldExamples').append(b)
}
for(const [k,[i,j]] of FOLD_TAPS.entries()){
  const b=document.createElement('button')
  b.textContent='V'+i+' → T'+j
  b.dataset.tap=k
  b.onclick=()=>foldChange({taps:foldState.taps^(1<<k)})
  b.onfocus=b.onpointerenter=()=>foldHighlight(k)
  b.onblur=b.onpointerleave=()=>foldHighlight(-1)
  el('foldTaps').append(b)
}
function foldHighlight(active){
  const host=el('foldNetwork')
  for(const path of host.querySelectorAll('path'))path.setAttribute('class',active<0?'':Number(path.dataset.tap)===active?'selected':'dimmed')
}
el('foldRequest').oninput=e=>foldChange({request:e.target.valueAsNumber,source:e.target.valueAsNumber})
el('foldSource').oninput=e=>foldChange({source:e.target.valueAsNumber})
el('foldMv').oninput=e=>foldChange({mv:e.target.valueAsNumber})
el('foldAttach').onclick=()=>foldChange({taps:32767})
el('foldRemove').onclick=()=>foldChange({taps:0})
el('foldWitness').onclick=()=>{
  const mask=foldFirst(foldView)
  if(mask!==null)foldChange({flips:mask})
}
el('foldLoad').onclick=()=>{
  const {request,source,mv,flips}=guardState
  if(request<1422&&source<1422&&mv<=12000)foldChange({request,source,mv,flips})
}
el('foldReturn').onclick=()=>{
  const {request,source,mv,flips}=foldState
  guardChange({request,source,mv,flips})
  jumpLab('guardLab')
}
el('foldExport').onclick=()=>save('tag-collisions.csv',foldSupportCsv(foldView),'text/csv')
el('foldAll').onclick=()=>save('tag-counts.csv',FOLD_DATA,'text/csv')
function foldDraw(){
  let svg='<svg viewBox="0 0 560 172" xmlns="http://www.w3.org/2000/svg">'
  const x=i=>20+i*40,y=i=>30+i*50
  for(const [k,[i,j]] of FOLD_TAPS.entries()){
    const enabled=Boolean(foldState.taps&(1<<k))
    svg+='<path data-tap="'+k+'" data-on="'+enabled+'" d="M'+x(i)+' 33 C'+x(i)+' 86 '+y(j)+' 86 '+y(j)+' 139"/>'
  }
  for(const [n,at,cy,base] of [[14,x,21,'V'],[11,y,151,'T']]){
    for(let i=0;i<n;i++){
      const left=at(i)
      svg+='<rect x="'+(left-18)+'" y="'+(cy-13)+'" width="36" height="26" rx="6"/><text x="'+left+'" y="'+(cy+5)+'">'+base+i+'</text>'
    }
  }
  el('foldNetwork').innerHTML=svg+'</svg>'
  for(const [k,b] of Array.from(el('foldTaps').children).entries()){
    b.setAttribute('aria-pressed',Boolean(foldState.taps&(1<<k)))
    if(document.activeElement===b)foldHighlight(k)
  }
}
function renderFold(){
  foldView=foldStudy(guardArchive.bounds,foldState)
  const {settings:s,beam,reference,positions,enabled,direct,mixed}=foldView
  el('foldExamples').setAttribute('aria-label',tr('查表示例','Lookup examples'))
  el('foldTaps').setAttribute('aria-label',tr('选择接线','Wiring switches'))
  for(const b of el('foldExamples').children){
    const key=b.dataset.example
    b.textContent=tr(...foldNames[key])
    b.setAttribute('aria-pressed',Object.entries(FOLD_EXAMPLES[key]).every(([k,v])=>s[k]===v))
  }
  for(const [key,id,suffix] of [['request','Request',''],['source','Source',''],['mv','Mv',' mV']]){
    const input=el('fold'+id)
    input.value=s[key]
    input.setAttribute('aria-valuetext',s[key]+suffix)
    text(input.id+'Text',s[key]+suffix)
  }
  text('foldActive',enabled+' / 15')
  foldDraw()
  text('foldSelection',(beam.model==='stretch'?tr('含拉伸','Stretching'):tr('预应力','Prestress'))+
    ' · '+beam.lengthUm+' µm · '+beam.pct+'% g · '+reference+' mV')
  const rows=[
    ['tag',tr('恢复标签','Tag'),r=>r.decoded.tag],
    ['status',tr('状态码','Status'),r=>r.decoded.status],
    ['limit',tr('查表输出','Output'),r=>r.decoded.status<2?r.decoded.limit+' mV':tr('拦截','Blocked')],
    ['result',tr('判定','Verdict'),r=>r.overclaim?tr('误放行','False pass'):r.decoded.status>=2?'—':r.decoded.proved?tr('通过','Pass'):tr('无结论','Inconclusive')],
    ['minimum',tr('最小位差','Min. distance'),r=>r.minimum],
    ['supports',tr('四位冲突','4-bit collisions'),r=>r.supports.length],
    ['three',tr('三错误放行','False passes · 3'),r=>r.falsePass*4],
    ['four',tr('四错误放行','False passes · 4'),r=>r.falsePass]
  ]
  el('foldTable').querySelector('tbody').innerHTML=rows.map(([key,label,fn])=>
    '<tr data-row="'+key+'"><th scope="row">'+label+'</th>'+[direct,mixed].map(r=>
      '<td data-alert="'+(key==='result'&&r.overclaim)+'">'+fn(r)+'</td>').join('')+'</tr>').join('')
  const flips=positions.length?positions.join(', '):tr('无','None')
  text('foldMessage',tr('翻转位号 ','Flips ')+flips+' · '+tr('下四行枚举当前地址对，误放行按当前阶跃统计。','The last four rows scan this address pair. False passes use the selected step.'))
  el('foldWitness').disabled=foldFirst(foldView)===null
  el('foldLoad').disabled=guardState.request>=1422||guardState.source>=1422||guardState.mv>12000
  const row=foldRows[s.request]
  text('foldAllHeader',tr('全表三错误放行 · 请求 ','All triple false passes · Request ')+s.request+' · '+(reference+1)+' mV')
  text('foldAllCounts',tr('原始 → 全接通。同址 ','Direct → fully wired. Same address ')+row[2]+' → '+row[6]+
    tr(' 组，另 1,421 个读址共 ',' patterns. Across 1,421 other addresses ')+row[3]+' → '+row[7]+tr(' 组。',' patterns.'))
}

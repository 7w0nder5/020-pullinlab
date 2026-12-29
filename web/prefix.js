Object.assign(strings,{
  prefixTitle:['最短回放 · 配过 511 拍延迟，就测过实际断电吗？','Shortest replay · Does setting delay 511 test the cut?'],
  prefixIntro:['只用两组都有电路记录的 16 个块偏移。每块从复位拍开始，不能跳拍。两组保留相同的块和长度，各自覆盖全部 20 项计数。勾选附加条件，观察最短回放怎样改变。','Use the 16 offsets with circuit traces in both runs. Start at reset and keep consecutive ticks. Use identical offsets and lengths for both runs. Each run must cover all 20 counters. Add requirements to see how the shortest replay changes.'],
  prefixWait:['两组都等满 511 拍再断电','Observe both cuts after 511 ticks'],
  prefixDiff:['六个输出都出现过跨组差异','See a difference on every output'],
  prefixSave:['最短回放 CSV','Shortest replay CSV'],
  prefixAction:['点偏移跳到保留的最后一拍。条形显示保留长度占整块的比例。新增项按上面列出的顺序计算。','Choose an offset to inspect its last retained tick. Bar widths represent retained lengths. New goals are counted in the order shown.']
})
let prefixView
function renderPrefixPanel(){
  if(!el('prefixLab').open||enduranceArchives.size!==2)return
  prefixView=prefixStudy(el('prefixWait').checked,el('prefixDiff').checked)
  const {cost,goals,choices,certificate}=prefixView
  text('prefixResult',tr('每组最少 ','Minimum per run · ')+cost+tr(' 拍，共 ',' ticks · ')+(cost*2)+
    tr(' 拍 · ',' total · ')+goals+tr(' 项要求',' goals'))
  const host=el('prefixRows')
  host.replaceChildren()
  for(const choice of choices){
    const {offset,length,added}=choice
    const b=document.createElement('button')
    b.dataset.offset=offset
    b.innerHTML='<b>'+tr('偏移 ','Offset ')+offset+'</b><span>'+length+tr(' 拍',' ticks')+'</span>'+
      '<span>+'+added.length+tr(' 项',' goals')+'</span><meter min="0" max="2048" value="'+length+'" aria-hidden="true"></meter>'
    b.title=added.join(', ')
    b.setAttribute('aria-label',b.textContent+' · '+b.title)
    b.onclick=()=>{
      setEndurance({profile:enduranceState.profile,offset,tick:length-1})
      el('enduranceTick').focus({preventScroll:true})
      el('enduranceGraph').scrollIntoView({block:'center'})
    }
    host.append(b)
  }
  text('prefixProof',tr('最短性核验通过。下列非负权重合计 ','Minimum verified. The nonnegative weights below sum to ')+
    certificate.lower+tr('。逐项检查了 ',' across ')+certificate.checked+
    tr(' 个覆盖改变的位置，每段覆盖的权重都不超过段长。',' coverage changes. No prefix covers more weight than its length.'))
  text('prefixPrices',Object.entries(certificate.prices).map(([k,n])=>k+' = '+n).join(' · '))
  el('prefixSave').disabled=false
}
el('prefixLab').ontoggle=renderPrefixPanel
el('prefixWait').onchange=renderPrefixPanel
el('prefixDiff').onchange=renderPrefixPanel
el('prefixSave').onclick=()=>save('stress-prefix.csv',
  prefixCsv(prefixView,(profile,offset)=>enduranceBlock(enduranceArchives.get(profile),offset)),'text/csv')

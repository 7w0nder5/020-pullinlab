Object.assign(strings,{
  durationTag:['45 / 量化 · 全域计数','45 / Quantization · Exact counts'],
  durationTitle:['脉宽量化前后的通行判定','Pulse acceptance before and after quantization'],
  durationIntro:['固定配置和电压，比较 8,588,361,792 组计时输入的放行结果。选一类差异，再点柱图或输入序号，回放对应的门控请求。','Choose a profile and voltage to compare gate decisions for 8,588,361,792 combinations of timing inputs. Select a type of disagreement, then click a bar or enter an index to replay a request.'],
  durationExport:['分布 CSV','Distribution CSV'],durationRecord:['复核记录 JSON','Check record JSON'],
  durationDistribution:['按 RC 下界分组','By RC floor'],durationBoundary:['时长分界 · RC','Time boundary · RC'],
  durationRank:['组内序号 · 从 0 开始','Index from zero'],durationPrev:['上一组','Previous'],
  durationNext:['下一组','Next'],durationLast:['末组','Last'],durationGate:['回放门控 ↗','Trace gate ↗'],
  durationNote:['每根柱子包含 128 个 RC 下界值，最后一根包含 127 个。序号按 RC 下界、总拍数、关断余量依次升序排列。计数只反映判据之间的差异，不能用来估计器件失效率。','Each bar covers 128 RC lower bounds except the last, which covers 127. Entries are sorted first by RC lower bound, then by total clocks and turn-off allowance. Counts show how often the tests disagree. They cannot predict device failure rates.']
})
let durationState={...DURATION_DEFAULT},durationView=null
const durationNames={
  first:['余数为 1','Remainder 1'],extra:['下取整越界','Floor overreach'],outside:['超过 8 RC','Beyond 8 RC'],
  zero:['零格拒绝','Zero rejected'],most:['最大损失','Largest loss'],risk:['最大越界数','Largest excess'],empty:['空组','Empty group']
}
const durationGroupNames={
  recovered:['上取整少放','Ceiling loss'],floorExcess:['下取整越界','Floor excess'],
  outside:['超出时长范围','Outside horizon'],zero:['下取整为零','Rounds to zero']
}
const durationReasons={
  recovered:['未量化公式与下取整均通过，上取整没有通过。','The direct and floor tests pass. The ceiling test does not.'],
  floorExcess:['下取整通过，未量化公式在 8 RC 以内无结论。','The floor test passes. The direct formula is inconclusive within 8 RC.'],
  outside:['下取整落在有效末格，实际预算超过 8 RC。','Rounding down lands in the final valid bin even though the budget exceeds 8 RC.'],
  zero:['上取整为一格且通过。下取整为零，控制器拒绝零宽请求。','The ceiling passes at one tick. Rounding down gives zero, which the controller rejects.']
}
function durationChange(patch){
  durationState=durationSettings({...durationState,...patch})
  renderDuration()
}
for(const [k,place] of [[durationNames,'durationExamples'],[durationGroupNames,'durationGroups']]){
  for(const key of Object.keys(k)){
    const b=document.createElement('button')
    b.dataset.key=key
    b.onclick=()=>durationChange(place==='durationExamples'?DURATION_EXAMPLES[key]:{group:key,rank:0})
    el(place).append(b)
  }
}
PACKED_PROFILES.forEach((r,i)=>el('durationProfile').add(new Option('',String(i))))
el('durationProfile').onchange=e=>durationChange({profile:Number(e.target.value),rank:0})
for(const [id,k] of [['Mv','mv'],['Rank','rank']]){
  const f=el('duration'+id)
  f.onchange=()=>{
    if(f.reportValidity())durationChange({rank:0,[k]:f.valueAsNumber})
    else f.value=k==='mv'?durationState.mv:durationView.rank
  }
}
el('durationPrev').onclick=()=>durationChange({rank:durationView.rank-1})
el('durationNext').onclick=()=>durationChange({rank:durationView.rank+1})
el('durationLast').onclick=()=>durationChange({rank:durationView.counts[durationState.group]-1})
el('durationGate').onclick=()=>{
  gateChange(durationView.request)
  jumpLab('gateLab')
}
el('durationExport').onclick=()=>save('duration-bins.csv',durationCsv(durationView),'text/csv')
el('durationRecord').onclick=()=>save('duration-record.json',durationRecord(durationView),'application/json')
function durationChartView(study){
  const bins=durationScan(study),k=study.settings.group
  const peak=Math.max(...bins.map(r=>r.bins[k]))
  const selected=study.selected
  const chart=el('durationChart')
  const current=selected?bins[Math.floor((selected.rc-1)/128)]:null
  text('durationPeak',tr('峰值 ','Max ')+peak)
  let svg='<svg width="100%" viewBox="0 0 560 213">'
  for(const y of [20,60,100,140,180])svg+='<path stroke="#456071" d="M24 '+y+' H536"/>'
  for(const [i,row] of bins.entries()){
    const n=row.bins[k],h=n?Math.max(1,160*n/peak):0
    const x=24+4*i
    if(row===current)svg+='<path d="M'+(x+2)+' 8 v174" stroke="#ffb371" stroke-dasharray="4 4" stroke-width="2"/>'
    svg+='<rect x="'+x+'" y="'+(180-h)+'" height="'+h+'" width="3.6" fill="'+(row===current?'#ffb371':'#55e3cf')+'"/>'+
      '<rect x="'+x+'" y="8" width="4" height="174" fill="transparent"><title>RC '+row.start+'–'+row.end+' · '+n+'</title></rect>'
  }
  for(const [x,label] of [[24,1],[152,4096],[280,8192],[408,12288],[534,16383]])
    svg+='<text x="'+x+'" y="205" text-anchor="middle">'+label+'</text>'
  if(!peak)svg+='<text x="280" y="93" text-anchor="middle">'+tr('该类无输入','Empty group')+'</text>'
  chart.innerHTML=svg+'</svg>'
  chart.onclick=e=>{
    const x=new DOMPoint(e.clientX,e.clientY).matrixTransform(chart.querySelector('svg').getScreenCTM().inverse()).x
    const r=bins[Math.floor((x-24)/4)]
    if(r?.bins[k])durationChange({rank:r.prior[k]})
  }
  text('durationBand',current?'RC '+current.start+'–'+current.end+' · '+current.bins[k]+tr(' 组',' tuples'):'—')
}
function renderDuration(){
  const v=durationView=durationStudy(PACKED_DATA,durationState)
  const {settings:s,rank,counts,selected,bracket:[a,b,c,d]}=v
  const n=counts[s.group]
  el('durationExamples').setAttribute('aria-label',tr('取整示例','Rounding examples'))
  el('durationGroups').setAttribute('aria-label',tr('选择差异类型','Select a difference'))
  for(const button of el('durationExamples').children){
    const k=button.dataset.key
    button.textContent=tr(...durationNames[k])
    button.setAttribute('aria-pressed',Object.entries(DURATION_EXAMPLES[k]).every(([key,value])=>s[key]===value))
  }
  for(const button of el('durationGroups').children){
    const k=button.dataset.key
    button.innerHTML='<span>'+tr(...durationGroupNames[k])+'</span><b>'+counts[k]+'</b>'
    button.setAttribute('aria-pressed',s.group===k)
  }
  for(const [i,r] of PACKED_PROFILES.entries())el('durationProfile').options[i].text=
    i+' '+(r.model==='stretch'?tr('伸长','Stretch'):tr('应力','Stress'))+' '+r.lengthUm+'µm '+r.pct+'%g '+r.shuntPct+'%Cg₀'
  el('durationProfile').value=s.profile
  el('durationMv').value=s.mv
  el('durationRank').max=Math.max(0,n-1)
  el('durationRank').value=rank??''
  el('durationRank').disabled=el('durationGate').disabled=!selected
  el('durationPrev').disabled=!rank
  el('durationNext').disabled=el('durationLast').disabled=!selected||rank===n-1
  text('durationRange',n?'/ '+(n-1):tr('空组','Empty'))
  text('durationProof',d?tr('分母和 ','Denominator sum ')+(b+d):tr('覆盖全程','Through horizon'))
  const rows=[
    [tr('通过端点','Passing endpoint'),a+' / '+b],[tr('未通过端点','Failing endpoint'),d?c+' / '+d:'—'],
    [tr('公式通过','Direct passes'),counts.direct],[tr('上取整通过','Ceiling passes'),counts.ceiling]]
  el('durationDetails').innerHTML=rows.map(([key,value])=>'<div><span>'+key+'</span><b>'+value+'</b></div>').join('')
  text('durationFormula',tr('最大通过格数 ','Last passing tick ')+counts.width+' / 8192')
  durationChartView(v)
  const cells=selected?[[tr('请求拍数','Request'),selected.ticks],[tr('关断余量','Tail'),selected.tail],
      [tr('合计拍数','Total'),selected.total],[tr('RC 下界','RC floor'),selected.rc]]:[]
  el('durationSelection').innerHTML=selected?cells.map(([key,value])=>'<div>'+key+' <b>'+value+'</b></div>').join(''):
    '<p>'+tr('当前配置和电压下没有这类差异。','No such difference at this profile and voltage.')+'</p>'
  text('durationExplain',tr(...durationReasons[s.group]))
}

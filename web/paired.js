Object.assign(strings,{
  pairLabel:['06 / 前端配对实验','06 / Paired front ends'],
  pairTitle:['四种读出前端的误报与漏报对照','False alarms and misses across four front ends'],
  pairExport:['配对 CSV','Pairs CSV'],
  pairIntro:['同一条轨迹、同一个采样相位，分别接入四种前端。器件固有频率固定为 100 kHz。含寄生电容的前端取静态电容的 25%，低通截止频率为 100 kHz。选一组前端，与理想读出逐次对照。','Compare four front ends on the same trace at the same sampling phase. The device frequency is 100 kHz. Where present, parasitic capacitance is 25% of the resting value and the low-pass cutoff is 100 kHz. Choose a front end to compare with the ideal readout.'],
  pairFilter:['筛选变化','Change'],
  pairBack:['上一组','Previous'],pairNext:['下一组','Next'],
  pairBoundary:['一条轨迹贡献 32 个相关相位。平均延迟只统计触限且两组均报警的序列，正值表示预警提前量减少。点击读数在 04 区载入该工况，会替换当前器件和驱动参数。','Each trace contributes 32 correlated phases. Mean delay covers only stops detected by both sensors. Positive delay reduces warning time. Selecting a reading loads it into 04, replacing the current device and drive settings.']
})
const frontNames=[['理想读出','Ideal'],['仅寄生','Capacitance'],['仅限带','Low pass'],['两者同时','Both effects']]
const changeNames={
  newMiss:['新增漏报','New miss'],suppressed:['消除误报','False alarm removed'],
  later:['报警延后','Later trip'],rescued:['消除漏报','Recovered stop'],
  newFalse:['新增误报','New false alarm'],earlier:['报警提前','Earlier trip'],
  same:['判定未变且无触限预警差','Same verdict and stop lead']
}
let pairFront=3, pairKind='newMiss', pairCursor=0, pairMatches=[]
const pairName=i=>tr(...frontNames[i])
el('pairHold').oninput=()=>update({...params,holdSamples:+el('pairHold').value})
el('pairExport').onclick=()=>save('paired.csv',pairedCsv(PAIR_DATA,params.holdSamples),'text/csv')
el('pairFilter').onchange=()=>{
  pairKind=el('pairFilter').value
  pairCursor=0
  collectPairs()
}
for(const [id,step] of [['pairBack',-1],['pairNext',1]]) el(id).onclick=()=>{
  pairCursor+=step
  showPair()
}

const pairSummaries=new Map()
function normalizePair(n){
  if(!pairSummaries.has(n))pairSummaries.set(n,pairedAudit(PAIR_DATA,n))
  const summary=pairSummaries.get(n)
  const s=summary.stats[pairFront]
  if(!s[pairKind])pairKind=Object.keys(changeNames).find(k=>s[k])
  pairCursor=Math.min(pairCursor,s[pairKind]-1)
  return summary
}
function renderPairs(n){
  const {hits,clears,stats}=normalizePair(n)
  el('pairHold').value=n
  text('pairN',n)
  text('pairTotals',tr('触限 '+hits+' 组 · 未触限 '+clears+' 组',hits+' stops · '+clears+' without a stop'))
  const host=el('pairProfiles')
  if(!host.childElementCount) FRONTS.forEach((_,i)=>{
    const card=document.createElement(i?'button':'div')
    if(i) card.onclick=()=>{
      pairFront=i
      pairCursor=0
      renderPairs(params.holdSamples)
    }
    host.append(card)
  })
  const metric=(title,count,total,kind)=>`<span>${title}<b>${count}</b></span><i class="${kind}"><em style="width:${100*count/total}%"></em></i>`
  stats.forEach((s,i)=>{
    const card=host.children[i]
    if(i) card.setAttribute('aria-pressed',String(pairFront===i))
    card.innerHTML='<strong>'+pairName(i)+'</strong>'+
      metric(tr('漏报','Misses'),s.misses,hits,'miss')+
      metric(tr('误报','False alarms'),s.falseAlarms,clears,'false')+
      '<span>'+tr('平均延迟','Mean delay')+'<b>'+(s.meanDelayUs===null?'—':fmt(s.meanDelayUs,3)+' µs')+'</b></span>'+
      '<small>'+tr('共同命中 ','Shared detections ')+s.sharedHits+'</small>'
  })
  const s=stats[pairFront]
  text('pairHeading',pairName(pairFront)+tr('与理想读出相比，新增 '+s.newMiss+' 次漏报，消除 '+s.suppressed+' 次误报',
    ' vs ideal · '+s.newMiss+' new misses, '+s.suppressed+' false alarms removed'))
  const select=el('pairFilter')
  select.replaceChildren()
  for(const [key,label] of Object.entries(changeNames)){
    const option=new Option(tr(...label)+' · '+s[key],key)
    option.disabled=!s[key]
    select.add(option)
  }
  select.value=pairKind
  collectPairs()
}

function collectPairs(){
  pairMatches=[]
  for(const row of pairedRows(PAIR_DATA,params.holdSamples))
    if(pairChange(row,pairFront)===pairKind) pairMatches.push(row)
  pairCursor=Math.max(0,Math.min(pairCursor,pairMatches.length-1))
  showPair()
}
function showPair(){
  const row=pairMatches[pairCursor]
  const {trace:{drive,voltagePct,dampingMilli,hitUs},phase,times}=row
  text('pairIndex',(pairCursor+1)+' / '+pairMatches.length)
  el('pairBack').disabled=pairCursor===0
  el('pairNext').disabled=pairCursor===pairMatches.length-1
  text('pairTrace',[tr(...names[drive]),voltagePct+'% Vπ','ζ '+fmt(dampingMilli/1000,3),
    tr('相位 ','Phase ')+phase+'/32',hitUs===null?tr('未触限','No stop'):tr('触限 ','Stop ')+fmt(hitUs,4)+' µs'].join(' · '))
  const host=el('pairReplay')
  host.replaceChildren()
  times.forEach((t,i)=>{
    const button=document.createElement('button')
    const label=t===null?(hitUs===null?tr('未报警','No trip'):tr('漏报','Miss')):
      (hitUs===null?tr('误报 ','False alarm '):tr('报警 ','Trip '))+fmt(t,4)+' µs'
    button.innerHTML='<span>'+pairName(i)+' ↗</span><strong>'+label+'</strong>'
    button.onclick=()=>{
      loadProbe(pairedSetup(PAIR_DATA,row,params.holdSamples,i))
      jumpLab('phaseLab','phaseIndex')
    }
    host.append(button)
  })
}

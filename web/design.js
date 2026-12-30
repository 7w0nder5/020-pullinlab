Object.assign(strings,{
  designLabel:['07 / 528 组报警设置','07 / 528 alarm settings'],
  designTitle:['按预警时间和误报上限选择阈值','Trip thresholds for a given warning time and false alarm limit'],
  designIntro:['先给 372 条轨迹设定误报率上限。在满足上限的设置中，选出按时检出触限次数最多的一组。再用另外五档阻尼下的 310 条轨迹检验，这五档不参与选型。','Set a false-alarm limit on 372 traces. Of the settings that meet it, choose the one that detects the most stops on time. Test that choice on 310 traces at five damping levels excluded from selection.'],
  designExport:['选型 CSV','Design CSV'],designFront:['前端','Front end'],designLead:['最短预警提前量','Minimum warning'],
  designCap:['选型误报上限','False-alarm cap'],designCode:['码阈值','Threshold'],
  designAuto:['回到自动选型','Use automatic choice'],
  designExample:['复现零误报反例','Replay zero-cap exception'],
  designBoundary:['横轴为 13 位 ADC 的码阈值，纵轴为连续越阈点数 N。选择色格或拖动滑块手动比较。报警早于触限但提前量不足记为迟报。每条轨迹贡献 32 个相关起点，比例仅适用于这些仿真输入。','The map uses 13-bit ADC threshold horizontally and persistence N vertically. Select a cell or move a slider. A trip before the stop with insufficient warning counts as late. Each trace contributes 32 correlated starting phases. Rates describe this simulation grid.']
})
let designState={...DEFAULT_DESIGN},designReady=false, designChosen
let designMotionKey,designMeasure
const designCells=[]
const designPct=(n,total)=>fmt(100*n/total,2)+'%'
const designLabel=(s,cohort)=>tr('阈值 ','Threshold ')+s.threshold+' · N '+s.n+' · '+
  tr('按时 ','On time ')+designPct(s.onTime,cohort.hits)+' · '+tr('误报 ','False ')+designPct(s.falseAlarms,cohort.clears)

function initDesign(){
  const map=el('designMap')
  for(let n=1;n<=16;n++){
    const line=document.createElement('div')
    line.setAttribute('role','row')
    const label=document.createElement('span')
    label.setAttribute('role','rowheader')
    label.textContent=n
    line.append(label)
    for(const threshold of THRESHOLDS){
      const cell=document.createElement('button')
      cell.setAttribute('role','gridcell')
      const index=designIndex(threshold,n)
      cell.onclick=()=>chooseCell(index)
      designCells.push(cell)
      line.append(cell)
    }
    map.append(line)
  }
  for(const t of THRESHOLDS.filter((_,i)=>i%8===0)){
    const tick=document.createElement('span')
    tick.textContent=t
    el('designAxis').append(tick)
  }
  for(const [i,value] of LEAD_US.entries())el('designLead').add(new Option(value+' µs',String(i)))
  for(let i=0;i<FRONTS.length;i++)el('designFront').add(new Option('',String(i)))
  designReady=true
}

function chooseCell(index){
  designState.index=index
  showDesignScore()
}
function renderDesign(){
  if(!designReady)initDesign()
  const {profile,leadUs,capPct}=designState
  const {tuning}=DESIGN_DATA
  const {selected,feasible}=selectDesign(tuning,profile,leadUs,capPct)
  designChosen=selected
  for(const [i,option] of Array.from(el('designFront').options).entries())option.textContent=pairName(i)
  el('designFront').value=profile
  el('designLead').value=LEAD_US.indexOf(leadUs)
  el('designCap').value=capPct
  text('capValue',capPct+'%')
  text('designRank',tr('选型组达标 '+feasible+' / 528',feasible+' / 528 within training cap')+
    (selected?' · '+tr('自动 ','Auto ')+selected.threshold+' / N '+selected.n:''))
  el('designMap').setAttribute('aria-label',tr('选型组按时检出率','On-time fraction on the tuning set'))
  el('designLegend').innerHTML='<span>'+tr('按时检出率','On time')+'</span><b>0%</b><i></i><b>100%</b><span class="over-key">'+tr('超过上限','Above cap')+'</span>'
  designCells.forEach((cell,index)=>{
    const s=designScore(tuning,profile,leadUs,index)
    const above=100*s.falseAlarms>tuning.clears*capPct
    cell.className=above?'over-cap':''
    cell.classList.toggle('automatic',index===selected?.index)
    const a=s.onTime/tuning.hits
    cell.style.backgroundColor='rgb('+[26+50*a,57+170*a,73+127*a].map(x=>Math.round(x)).join(',')+')'
    cell.title=designLabel(s,tuning)+(above?tr(' · 超过上限',' · Above cap'):'')
    cell.setAttribute('aria-label',cell.title)
  })
  showDesignScore()
}

function showDesignScore(){
  const {profile,leadUs,capPct,index}=designState
  const choice=index??designChosen?.index??designIndex(1536,4)
  const {tuning,holdout}=DESIGN_DATA
  const a=designScore(tuning,profile,leadUs,choice),b=designScore(holdout,profile,leadUs,choice)
  const auto=index===null && designChosen
  const met=(s,set)=>100*s.falseAlarms<=capPct*set.clears
  designCells.forEach((cell,i)=>{
    cell.tabIndex=i===choice?0:-1
    cell.setAttribute('aria-selected',String(i===choice))
  })
  el('designCode').value=a.threshold
  el('designHold').value=a.n
  text('designCodeValue',a.threshold)
  text('designHoldValue',a.n)
  text('designChoice',(auto?tr('自动选型','Automatic choice'):tr('手动对照','Manual comparison'))+
    ' · '+a.threshold+' / N '+a.n)
  el('designAuto').disabled=!!auto
  const row=(label,x,y)=>'<tr><th scope="row">'+label+'</th><td>'+x+'</td><td>'+y+'</td></tr>'
  const rate=(count,total)=>'<strong>'+designPct(count,total)+'</strong><small>'+count+' / '+total+'</small>'
  el('designTable').innerHTML='<table><thead><tr><th>'+tr('判定','Outcome')+'</th><th>'+tr('选型','Tuning')+
    '</th><th>'+tr('检验','Holdout')+'</th></tr></thead><tbody>'+
    row(tr('按时','On time'),rate(a.onTime,tuning.hits),rate(b.onTime,holdout.hits))+
    row(tr('迟报','Late'),a.late,b.late)+row(tr('漏报','Miss'),a.misses,b.misses)+
    row(tr('误报','False'),rate(a.falseAlarms,tuning.clears),rate(b.falseAlarms,holdout.clears))+'</tbody></table>'
  const note=tr('选型组','Tuning ')+(met(a,tuning)?tr('满足上限','within cap'):tr('超出上限','above cap'))+
    tr('，检验组',' · Holdout ')+(met(b,holdout)?tr('满足上限。','within cap.'):tr('超出上限。','above cap.'))
  text('designNote',note)
  el('designNote').classList.toggle('exceeded',!met(a,tuning)||!met(b,holdout))
  renderDesignProbe()
}

function prepareDesignInput(){
  const {config,drive:wave}=probeData()
  const key=JSON.stringify([config,wave])
  if(designMotionKey!==key){
    designMeasure=prepareReadout(config,wave,DESIGN_RESOLUTION)
    designMotionKey=key
  }
}
function renderDesignProbe(){
  const {config,phase,drive:wave}=probeData()
  const {profile,leadUs}=designState
  const n=+el('designHold').value,threshold=+el('designCode').value
  prepareDesignInput()
  const current=designMeasure(FRONTS[profile],n)
  const series=current.phases[phase].samples
  const {clock,alarmUs,warningUs,verdict}=designReplay(series,current.hitUs,threshold,n,leadUs)
  const label={quiet:['未报警','Quiet'],falseAlarm:['误报','False alarm'],miss:['漏报','Miss'],
    late:['迟报','Late'],onTime:['按时','On time']}
  const parts=[tr('04 区输入 + 本区设置','04 input + this rule'),pairName(profile),tr(...names[wave]),
    config.voltagePct+'% Vπ','ζ '+fmt(config.dampingMilli/1000,3),phase+'/32',tr(...label[verdict])]
  if(clock>=0)parts.push('#'+(clock+1)+' @ '+fmt(alarmUs,4)+' µs')
  if(warningUs!==null)parts.push(tr('提前 ','Lead ')+fmt(warningUs,4)+' µs')
  text('designProbe',parts.join(' · '))
  if(singleSection)return
  renderNoise()
  renderCutoff()
}

for(const id of ['designFront','designLead','designCap'])el(id).oninput=()=>{
  designState=designSettings({profile:+el('designFront').value,leadUs:LEAD_US[+el('designLead').value],
    capPct:+el('designCap').value,index:null})
  renderDesign()
}
for(const id of ['designCode','designHold'])el(id).oninput=()=>{
  chooseCell(designIndex(+el('designCode').value,+el('designHold').value))
}
el('designMap').onkeydown=e=>{
  const i=designCells.indexOf(e.target)
  if(i<0)return
  const width=THRESHOLDS.length
  const col=i%width
  const steps={ArrowLeft:col===0?0:-1,ArrowRight:col===width-1?0:1,
    ArrowUp:-width,ArrowDown:width,Home:-col,End:width-1-col}
  if(!Object.hasOwn(steps,e.key))return
  e.preventDefault()
  const index=i+steps[e.key]
  if(designCells[index]){chooseCell(index);designCells[index].focus()}
}
el('designAuto').onclick=()=>chooseCell(null)
el('designExport').onclick=()=>{
  const {profile,leadUs,capPct}=designState
  save('design.csv',designCsv(DESIGN_DATA,profile,leadUs,capPct),'text/csv')
}
el('designExample').onclick=()=>{
  designState={...DEFAULT_DESIGN,capPct:0}
  loadProbe({config:{...DEFAULTS,voltagePct:92,dampingMilli:5,holdSamples:1},drive:'step',
    front:FRONTS[3],phase:0})
  renderDesign()
}

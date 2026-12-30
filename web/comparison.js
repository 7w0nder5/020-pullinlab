Object.assign(strings,{
  cmpLabel:['11 / 编号复算','11 / Replay by ID'],
  cmpTitle:['两条规则的首报时刻与断电结果','First alarm and cutoff outcome for each policy'],
  cmpIntro:['将同一条持续驱动下的读出序列送给规则 A 和 B。输入 0 到 262143 的编号可在本机复算。切换两个示例，对照首报时刻和断电结果。','Both rules use the same readings under sustained drive. Enter an ID from 0 to 262143 to recompute the trace locally. Compare the first trip and switch-off times in the two examples to see why the outcome reverses.'],
  cmpId:['轨迹编号','Trajectory ID'],cmpLoad:['复算','Run'],cmpA:['规则 A','Rule A'],cmpB:['规则 B','Rule B'],
  cmpFast:['#9 · 阶跃','#9 · Step'],cmpSlow:['#23248 · 斜坡','#23248 · Ramp'],
  cmpExport:['双规则逐拍 CSV','Clock comparison CSV'],
  cmpLimits:['两条规则在各自首次报警后独立执行。图与 CSV 中的采样码始终取自持续驱动轨迹，便于对齐比较。固定 25% 读出寄生与 f₀ 低通，放电时驱动端另有 25% C₀ 并联电容。编号实验独立于第 01 区，点击回放才会更新主实验。','Each policy acts on its own first trip. The plot and CSV keep the sustained-drive codes for alignment, including after either switch. Readout uses 25% parasitics and a pole at f₀. Resistive discharge has a separate 25% C₀ shunt. Replay a side to apply its settings to the main lab.']
})
let cmpState={...DEFAULT_COMPARISON},cmpContext,cmpId,cmpResult,cmpFocus=true,cmpWindow
const cmpLabels={
  both:['两者触限','Both stop'],neither:['均未触限','Neither stops'],
  leftOnly:['仅 A 触限','Only A stops'],rightOnly:['仅 B 触限','Only B stops']
}
const cmpTime=us=>us===null?'—':fmt(us,4)
const cmpOptions=(id,values)=>values.forEach(v=>el(id).add(new Option('',String(v))))
cmpOptions('cmpLeft',NOISE_RULES.map((_,i)=>i))
cmpOptions('cmpRight',NOISE_RULES.map((_,i)=>i))
cmpOptions('cmpDelay',POP_DELAYS)
cmpOptions('cmpLoadTime',POP_LOADS)
const cmpControls={cmpLeft:'left',cmpRight:'right',cmpDelay:'delay',cmpLoadTime:'load'}
for(const [id,key] of Object.entries(cmpControls))el(id).oninput=()=>{
  const next={...cmpState,[key]:+el(id).value}
  if(next.left===next.right){
    next[key==='left'?'right':'left']=cmpState[key]
  }
  cmpState=comparisonSettings(next)
  renderComparison()
}
el('cmpForm').onsubmit=e=>{
  e.preventDefault()
  const raw=el('cmpId').value,id=Number(raw)
  if(!Number.isInteger(id)||id<0||id>=POPULATION_SIZE||String(id)!==raw){
    text('cmpStatus',tr('请输入 0 到 262143 的十进制整数，不加前导零。保留上次结果。','Use a decimal integer from 0 to 262143 without leading zeros. Previous result retained.'))
    el('cmpId').setAttribute('aria-invalid','true')
    return
  }
  cmpState.id=id
  renderComparison()
}
function openComparison(settings){
  cmpState=comparisonSettings(settings)
  cmpFocus=true
  renderComparison()
  jumpLab('comparison')
}
el('cmpFast').onclick=()=>openComparison(DEFAULT_COMPARISON)
el('cmpSlow').onclick=()=>openComparison({...DEFAULT_COMPARISON,id:23248,phase:14})
el('cmpExport').onclick=()=>save('comparison.csv',comparisonCsv(cmpResult),'text/csv')
el('cmpZoom').onclick=()=>{cmpFocus=!cmpFocus;drawComparison(+el('cmpCursor').value)}
el('cmpCursor').oninput=()=>readComparison(+el('cmpCursor').value)
el('cmpPlot').onclick=e=>{
  const {left,width}=el('cmpPlot').getBoundingClientRect()
  const f=Math.min(1,Math.max(0,(e.clientX-left-43)/(width-57)))
  readComparison(Math.round(cmpWindow.start+(cmpWindow.end-cmpWindow.start)*f))
}

function applyPolicy(side){
  const {settings,config,drive}=cmpResult,rule=settings[side]
  cutState={rule,delay:settings.delay}
  if(settings.load)rcState={rcTicks:settings.load,shuntPct:25}
  cutFocus=rcFocus=true
  loadProbe({config:{...config,holdSamples:NOISE_RULES[rule][1]},drive,phase:settings.phase,front:FRONTS[3]})
  jumpLab(settings.load?'discharge':'cutoff')
}

function renderComparison(){
  const {id,phase}=cmpState
  if(cmpId!==id){
    cmpContext=prepareComparison(id)
    cmpId=id
  }
  cmpResult=cmpContext.compare(cmpState)
  const {config,drive,paired,left,right,openHitUs}=cmpResult
  text('cmpStatus','')
  el('cmpId').removeAttribute('aria-invalid')
  el('cmpId').value=id
  text('cmpSetup',['#'+id,tr(...names[drive]),config.voltagePct+'% Vπ','ζ '+fmt(config.dampingMilli/1000,3),
    config.riseCycles+' T₀',tr('持续驱动触限 ','Stop under drive ')+(openHitUs===null?'—':cmpTime(openHitUs)+' µs')].join(' · '))
  for(const [control,key] of Object.entries(cmpControls)){
    el(control).value=cmpState[key]
    for(const opt of el(control).options){
      const n=+opt.value
      opt.textContent=key==='left'||key==='right'?NOISE_RULES[n].join(' / N '):
        key==='load'&&!n?tr('理想断电','Ideal cut'):n*10/CUT_RATE+' µs'
    }
  }
  const box=el('cmpPhases')
  box.setAttribute('aria-label',tr('各相位触限情况','Stop outcomes by phase'))
  if(!box.childElementCount)for(let i=0;i<PHASES;i++){
    const b=document.createElement('button')
    b.onclick=()=>{cmpState.phase=i;renderComparison()}
    box.append(b)
  }
  for(const [i,key] of paired.phases.entries()){
    const b=box.children[i],name=tr(...cmpLabels[key])
    b.textContent=i
    b.title=i+'/32 · '+name
    b.setAttribute('aria-label',b.title)
    b.setAttribute('aria-pressed',String(phase===i))
    b.className=key
  }
  el('cmpSummary').innerHTML=Object.entries(paired.counts).map(([key,count])=>
    '<span><i class="'+key+'"></i>'+tr(...cmpLabels[key])+' <b>'+count+'</b></span>').join('')
  const outcome=side=>side.outcome==='residualHit'?tr('放电中触限','Stop during discharge'):tr(...cutNames[side.outcome])
  const times=(zh,en,key)=>[tr(zh,en),cmpTime(left[key]),cmpTime(right[key])]
  text('cmpOutcome',tr('相位 ','Phase ')+phase+'/32 · '+tr(...cmpLabels[paired.phases[phase]]))
  const table=[
    [tr('时刻 / µs','Time / µs'),'A','B'],
    times('首次报警','First trip','alarmUs'),times('计划断电','Scheduled','commandUs'),
    times('实际断电','Applied','cutUs'),times('触限','Stop','hitUs'),
    [tr('断电后峰值','Peak after cut'),...[left,right].map(side=>side.peak===null?'—':fmt(100*side.peak,2)+'%')],
    [tr('判定','Outcome'),outcome(left),outcome(right)]
  ]
  el('cmpTable').innerHTML='<table>'+table.map(([label,a,b],i)=>'<tr><th scope="row">'+label+'</th>'+
    (i?'<td>'+a+'</td><td>'+b+'</td>':'<th scope="col">A</th><th scope="col">B</th>')+'</tr>').join('')+'</table>'
  const replay=el('cmpReplay')
  replay.replaceChildren()
  for(const side of ['left','right']){
    const b=document.createElement('button')
    b.textContent=tr('回放 ','Replay ')+(side==='left'?'A':'B')+' ↗'
    b.onclick=()=>applyPolicy(side)
    replay.append(b)
  }
  drawComparison()
  renderSensitivity()
}
el('cmpPhases').onkeydown=e=>{
  const buttons=el('cmpPhases').children,i=Array.from(buttons).indexOf(e.target)
  if(i<0)return
  const cols=getComputedStyle(el('cmpPhases')).gridTemplateColumns.split(' ').length
  const offset={Home:-i,End:buttons.length-1-i,ArrowLeft:-1,ArrowRight:1,ArrowDown:cols,ArrowUp:-cols}[e.key]
  if(offset===undefined)return
  e.preventDefault()
  const b=buttons[i+offset]
  if(b){b.click();b.focus()}
}

function drawComparison(clock){
  if(!cmpResult)return
  const {left,right,samples}=cmpResult
  const host=el('cmpPlot'),w=Math.max(200,host.clientWidth)
  const trips=[left,right].map(p=>p.streak.indexOf(p.n)).filter(i=>i!==-1)
  const center=trips.length?Math.min(...trips):samples.length-1
  const focus=cmpFocus&&trips.length
  const start=focus?Math.max(0,center-6):0
  const end=focus?Math.min(samples.length-1,Math.max(...trips)+3):samples.length-1
  const visible=samples.slice(start,end+1)
  const min=Math.min(left.threshold,right.threshold,...visible.map(s=>s.code))-40
  const max=Math.max(left.threshold,right.threshold,...visible.map(s=>s.code))+60
  const X=i=>43+(w-57)*(i-start)/(end-start||1)
  const Y=code=>20+140*(max-code)/(max-min)
  const parts=[]
  const label=(x,y,s,color='#c9dce2',anchor='start')=>parts.push('<text x="'+x+'" y="'+y+'" font-size="11" text-anchor="'+anchor+'" fill="'+color+'">'+s+'</text>')
  text('cmpTrace',tr('持续驱动下的读出码','Sustained-drive codes'))
  el('cmpZoom').hidden=!trips.length
  text('cmpZoom',cmpFocus?tr('看全程','Full trace'):tr('报警附近','Near trips'))
  label(43,11,tr('码值','Code'))
  label(w-12,11,tr('时间 / µs','Time / µs'),undefined,'end')
  let labelY=-Infinity
  for(const code of [...new Set([left.threshold,right.threshold])].sort((a,b)=>b-a)){
    const y=Y(code)
    labelY=Math.max(y,labelY+13)
    label(36,labelY+4,code,undefined,'end')
    parts.push('<path d="M43 '+y+'H'+(w-14)+'" stroke="#70919b" stroke-dasharray="4 4"/>')
  }
  const pts=visible.map((p,j)=>X(j+start)+','+Y(p.code)).join(' ')
  parts.push('<polyline points="'+pts+'" fill="none" stroke="#f3fbfa" stroke-width="1.8"/>')
  const width=Math.max(.7,Math.min(20,.76*(w-57)/(end-start||1)))
  const every=Math.max(1,Math.ceil((end-start)/Math.max(1,Math.floor((w-58)/68))))
  for(let i=start;i<=end;i++){
    const x=X(i)
    if((i-start)%every===0)label(x,235,Number(fmt(samples[i].us,2)),undefined,i===start?'start':i===end?'end':'middle')
    if(end-start<32)parts.push('<circle cx="'+x+'" cy="'+Y(samples[i].code)+'" r="2.5" fill="#fff"/>')
  }
  for(const [k,p] of [left,right].entries()){
    const y=180+22*k,color=k?'#ffb470':'#51e3cf',trip=p.streak.indexOf(p.n)
    label(30,y+4,k?'B':'A',color,'end')
    for(let i=start;i<=end;i++){
      const x=X(i)
      const high=p.streak[i]>0
      const alpha=high ? .25+.75*p.streak[i]/p.n : .14
      parts.push('<rect x="'+(x-width/2)+'" y="'+(y-7)+'" width="'+width+'" height="14" rx="2" fill="'+color+'" opacity="'+alpha+'"/>')
      if(i===trip){
        parts.push('<circle cx="'+x+'" cy="'+Y(samples[i].code)+'" r="'+(k?8:5)+'" stroke="'+color+'" stroke-width="2" fill="none"/>')
        label(x,y+4,'✓','#0f2937','middle')
      }
    }
  }
  parts.push('<path id="cmpMark" d="M0 17V211" stroke="#d4a7ff" stroke-width="1.8" stroke-dasharray="3 3"/>')
  host.innerHTML='<svg width="100%" height="245" viewBox="0 0 '+w+' 245" aria-hidden="true">'+parts.join('')+'</svg>'
  host.setAttribute('aria-label',el('cmpTable').innerText)
  cmpWindow={start,end,X}
  const range=el('cmpCursor')
  range.min=start
  range.max=end
  range.setAttribute('aria-label',tr('逐拍读出','Readout clock'))
  readComparison(Math.max(start,Math.min(clock??center,end)))
}
function readComparison(i){
  const {samples,left,right}=cmpResult
  const sample=samples[i]
  const explain=(tag,policy)=>{
    const first=policy.streak.indexOf(policy.n)
    const missing=policy.threshold-sample.code
    if(first>=0 && first<i)return tr(tag+' 在第 '+first+' 拍已报警',tag+' already tripped at #'+first)
    if(first===i)return tr(tag+' 在本拍首次报警',tag+' trips on this clock')
    if(missing>0)return tr(tag+' 距阈值还差 '+missing+' 码',tag+' is '+missing+' below threshold')
    const need=policy.n-policy.streak[i]
    return tr(tag+' 还需连续越阈 '+need+' 拍',tag+' needs '+need+' more qualifying '+(need===1?'sample':'samples'))
  }
  text('cmpReason','#'+i+' · '+tr('码值 ','Code ')+sample.code+' · '+explain('A',left)+' · '+explain('B',right))
  const values=['#'+i,fmt(sample.us,4)+' µs',tr('码值 ','Code ')+sample.code,
    'A '+left.streak[i]+'/'+left.n,'B '+right.streak[i]+'/'+right.n]
  el('cmpMark').setAttribute('transform','translate('+cmpWindow.X(i)+' 0)')
  el('cmpClock').innerHTML=values.map(s=>'<span>'+s+'</span>').join('')
  el('cmpCursor').value=i
  el('cmpCursor').setAttribute('aria-valuetext',values.join(' · '))
}
new ResizeObserver(()=>drawComparison(+el('cmpCursor').value)).observe(el('cmpPlot'))

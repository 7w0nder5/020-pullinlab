Object.assign(strings,{
  endurancePrevious:['上一处输出差异','Previous output change'],enduranceNext:['下一处输出差异','Next output change'],
  endurancePairHint:['当前拍按主组 / 对照组显示。橙色标出不同值。点某一项跳到它下一次不同的拍，末尾回到第一处。','Main / control at this tick. Orange marks unequal values. Choose a field to cycle through its differing ticks.'],
  enduranceCoverageTitle:['两组都完成的块中，多少有电路记录？','How many shared offsets have circuit traces?'],
  enduranceCoverageNote:['按块偏移求交集。六个主组线程分别与同奇偶性的对照线程配对。每个偏移对应两段不同的输入。抽样位置预先固定，不能据此估计现场故障率。',
    'Offsets are shared when both runs completed them. Each main thread pairs with the control worker of the same parity. Inputs differ across runs. Fixed sampling positions cannot establish a field failure rate.'],
  enduranceTag:['34 / 控制器 · 两组软件长测','34 / Controller · Two endurance runs'],
  enduranceTitle:['两组不同输入，哪一拍开始出现输出差异？','When do the two input streams produce different outputs?'],
  enduranceIntro:['每组都用两个独立软件模型逐拍比较六项输出。主组与对照组使用不同种子和计数区间。选择同一块偏移，可对照相同场景下的两组输入。','Within each run two independent software models compare six outputs on every clock. Different seeds and counter ranges let you compare the same scenario at the same block offset.'],
  enduranceMain:['九小时主组 · 6 线程','9 h main · 6 threads'],enduranceControl:['五小时对照 · 2 线程','5 h control · 2 threads'],
  endurancePairSave:['跨组 CSV','Pair CSV'],endurancePairLabel:['同一块偏移 · 跨组对照','Same offset · Across runs'],
  enduranceFirstInput:['首个输入差异','First input difference'],enduranceFirstOutput:['首个输出差异','First output difference'],
  enduranceTicks:['本块 CSV','Block CSV'],enduranceMinutes:['逐分钟 CSV','Minutes CSV'],
  enduranceOffset:['块偏移','Block offset'],enduranceApply:['复算','Replay'],enduranceTick:['块内拍号','Tick'],
  enduranceAfter:['时钟沿之后','After the edge'],enduranceField:['输出','Output'],enduranceSoftware:['重算','Replay'],
  enduranceLog:['各分钟处理速率 · 百万拍/秒','Rate per minute · Million ticks/s'],
  enduranceMinute:['累计分钟','Active minute'],enduranceThread:['线程','Thread'],
  enduranceScope:['两组在第 10 分钟后中断，从检查点恢复，约 361 秒空档单独记录。橙线标记恢复处。选择分钟、线程，载入该分钟该线程末块。开头 16 块和各分钟末块有 RTL 与通用网表仿真，其他块可用软件重建。','Both runs resumed after minute 10, excluding a gap of about 361 seconds. Orange marks the restart. Select the last completed block for a minute and thread. The first 16 blocks and all minute endpoints have RTL and generic netlist simulations. Other blocks can be regenerated in software.']
})
const enduranceNames={delay:['延迟 511 拍','Delay 511'],overflow:['首次溢出','First overflow'],index:['编号 255','Index 255'],
  sixteen:['连续 16 次','Hold 16'],rearm:['重新使能','Rearm'],newFrame:['零阈值','Zero threshold'],last:['线程 1 末块','Last on thread 1']}
const enduranceFields=[['连续长度','Run length'],['报警','Alarm'],['首次触发','First trip'],['首次编号','First index'],
  ['溢出','Overflow'],['断电','Cut']]
let enduranceState=enduranceSettings(ENDURANCE_DEFAULT),enduranceRun,enduranceView,enduranceFormState
const enduranceArchives=new Map()
let enduranceAcross=null,previousCoverageLanguage=null
let enduranceWindow=0,enduranceHistoryShown=false,enduranceScale
function setEndurance(s){
  enduranceState=enduranceSettings(s)
  renderEndurance()
}
for(const key of Object.keys(ENDURANCE_EXAMPLES)){
  const b=document.createElement('button')
  b.dataset.example=key
  b.onclick=()=>setEndurance(endurancePreset(enduranceState.profile,key))
  el('enduranceExamples').append(b)
}
function switchEndurance(profile){
  const current=enduranceState
  if(stressCommitted(ENDURANCE_RUNS[profile],current.offset))setEndurance({...current,profile})
  else{
    setEndurance(endurancePreset(profile,'delay'))
    notifyLab(tr('该组未完成此块，已打开延迟示例。','Block unavailable in this run. Opened the delay example.'))
  }
}
el('enduranceMain').onclick=()=>switchEndurance('main')
el('enduranceControl').onclick=()=>switchEndurance('control')
el('enduranceFirstInput').onclick=()=>setEndurance({...enduranceState,tick:enduranceAcross.samples[0]})
el('enduranceFirstOutput').onclick=()=>setEndurance({...enduranceState,tick:enduranceAcross.changed[0]})
el('endurancePairSave').onclick=()=>save('stress-pair.csv',endurancePairCsv(enduranceAcross),'text/csv')
el('enduranceTick').oninput=e=>setEndurance({...enduranceState,tick:e.target.valueAsNumber})
function chooseEnduranceMinute(){
  if(!enduranceRun)return
  const offset=enduranceOffset(enduranceRun,el('enduranceMinute').valueAsNumber,Number(el('enduranceThread').value))
  setEndurance({...enduranceState,offset})
}
el('enduranceThread').onchange=chooseEnduranceMinute
el('enduranceMinute').oninput=chooseEnduranceMinute
el('enduranceOffset').oninput=e=>e.target.setCustomValidity('')
el('enduranceForm').onsubmit=e=>{
  e.preventDefault()
  const input=el('enduranceOffset'),offset=input.valueAsNumber
  if(!stressCommitted(ENDURANCE_RUNS[enduranceState.profile],offset)){
    input.setCustomValidity(tr('这个线程未完成该块。','That worker did not complete this block.'))
    input.reportValidity()
    return
  }
  setEndurance({...enduranceState,offset})
}
el('enduranceTicks').onclick=()=>save('stress-block.csv',enduranceTicksCsv(enduranceView),'text/csv')
el('enduranceMinutes').onclick=()=>save('stress-minutes.csv',enduranceMinutesCsv(enduranceRun),'text/csv')
el('enduranceGraph').onclick=e=>{
  if(!enduranceView)return
  const r=e.currentTarget.firstElementChild.getBoundingClientRect()
  const {n,width,left}=enduranceScale
  const j=Math.min(n-1,Math.max(0,Math.floor(((e.clientX-r.left)*width/r.width-left)/17)))
  setEndurance({...enduranceState,tick:enduranceWindow+j})
}
el('enduranceHistory').onclick=e=>{
  if(!enduranceRun)return
  const r=e.currentTarget.firstElementChild.getBoundingClientRect()
  const x=((e.clientX-r.left)*1000/r.width-50)/930
  el('enduranceMinute').value=Math.max(1,Math.min(enduranceRun.minutes.length,Math.ceil(x*enduranceRun.minutes.length)))
  chooseEnduranceMinute()
}
function enduranceWave(block,tick){
  const narrow=el('enduranceGraph').clientWidth<420
  const n=narrow?17:33,left=narrow?78:100,width=left+17*n+22
  enduranceScale={n,left,width}
  const start=Math.max(0,Math.min(tick-(n>>1),2048-n))
  enduranceWindow=start
  const fields=['reset','arm','valid','alarm','first_trip','overflow','cut_active']
  const labels=['RST','ARM','VALID','ALARM','TRIP','OVF','CUT']
  const x=j=>left+j*17
  let svg='<svg viewBox="0 0 '+width+' 278">'
  for(let j=0;j<n;j+=8){
    const px=x(j)+8.5
    svg+='<path d="M'+px+' 7V239" stroke="#395665"/><text x="'+px+'" y="267" text-anchor="middle">'+(start+j)+'</text>'
  }
  svg+='<rect x="'+x(tick-start)+'" y="4" width="17" height="236" rx="3" fill="#ffe0a7" opacity=".24"/>'
  for(const [i,key] of fields.entries()){
    const y=i*33+32
    svg+='<text x="4" y="'+(y-3)+'">'+labels[i]+'</text>'
    let path=''
    for(let j=0;j<n;j++){
      const v=y-19*block.rows[start+j][key]
      path+=(j?'V'+v:'M'+left+' '+v)+'H'+x(j+1)
    }
    svg+='<path d="'+path+'" stroke="'+(i<3?'#a5c9ff':i===6?'#ffb264':'#56e3ca')+'" stroke-width="2.5" fill="none"/>'
  }
  el('enduranceGraph').innerHTML=svg+'</svg>'
}
new ResizeObserver(()=>{
  if(enduranceView)enduranceWave(enduranceView.block,enduranceState.tick)
}).observe(el('enduranceGraph'))
function enduranceHistory(minute){
  const {minutes}=enduranceRun
  if(!enduranceHistoryShown){
    const top=Math.ceil(Math.max(...minutes.map(r=>r.rate))/10)*10
    let chart='<svg viewBox="0 0 1000 108"><text x="0" y="19">'+top+'</text><text x="0" y="99">0</text>'
    for(const r of minutes){
      const h=r.rate/top*94,x=50+(r.minute-1)*930/minutes.length
      chart+='<rect x="'+x+'" y="'+(99-h)+'" width="'+(900/minutes.length)+'" height="'+h+'" fill="#19847d"/>'
      if(r.resumed)chart+='<path d="M'+x+' 2V104" stroke="#e57517" stroke-width="5"/>'
    }
    el('enduranceHistory').innerHTML=chart+'<path id="enduranceMark" d="M0 1V105" stroke="#09293b" stroke-width="5"/></svg>'
    enduranceHistoryShown=true
  }
  el('enduranceMark').setAttribute('transform','translate('+(50+(minute-.5)*930/minutes.length)+' 0)')
}
function renderEnduranceDelta(pair,tick,refresh){
  el('endurancePairBody').hidden=!pair
  if(!pair)return
  const {inputs,outputs,prev,next}=enduranceDelta(pair,tick)
  for(const [button,target] of [['endurancePrevious',prev],['enduranceNext',next]]){
    el(button).disabled=target===null
    el(button).onclick=target===null?null:()=>setEndurance({...enduranceState,tick:target})
  }
  const row=el('enduranceDifferences')
  if(refresh){
    row.replaceChildren()
    for(const field of WITNESS_OUTPUTS){
      const button=document.createElement('button')
      button.dataset.field=field
      const ticks=enduranceFieldDiff(pair,field)
      button.disabled=!ticks.length
      button.onclick=()=>setEndurance({...enduranceState,tick:ticks.find(t=>t>enduranceState.tick)??ticks[0]})
      row.append(button)
    }
  }
  for(const [i,key] of WITNESS_OUTPUTS.entries()){
    const b=row.children[i],a=pair.main.rows[tick][key],c=pair.control.rows[tick][key]
    b.dataset.different=String(a!==c)
    const count=pair.differences[key]
    b.innerHTML=tr(...enduranceFields[i])+'<b>'+a+' / '+c+'</b><span>'+count+tr(' 拍不同',' differing ticks')+'</span>'
  }
  text('endurancePinList',tr('第 ','Tick ')+tick+tr(' 拍 · 不同输入 ',' · Changed inputs ')+(inputs.join(', ')||'—')+
    tr(' · 不同输出 ',' · Changed outputs ')+(outputs.join(', ')||'—'))
}
function renderEnduranceCoverage(){
  const coverage=enduranceCoverage(enduranceArchives.get('main'),enduranceArchives.get('control'))
  text('enduranceShared',tr('共同完成的块偏移共 ','Shared offsets · ')+coverage.shared.toLocaleString('en-US'))
  const splits=[['both','两组有电路记录','Circuit traces in both'],['mainOnly','仅主组有电路记录','Main trace only'],
    ['controlOnly','仅对照组有电路记录','Control trace only'],['neither','两组均为软件重算','Software only for both']]
  el('enduranceSplit').innerHTML=splits.map(([k,zh,en])=>'<dt>'+tr(zh,en)+'</dt><dd>'+coverage[k].toLocaleString('en-US')+'</dd>').join('')
}
function renderEndurance(){
  const {profile,offset,tick}=enduranceState
  const active=enduranceArchives.get(profile)
  if(!active)return
  if(active!==enduranceRun){
    enduranceRun=active
    enduranceHistoryShown=false
    el('enduranceMinute').max=active.minutes.length
    el('enduranceThread').replaceChildren(...active.counts.map((_,i)=>new Option(String(i),String(i))))
  }
  if(previousCoverageLanguage!==english){renderEnduranceCoverage();renderPrefixPanel();previousCoverageLanguage=english}
  el('enduranceMain').setAttribute('aria-pressed',profile==='main')
  el('enduranceControl').setAttribute('aria-pressed',profile==='control')
  const previous=enduranceView?.block
  enduranceView=enduranceStudy(enduranceRun,enduranceState,previous)
  const {block,row:r,counter,minute:m,rtl}=enduranceView
  el('enduranceExamples').setAttribute('aria-label',tr('长测示例','Endurance examples'))
  for(const b of el('enduranceExamples').children){
    const s=endurancePreset(profile,b.dataset.example)
    b.textContent=tr(...enduranceNames[b.dataset.example])
    b.setAttribute('aria-pressed',String(s.offset===offset&&s.tick===tick))
  }
  if(enduranceFormState!==enduranceState){
    el('enduranceOffset').value=offset
    el('enduranceOffset').setCustomValidity('')
    enduranceFormState=enduranceState
  }
  el('enduranceMatch').dataset.sample=String(block.matched)
  text('enduranceMatch',block.matched?tr('本块 2048 拍与 RTL 一致','2048 ticks match RTL'):tr('软件重算 · 本块无电路采样','Software replay · No RTL sample for this block'))
  text('enduranceLocal',tr('块偏移 ','Block offset ')+offset)
  text('enduranceConfig','N '+r.activeN+' · T '+r.activeThreshold+' · D '+r.activeDelay)
  text('enduranceTickNo',tick+' / 2047')
  el('enduranceTick').value=tick
  enduranceWave(block,tick)
  const events=el('enduranceEvents')
  events.setAttribute('aria-label',tr('复位、重新使能或输出改变的时刻','Reset, arm, trip, overflow or cut events'))
  if(previous!==block){
    events.replaceChildren()
    for(const t of block.events){
      const b=document.createElement('button')
      b.onclick=()=>setEndurance({...enduranceState,tick:t})
      events.append(b)
    }
  }
  for(const [i,t] of block.events.entries()){
    const b=events.children[i],v=block.rows[t],labels=[]
    if(v.reset)labels.push('RST')
    else if(v.arm)labels.push('ARM')
    else{
      if(v.first_trip)labels.push('TRIP')
      if(v.overflow&&!block.rows[t-1].overflow)labels.push('OVF')
      if(v.cut_active&&!block.rows[t-1].cut_active)labels.push('CUT')
    }
    b.textContent=t+' '+labels.join('+')
    b.setAttribute('aria-pressed',String(t===tick))
  }
  text('enduranceCounter',tr('全局计数 ','Counter ')+counter)
  text('enduranceIds',tr('块号 ','Block ')+block.block+' · '+tr('线程 ','Thread ')+block.thread)
  text('enduranceInput',tr('样本码 ','Sample ')+r.sample+' · VALID '+r.valid+tr(' · 累计接收 ',' · Accepted ')+r.accepted)
  el('enduranceRows').innerHTML=WITNESS_OUTPUTS.map((k,i)=>'<tr><th scope="row">'+tr(...enduranceFields[i])+
    '</th><td>'+r[k]+'</td><td>'+(rtl?rtl[k]:'—')+'</td></tr>').join('')
  const msg=r.tripEdge===null?tr('本轮尚未触发。','No trip in this frame yet.'):
    tr('首次触发于第 ','First trip at tick ')+(r.tripEdge-1)+tr(' 拍，计划断电于第 ',' · Cut due at tick ')+(r.due-1)+tr(' 拍。','.')
  text('enduranceExplanation',msg+tr(' 暂停不改变断电期限，复位和重新使能会清除旧期限。',' Pauses preserve the deadline. Reset and arm clear it.'))
  if(previous!==block)enduranceAcross=endurancePair(block,enduranceArchives.get(profile==='main'?'control':'main'))
  const pair=enduranceAcross
  renderEnduranceDelta(pair,tick,previous!==block)
  el('enduranceFirstInput').disabled=!pair?.samples.length
  el('enduranceFirstOutput').disabled=!pair?.changed.length
  el('endurancePairSave').disabled=!pair
  text('endurancePairReport',pair?
    tr('输入不同 ','Inputs differ on ')+pair.samples.length+tr(' 拍 · 输出不同 ',' ticks · outputs on ')+pair.changed.length+
    tr(' 拍。种子不同，跨组差异并非组内模型出错。',' ticks. Different seeds can change outputs without a model mismatch.'):
    tr('另一组未完成该偏移，无跨组记录。','The other run did not complete this offset.'))
  text('endurancePairNow',pair?tr('主组 / 对照 · 样本 ','Main / control · sample ')+
    pair.main.rows[tick].sample+' / '+pair.control.rows[tick].sample+tr(' · 连续长度 ',' · run length ')+
    pair.main.rows[tick].run_length+' / '+pair.control.rows[tick].run_length+
    tr(' · 电路记录 ',' · Traces ')+[pair.main,pair.control].map(b=>b.matched?'RTL':tr('无','none')).join(' / '):'')
  const {minutes}=enduranceRun
  text('enduranceSamples',tr('组内仿真抽样 ','Circuit samples ')+enduranceRun.selections.length+
    tr(' 块 · ',' blocks · ')+(enduranceRun.selections.length*2048).toLocaleString('en-US')+tr(' 拍',' ticks'))
  text('enduranceTotals',minutes.at(-1).stats.cycles.toLocaleString('en-US')+tr(' 拍 · 2 个软件模型',' ticks · two software models'))
  enduranceHistory(m.minute)
  el('enduranceMinute').value=m.minute
  el('enduranceThread').value=block.thread
  text('enduranceMinuteNo',m.minute+' / '+minutes.length)
  text('enduranceMinuteDetail',m.utc+' · '+m.rate.toFixed(3)+tr(' 百万拍/秒 · 累计 ',' million ticks/s · ')+
    m.stats.blocks.toLocaleString('en-US')+tr(' 块',' blocks completed')+(m.resumed?tr(' · 检查点恢复',' · Resumed'):'' ))
}
async function loadEndurance(){
  try{
    const archives=await Promise.all(Object.keys(ENDURANCE_RUNS).map(async profile=>{
      const [archive,wire]=await Promise.all([unpackOffline(ENDURANCE_LOG[profile]),unpackOffline(ENDURANCE_RTL[profile])])
      const {raw}=JSON.parse(new TextDecoder().decode(archive))
      const log=raw.trimEnd().split(/\r?\n/).map(line=>JSON.parse(line))
      return prepareEndurance(profile,log,wire)
    }))
    for(const run of archives)enduranceArchives.set(run.profile,run)
    renderEndurance()
    el('enduranceTicks').disabled=false
    el('enduranceMinutes').disabled=false
  }catch(error){
    text('enduranceMatch',tr('长测证据读取失败','Endurance evidence unavailable'))
    console.error(error)
  }
}
loadEndurance()

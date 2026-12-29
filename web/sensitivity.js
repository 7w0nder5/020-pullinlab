Object.assign(strings,{
  cmpCheck:['只改一拍，检查触限是否改变 ↘','Change one sample and recheck the stop ↘'],
  senseTag:['12 / 单拍敏感度','12 / Single-sample sensitivity'],
  senseTitle:['只改一拍，最少相差几码会改变触限？','What is the smallest one-sample change that alters the stop?'],
  senseExport:['逐拍变动 CSV','Changes CSV'],
  senseIntro:['沿用第 11 区的轨迹和相位。每次只改一个读数，使它恰好翻到阈值另一侧。每格都从原始序列重新开始，改动不会累积。','Use the path and phase from 11. Move one reading just across the threshold. Each cell starts from the original sequence, so changes never accumulate.'],
  sensePolicy:['检查规则','Check policy'],senseRemove:['+1 码避免触限','+1 avoids a stop'],
  senseAdd:['−3 码导致触限','−3 causes a stop'],senseNeither:['改动无效案例','No reversal example'],
  senseBack:['返回规则对照 ↗','Edit policies in 11 ↗'],senseTrace:['选择要改动的采样拍','Select a clock to change'],
  senseAuto:['定位最小改动','Find minimum'],
  senseScope:['码值范围为 0 至 8191。比较器只读取是否达到阈值，因此越过阈值后再多改几码不会产生第三种结果。结论仅针对该次采样、当前控制规则和观察窗，不覆盖持续偏移或多个样本同时失真。','Codes range from 0 to 8191. The comparator only tests whether a sample reaches the threshold. Further changes on the same side produce the same result. This test covers one sample under the current rule and time window. Persistent offsets and simultaneous changes are outside its scope.']
})
const senseLabels={
  sameTrip:['首报不变','Same trip'],sameCut:['首报变，断电不变','New trip, same switch'],
  sameStopFlag:['断电变，触限判定不变','New switch, same stop verdict'],
  stopAdded:['新增触限','Stop added'],stopRemoved:['避免触限','Stop avoided']
}
let senseState={side:'right',clock:null},sensePrevious,senseContext,senseId,senseRun
const signedCode=n=>n>0?'+'+n:'−'+Math.abs(n)
function senseExample(id,phase,side){
  senseState={side,clock:null}
  cmpState={...DEFAULT_COMPARISON,id,phase}
  renderComparison()
  jumpLab('sensitivity')
}
el('cmpCheck').onclick=()=>jumpLab('sensitivity')
el('senseRemove').onclick=()=>senseExample(23248,14,'right')
el('senseAdd').onclick=()=>senseExample(23248,15,'right')
el('senseNeither').onclick=()=>senseExample(9,0,'left')
el('senseBack').onclick=()=>jumpLab('comparison')
el('senseSide').oninput=()=>{senseState={side:el('senseSide').value,clock:null};renderSensitivity()}
el('senseExport').onclick=()=>save('sensitivity.csv',sensitivityCsv(senseRun),'text/csv')
el('senseAuto').onclick=()=>{
  senseState.clock=null
  const row=senseRun.critical??senseRun.selected
  selectSensitivity(row)
  el('senseMap').children[row.clock].focus()
}
function selectSensitivity(row){
  const {original}=senseRun
  const {clock,code,replacement,delta,after,us,kind}=row
  for(const [i,b] of Array.from(el('senseMap').children).entries()){
    b.setAttribute('aria-pressed',String(i===clock))
    b.tabIndex=i===clock?0:-1
  }
  text('senseOutcome','#'+clock+' · '+tr(...senseLabels[kind]))
  text('senseDelta',fmt(us,4)+' µs · '+code+' → '+replacement+' ('+signedCode(delta)+')')
  const beforeAfter=[
    [tr('事件','Event'),tr('原始','Original'),tr('改动后','Changed')],
    [tr('首报拍','Trip clock'),...[original,after].map(o=>o.clock<0?'—':'#'+o.clock)],
    ...[['alarmUs','报警','Trip'],['cutUs','断电','Cut'],['hitUs','触限','Stop']].map(([k,zh,en])=>
      [tr(zh,en)+' (µs)',cmpTime(original[k]),cmpTime(after[k])])
  ]
  el('senseTable').innerHTML='<table>'+beforeAfter.map(([label,a,b],i)=>
    '<tr><th scope="row">'+label+'</th>'+(i?'<td>'+a+'</td><td>'+b+'</td>':
      '<th scope="col">'+a+'</th><th scope="col">'+b+'</th>')+'</tr>').join('')+'</table>'
  const descriptions={
    sameTrip:['首报拍相同，因此这次单拍改动不会改变控制动作。','The first trip is unchanged, so the controller takes the same action.'],
    sameCut:['报警记录发生变化，但两条指令均未在观察期内生效。','The trip record differs. Neither command takes effect during observation.'],
    sameStopFlag:['断电动作改变，但两条轨迹的触限判定相同。可比较表中的时刻。','The switch changes. Both paths retain the same stop verdict. Compare the event times above.'],
    stopAdded:['只有改码后的轨迹触限。','Only the changed path reaches the stop.'],
    stopRemoved:['只有原始轨迹触限。','Only the original path reaches the stop.']
  }
  text('senseVerdict',tr(...descriptions[kind]))
}

function renderSensitivity(){
  const {side}=senseState
  const {id,phase,delay,load}=cmpState
  const rule=cmpState[side]
  const key=[id,phase,delay,load,rule].join('/')
  if(sensePrevious&&key!==sensePrevious)senseState.clock=null
  sensePrevious=key
  if(senseId!==id){senseContext=prepareSensitivity(id);senseId=id}
  senseRun=senseContext.inspect({id,phase,rule,delay,load,clock:senseState.clock})
  const {rows,selected,critical,changedTrips,changedCuts,flips}=senseRun
  const select=el('senseSide')
  select.value=side
  for(const opt of select.options){
    opt.textContent=(opt.value==='left'?'A':'B')+' · '+NOISE_RULES[cmpState[opt.value]].join(' / N ')
  }
  text('senseSetup',['#'+id,tr('相位 ','Phase ')+phase+'/32',tr('延迟 ','Delay ')+delay*10/CUT_RATE+' µs',
    load?'R C₀ = '+load*10/CUT_RATE+' µs':tr('理想断电','Ideal cut')].join(' · '))
  const evidence=critical?
    tr('最小改动为第 '+critical.clock+' 拍 '+signedCode(critical.delta)+' 码。',
      'Smallest change at #'+critical.clock+' ('+signedCode(critical.delta)+').'):
    tr('任何单拍改动都无法改变触限判定。','No single reading can change the stop verdict.')
  text('senseSummary',tr('共 '+rows.length+' 拍，改变首报的有 '+changedTrips+' 拍，改变断电动作的有 '+changedCuts+' 拍，改变触限判定的有 '+flips+' 拍。',
    'Of '+rows.length+' clocks, '+changedTrips+' change the trip, '+changedCuts+' change switching and '+flips+' change the stop verdict. ')+evidence)
  const host=el('senseMap')
  host.setAttribute('aria-label',tr(...strings.senseTrace))
  host.replaceChildren()
  for(const row of rows){
    const b=document.createElement('button')
    b.className=row.kind
    b.textContent=row.clock
    b.title='#'+row.clock+' · '+row.code+' → '+row.replacement+' · '+tr(...senseLabels[row.kind])
    b.setAttribute('aria-label',b.title)
    b.onclick=()=>{senseState.clock=row.clock;selectSensitivity(row)}
    host.append(b)
  }
  el('senseAuto').disabled=!critical
  el('senseKey').innerHTML=Object.entries(senseLabels).map(([kind,labels])=>'<span><i class="'+kind+'"></i>'+tr(...labels)+'</span>').join('')
  selectSensitivity(selected)
}
el('senseMap').onkeydown=e=>{
  const host=el('senseMap')
  const i=Array.from(host.children).indexOf(e.target)
  if(i<0)return
  const cols=getComputedStyle(host).gridTemplateColumns.split(' ').length
  const offset={Home:-i,End:host.children.length-1-i,ArrowLeft:-1,ArrowRight:1,ArrowDown:cols,ArrowUp:-cols}[e.key]
  if(offset===undefined)return
  e.preventDefault()
  const b=host.children[i+offset]
  if(b){b.click();b.focus()}
}


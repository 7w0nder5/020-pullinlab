Object.assign(strings,{
  diagnosisTag:['33 / 故障定位 · 单次替换','33 / Fault localization · One substitution'],
  diagnosisTitle:['第一处冲突与可能的错码位置','First conflict and possible error locations'],
  diagnosisIntro:['把第 132 条读数从 985 改成 989，直到第 134 条才出现冲突。点一个方格翻转一位。分别假定只错一位或只错一个读数，比较有多少种改法能让整条轨迹符合约束。','Change reading 132 from 985 to 989. The first conflict appears two readings later, at 134. Select a cell to flip a bit. Compare how many corrections fit the whole trace if the error affects one bit or one reading.'],
  diagnosisObserver:['在 32 区回放 ↗','Replay in 32 ↗'],diagnosisSave:['修复 CSV','Repairs CSV'],diagnosisMap:['翻转图 CSV','Flips CSV'],
  diagnosisMatrix:['记录 ↓　翻转位 →','Reading ↓　Bit →'],diagnosisIndex:['读数编号','Index'],
  diagnosisCode:['替换码','New code'],diagnosisApply:['应用','Apply'],diagnosisReverse:['交换顺序','Swap order'],
  diagnosisRepairs:['可行的单比特修复','Compatible one-bit corrections'],
  diagnosisScope:['每种顺序各有 384 个读数，图例统计全程 4992 种单比特翻转。改动只用于模拟输入。诊断根据全部读数的前后约束求交，保留原采样时刻，每拍允许移动 500 ppm，另容许 ±1 码。结果仅说明与这些条件相容。第 32 区以全局编号回放，先长后短时编号加 384。','Each order has 384 readings. Legend counts include all 4992 single-bit flips in that order. The edit simulates an input. Diagnosis intersects past and future constraints at the original times, allowing 500 ppm per tick and ±1 code. The results establish compatibility only. Section 32 uses global indices, adding 384 for long-first replay.']
})
const diagnosisNames={
  late:['延后两条','Two readings late'],unique:['唯一修复','Unique fix'],located:['一处两解','One index, two values'],
  seven:['七种修复','Seven fixes'],silent:['未触发','No alarm'],range:['越界','Out of range'],clean:['原序列','Unchanged']
}
const diagnosisColors=['#a8baca','#ffb56a','#c8acff','#56dec6']
const diagnosisLabels=[['未触发','No alarm'],['多处可改','Several indices'],['只确定位置','Index only'],['唯一修复','Unique fix']]
let diagnosisData
function getDiagnosisData(){return diagnosisData??=prepareDiagnosis(TUBE_DATA)}
const diagnosisBytes=decodeOfflineBytes(DIAGNOSIS_MAP)
const diagnosisGrids={AB:diagnosisBytes.subarray(0,4992),BA:diagnosisBytes.subarray(4992)}
let diagnosisState=diagnosisSettings(DIAGNOSIS_DEFAULT),diagnosisView,diagnosisFormState
let diagnosisSelection=0,diagnosisTop=0
function setDiagnosis(s){
  diagnosisState=diagnosisSettings(s)
  renderDiagnosis()
}
function flipDiagnosis(order,id,bit){
  const code=diagnosisData[order][id].code^(1<<bit)
  setDiagnosis({order,id,code})
}
function currentDiagnosisBit(){
  const x=diagnosisView.changed
  return x&&(x&(x-1))===0?31-Math.clz32(x):-1
}
for(const key of Object.keys(DIAGNOSIS_EXAMPLES)){
  const b=document.createElement('button')
  b.dataset.example=key
  b.onclick=()=>setDiagnosis(DIAGNOSIS_EXAMPLES[key])
  el('diagnosisExamples').append(b)
}
for(let bit=12;bit>=0;bit--){
  const b=document.createElement('button')
  b.textContent=bit
  b.onclick=()=>flipDiagnosis(diagnosisState.order,diagnosisState.id,bit)
  el('diagnosisBits').append(b)
}
el('diagnosisIndex').oninput=e=>flipDiagnosis(diagnosisState.order,e.target.valueAsNumber,Math.max(0,currentDiagnosisBit()))
el('diagnosisReverse').onclick=()=>flipDiagnosis(diagnosisState.order==='AB'?'BA':'AB',diagnosisState.id,Math.max(0,currentDiagnosisBit()))
el('diagnosisForm').onsubmit=e=>{
  e.preventDefault()
  setDiagnosis({...diagnosisState,code:el('diagnosisCode').valueAsNumber})
}
el('diagnosisGraph').onclick=e=>{
  const bounds=e.currentTarget.firstElementChild.getBoundingClientRect()
  const col=Math.floor(((e.clientX-bounds.left)*586/bounds.width-62)/40)
  const row=Math.floor(((e.clientY-bounds.top)*296/bounds.height-32)/26)
  if(col>=0&&col<13&&row>=0&&row<10)flipDiagnosis(diagnosisState.order,diagnosisTop+row,12-col)
}
el('diagnosisObserver').onclick=()=>{
  const {order,id,code}=diagnosisState
  const base=order==='AB'?0:384
  setObserver({id:base+(diagnosisView.firstConflict??id),edit:base+id,code,reopen:false})
  jumpLab('observerLab')
}
el('diagnosisSave').onclick=()=>save('repairs.csv',diagnosisCsv(diagnosisView),'text/csv')
el('diagnosisMap').onclick=()=>{
  const {order}=diagnosisState
  save('flips.csv',diagnosisMapCsv(diagnosisData,order,diagnosisGrids[order]),'text/csv')
}
function drawDiagnosis(){
  const {order,id}=diagnosisState,grid=diagnosisGrids[order],bit=currentDiagnosisBit()
  diagnosisTop=Math.min(374,Math.max(0,id-4))
  const label=(x,y,value,fill='#e6f5f9')=>'<text x="'+x+'" y="'+y+'" fill="'+fill+'" text-anchor="middle">'+value+'</text>'
  let svg='<svg viewBox="0 0 586 296">'
  for(let j=0;j<13;j++)svg+=label(80+j*40,22,12-j)
  for(let k=0;k<10;k++){
    const index=diagnosisTop+k
    const y=32+k*26
    if(index===id)svg+='<rect x="1" y="'+y+'" width="55" height="24" rx="4" fill="#d9ffff"/>'
    svg+=label(28,y+19,index,index===id?'#102c3b':'#f5fafa')
    for(let j=0;j<13;j++){
      const x=62+j*40,kind=grid[index*13+12-j]
      svg+='<rect x="'+x+'" y="'+y+'" width="36" height="22" rx="3" fill="'+diagnosisColors[kind]+'"/>'
      if(index===id&&12-j===bit)svg+='<circle cx="'+(x+18)+'" cy="'+(y+11)+'" r="7" fill="#092536" stroke="white" stroke-width="2"/>'
    }
  }
  el('diagnosisGraph').innerHTML=svg+'</svg>'
  const totals=[0,0,0,0]
  for(const kind of grid)totals[kind]++
  el('diagnosisLegend').innerHTML=totals.map((v,j)=>'<span><i style="background:'+diagnosisColors[j]+'"></i>'+
    tr(...diagnosisLabels[j])+' '+v+'</span>').join('')
  el('diagnosisBits').setAttribute('aria-label',tr('选择翻转位','Select a bit to flip'))
  for(const [j,b] of Array.from(el('diagnosisBits').children).entries()){
    const kind=grid[id*13+12-j]
    b.setAttribute('aria-pressed',String(12-j===bit))
    b.title=tr('位 ','Bit ')+(12-j)+' · '+tr(...diagnosisLabels[kind])
    b.setAttribute('aria-label',b.title)
    b.style.borderBottomColor=diagnosisColors[kind]
  }
}
function showDiagnosisRepair(index){
  const {bitRepairs,repairs}=diagnosisView
  diagnosisSelection=index
  for(const [i,b] of Array.from(el('diagnosisOptions').children).entries())
    b.setAttribute('aria-pressed',String(i===index))
  const item=bitRepairs[index]
  const r=item?repairs.find(v=>v.id===item.id):repairs[0]
  text('diagnosisProof','')
  if(!r){text('diagnosisDetail','');return}
  if(item){
    const {differences}=diagnosisReplay(diagnosisData,diagnosisState,index)
    text('diagnosisProof',tr('384 条均相容 · ','384 readings pass · ')+(differences.length?
      tr('仍有差异的编号 ','Still different at ')+differences.map(v=>'#'+v).join(', '):
      tr('完全还原输入','Original restored')))
  }
  const show=a=>a.map(([x,y])=>'['+x+', '+y+']').join(' ∪ ')
  text('diagnosisDetail','#'+r.id+tr(' · 去掉本条约束后的位置 ',' · Position without this constraint ')+
    show(r.ranges)+' ppm · '+tr('相容码 ','Compatible codes ')+show(r.bands)+
    (item?tr(' · 翻转位 ',' · Flip bit ')+item.bit:''))
}
function renderDiagnosis(){
  const {id,order,code}=diagnosisState
  const changed=diagnosisFormState!==diagnosisState
  if(changed){
    diagnosisView=diagnosisStudy(getDiagnosisData(),diagnosisState)
    el('diagnosisCode').value=code
    diagnosisSelection=0
    diagnosisFormState=diagnosisState
  }
  const {firstConflict,original,width,tick,positions,repairs,bitRepairs,total,bitState}=diagnosisView
  el('diagnosisExamples').setAttribute('aria-label',tr('错码示例','Error examples'))
  for(const b of el('diagnosisExamples').children){
    const key=b.dataset.example
    b.textContent=tr(...diagnosisNames[key])
    b.setAttribute('aria-pressed',String(Object.keys(diagnosisState).every(k=>DIAGNOSIS_EXAMPLES[key][k]===diagnosisState[k])))
  }
  text('diagnosisOrder',burstOrderName(order))
  text('diagnosisNumber',id+' / 383')
  el('diagnosisIndex').value=id
  const bit=currentDiagnosisBit()
  text('diagnosisCurrent','#'+id+' · '+(width===1?'A':'B')+' · '+original+' → '+code+' · '+
    (bit>=0?tr('翻转位 ','Flip bit ')+bit:code===original?tr('原码','Original'):tr('多位变化','Multiple bits')))
  drawDiagnosis()
  el('diagnosisAlarm').dataset.verdict=bitState
  text('diagnosisAlarm',firstConflict===null?tr('全程没有冲突','No conflict'):tr('首次冲突 #','First conflict #')+firstConflict)
  text('diagnosisDelay',firstConflict===null?'':tr('延后 ','Delay ')+(diagnosisData[order][firstConflict].tick-tick)+tr(' 拍',' ticks'))
  const line=(a,b,c)=>'<div><strong>'+a+'</strong><span>'+b+'</span><span>'+c+'</span></div>'
  el('diagnosisAssumptions').innerHTML=line(tr('允许的错误','Error model'),tr('位置数','Indices'),tr('修复数','Fixes'))+
    line(tr('一条任意改','One word'),repairs.length,total)+line(tr('仅翻转一位','One bit'),positions,bitRepairs.length)
  const messages={
    clear:['这组读数没有冲突。表中统计了改动后仍能满足约束的方案数。','The readings are consistent. Counts show changes that preserve consistency if an error is assumed.'],
    impossible:['翻转一位无法消除冲突。把条件放宽到可替换一个完整读数，再检查结果。','No single bit flip removes the conflict. Check whether replacing one full reading restores consistency.'],
    multiple:['即使只错一位，也有多处可以修改。首次冲突不能单独确定错误位置。','Even one flipped bit allows multiple locations. The first conflict alone cannot identify the error.'],
    located:['只有一条记录需要改，但翻转不同的位都能消除冲突。','Only one reading can account for the conflict. More than one bit in that reading could be wrong.'],
    unique:['若确知只错一位，只有一种修复能通过整段检查。','Assuming one flipped bit, exactly one correction passes the full history check.']
  }
  text('diagnosisExplanation',tr(...messages[bitState]))
  const visible=bitRepairs.slice(0,8)
  text('diagnosisCount',visible.length+' / '+bitRepairs.length+tr(' · CSV 含全部修复',' · CSV includes all fixes'))
  const list=el('diagnosisOptions')
  list.setAttribute('aria-label',tr('复查修复','Inspect a correction'))
  if(changed){
    list.replaceChildren()
    for(const [i,r] of visible.entries()){
      const b=document.createElement('button')
      b.textContent='#'+r.id+' · '+r.observed+' → '+r.corrected
      b.onclick=()=>showDiagnosisRepair(i)
      list.append(b)
    }
  }
  showDiagnosisRepair(diagnosisSelection)
}

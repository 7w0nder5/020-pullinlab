Object.assign(strings,{
  observerTag:['32 / 数字电路 · 在线位置估计','32 / Digital logic · Online position estimation'],
  observerTitle:['双区间观测器保留的位置缺口','Gaps preserved by the two-interval observer'],
  observerIntro:['选「落在缺口」。处理完第 785 条读数后，极板的位置只可能落在两个分开的区间里。下一次读数对应的位置恰在两者之间。只保存最小值和最大值，电路就会误收这条读数。','Choose Inside the gap. After reading 785, the plate position must lie in one of two disjoint intervals. The next reading falls in the gap. A circuit that stores only the lowest and highest positions would accept it.'],
  observerOriginal:['撤销修改','Undo edit'],observerSave:['800 条 CSV','800 records CSV'],
  observerPrevious:['← 上一条','← Previous'],observerNext:['下一条 →','Next →'],observerCursor:['记录','Record'],
  observerScale:['位置 / ppm','Position / ppm'],observerInput:['本条读数','Code'],observerStart:['从本条重新开始','Restart here'],
  observerApply:['替换一次','Replace once'],
  observerScope:['记录 0–383 和 384–767 分别回放第 31 区先短、先长的读数，768–799 用于检查边界。每拍最多移动 500 ppm，短窗前后两次采样相隔 2 拍，长窗为 30 拍，每个位置单位为初始间隙的 100 ppm。原始串口来自数字电路仿真。手动修改由软件重算，每次只替换一个读数。','Records 0–383 and 384–767 replay the two pulse orders from section 31, short first and long first. Records 768–799 test boundary cases. Travel is limited to 500 ppm per tick. Short and long readings follow the last sample by 2 and 30 ticks respectively. The position unit is 100 ppm of the initial gap. The original serial data comes from digital simulation. Software replays one edit at a time.']
})
const observerNames={
  hole:['落在缺口','Inside the gap'],split:['分成两段','Split'],tail:['保留右段','Right branch'],
  blocked:['冲突之后','After conflict'],restart:['重新开始','Restart'],reverse:['先长后短','Long first'],
  ramp:['斜坡驱动','Ramp'],corrupt:['改坏一个码','Bad code']
}
const observerStatuses=[
  ['可行','Feasible'],['越界','Out of range'],['冲突','Conflict'],['先前已拒绝','Blocked']
]
let observerData
function getObserverData(){return observerData??=prepareObserver(decodeOfflineBytes(OBSERVER_DATA))}
let observerState=observerSettings(OBSERVER_DEFAULT),observerView,observerFormState
function setObserver(s){
  observerState=observerSettings(s)
  renderObserver()
}
for(const key of Object.keys(OBSERVER_EXAMPLES)){
  const button=document.createElement('button')
  button.dataset.example=key
  button.onclick=()=>setObserver(OBSERVER_EXAMPLES[key])
  el('observerExamples').append(button)
}
el('observerCursor').oninput=e=>setObserver({...observerState,id:e.target.valueAsNumber})
el('observerPrevious').onclick=()=>setObserver({...observerState,id:observerState.id-1})
el('observerNext').onclick=()=>setObserver({...observerState,id:observerState.id+1})
el('observerOriginal').onclick=()=>setObserver({...OBSERVER_DEFAULT,id:observerState.id})
el('observerSave').onclick=()=>save('observer.csv',observerCsv(observerView),'text/csv')
function observerEdit(code,reopen){
  const {id}=observerState
  setObserver({id,edit:id,code,reopen})
}
el('observerForm').onsubmit=e=>{
  e.preventDefault()
  observerEdit(el('observerInput').valueAsNumber,el('observerStart').checked)
}
function drawObserver(row,hole){
  const items=[
    [tr('移动后','Reach'),row.before,'#50ddcf'],
    [tr('本次读数','Reading'),row.mask,'#adcafc'],
    [tr('实际交集','Result'),row.ranges,'#a6edb2'],
    [tr('填平后求交','Hull test'),hole.filled,'#ffb16c']
  ]
  const bounds=items.flatMap(r=>r[1].flat())
  const min=bounds.length?Math.min(...bounds):0,max=bounds.length?Math.max(...bounds):800000
  const pad=Math.max(300,Math.round(.04*(max-min)/100)*100)
  const start=Math.max(0,min-pad),end=Math.min(800000,max+pad)
  const x=v=>12+576*(v-start)/(end-start)
  const label=r=>r.length?r.map(([a,b])=>'['+a+', '+b+']').join(' ∪ '):'∅'
  let html=''
  for(const [name,ranges,color] of items){
    let svg='<svg viewBox="0 0 600 27"><path d="M12 13.5 H588" stroke="#527081" stroke-width="3"/>'
    for(const [a,b] of ranges){
      svg+='<rect x="'+x(a)+'" y="7" width="'+Math.max(1,x(b)-x(a))+'" height="13" fill="'+color+'"/>'
      for(const y of [a,b])svg+='<path d="M'+x(y)+' 3v21" stroke="'+color+'" stroke-width="3"/>'
    }
    html+='<div style="color:'+color+'"><strong>'+name+'</strong><span>'+label(ranges)+'</span></div>'+svg+'</svg>'
  }
  el('observerGraph').innerHTML=html+'<div><span>'+start+'</span><span>'+end+'</span></div>'
  text('observerValues',items.map(([name,ranges])=>name+' '+label(ranges)).join(' · '))
}
function renderObserver(){
  const {id,edit,code,reopen}=observerState
  observerView=observerStudy(getObserverData(),observerState)
  const {selected:r,hole,changes,wire,computed}=observerView
  el('observerExamples').setAttribute('aria-label',tr('观测器示例','Observer examples'))
  for(const b of el('observerExamples').children){
    const key=b.dataset.example
    b.textContent=tr(...observerNames[key])
    b.setAttribute('aria-pressed',String(Object.keys(observerState).every(k=>OBSERVER_EXAMPLES[key][k]===observerState[k])))
  }
  el('observerPrevious').disabled=id===0
  el('observerNext').disabled=id===799
  el('observerCursor').value=id
  text('observerPosition',id+' / 799')
  el('observerOriginal').disabled=edit===null
  if(observerFormState!==observerState){
    el('observerInput').value=r.code
    el('observerStart').checked=r.start
    el('observerStart').disabled=observerData.rows[id].start
    observerFormState=observerState
  }
  text('observerItem',(r.long?'B':'A')+' · '+r.code+' · '+(r.start?tr('起始','Start'):'±'+r.travel+' ppm'))
  text('observerVerdict',r.status+' · '+tr(...observerStatuses[r.status]))
  el('observerVerdict').dataset.status=String(r.status)
  text('observerWidth',tr('总宽 ','Width ')+r.width+' ppm')
  drawObserver(r,hole)
  const messages=[
    [tr('保留相交的闭区间。单个端点也算可行。','Keep the closed intersections. A single point also counts.')],
    [tr('这个码超出当前脉宽的可用范围。','This code is outside the range for this pulse.')],
    [tr('读数本身有效，但无法从上次的位置及时移到这里。','The code is valid, but the previous position cannot reach this band in time.')],
    [tr('此前的读数已经矛盾。要重新估计，请勾选从本条重新开始。','The history is empty. Select Restart here to start a new estimate.')]
  ]
  text('observerMeaning',messages[r.status][0])
  const codes=hole.falseCodes
  const buttons=el('observerCodes')
  buttons.setAttribute('aria-label',tr('试用误收的短码','Try a falsely accepted short code'))
  text('observerMissing',codes.length?
    tr('填平缺口会误收 ','Filling the gap admits ')+codes.length+tr(' 个短码。点选试验。',' extra short codes. Try one.') :
    r.ranges.length===2?tr('本条保留了两段。点下一条检查合并的后果。','Two intervals survive. Go to the next record to test a merge.') :
    tr('本步填平缺口不会增加可接受的码。','No extra codes pass the hull test at this step.'))
  if(buttons.dataset.codes!==codes.join(',')){
    buttons.dataset.codes=codes.join(',')
    buttons.replaceChildren()
    for(const value of codes){
      const b=document.createElement('button')
      b.textContent=value
      b.onclick=()=>observerEdit(value,false)
      buttons.append(b)
    }
  }
  for(const b of buttons.children)b.setAttribute('aria-pressed',String(r.code===Number(b.textContent)))
  text('observerChanges',edit===null?tr('原始回放 · 未修改','Original replay · No edit'):
    '#'+edit+' → '+code+(reopen?tr(' · 重启',' · Restart'):'')+tr(' · 改变 ',' · Changed ')+changes.length+tr(' 条',' records'))
  const hex=v=>v.toString(16).toUpperCase().padStart(4,'0')
  const fields=tr('编号 读数 标志 左端1 右端1 左端2 右端2 总宽','ID Code Flags Low₁ High₁ Low₂ High₂ Width').split(' ')
  el('observerBytes').innerHTML=[[tr('串口原文','Serial'),wire],[tr('软件重算','Replay'),computed]].map(([name,words])=>
    '<div><strong>'+name+'</strong>'+words.map((v,i)=>'<code'+(v!==wire[i]?' class="changed"':'')+'><span>'+fields[i]+'</span>'+hex(v)+'</code>').join('')+'</div>').join('')
}

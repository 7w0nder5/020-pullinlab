Object.assign(strings,{
  lessonCheck:['核对','Check'],lessonReturn:['回到题目','Go to lab'],lessonReset:['重置本题','Reset exercise'],
  lessonAdvance:['下一题','Next'],lessonUndo:['还原原项目','Restore project'],lessonExit:['结束练习','Finish']
})
let lessonId=null,lessonOrigin=null,browsingLessons=false
const lessonData={study:STUDY,phases:PHASE_DATA,paired:PAIR_DATA,design:DESIGN_DATA,
  get atlas(){return atlasArchive},get uart(){return uartCapture},
  get beam(){return getBeamResults()},basis:repeatBasis,flex:FLEX_DATA,refit:REFIT_DATA,
  barrier:BARRIER_DATA,robust:ROBUST_DATA,pulse:PULSE_DATA,packed:PACKED_DATA,proof:WITNESS_DATA,
  get tube(){return getTubeData()},get observer(){return getObserverData()},
  get diagnosis(){return getDiagnosisData()}}
function setDirectoryView(useLessons){
  browsingLessons=useLessons
  text('sectionList',tr('实验区','Sections')+' · '+SECTIONS.length)
  text('lessonList',tr('练习','Exercises')+' · '+LESSONS.length)
  el('sectionList').setAttribute('aria-pressed',String(!useLessons))
  el('lessonList').setAttribute('aria-pressed',String(useLessons))
  el('sectionList').parentElement.setAttribute('aria-label',tr('目录内容','Directory view'))
  filterLabs()
}
el('sectionList').onclick=()=>setDirectoryView(false)
el('lessonList').onclick=()=>setDirectoryView(true)
function filterLessons(container,query){
  for(const item of LESSONS){
    if(topicFilter!=='all'&&!LAB_TOPICS[topicFilter].includes(item.section))continue
    const [zh,en,key,tags]=labSections[SECTIONS.indexOf(item.section)]
    const words=[item.id,zh,en,...strings[key],tags,...item.question].join(' ').toLowerCase()
    if(!query.split(/\s+/).every(s=>words.includes(s)))continue
    const button=document.createElement('button')
    const tag=document.createElement('b'),title=document.createElement('span')
    tag.textContent=item.id+' · '+tr(zh,en)
    title.textContent=tr(...item.question)
    button.append(tag,title)
    if(item.id===lessonId)button.setAttribute('aria-current','location')
    button.onclick=()=>{el('directory').close();startLesson(item.id)}
    container.append(button)
  }
  const count=container.childElementCount
  text('labMatches',tr('找到 '+count+' 题 · 选择后在单区打开，可还原原项目。',count+' exercises · Opens in Focus. Restore project to undo.'))
  if(!count)container.textContent=tr('此主题下没有匹配的练习。','No matching exercises in this topic.')
}
function startLesson(id){
  pause()
  const previous=snapshotProject()
  const next=lessonProject(previous,id,PAIR_DATA)
  restoreProject(next,lessonOrigin??(previous.lesson===null?previous:null))
}
function renderLesson(){
  const box=el('lessonBox')
  box.hidden=lessonId===null
  text('lessonAnswer','')
  el('lessonGuess').value=''
  if(!lessonId)return
  const item=lessonById(lessonId),i=LESSONS.indexOf(item)
  const [zh,en]=labSections[SECTIONS.indexOf(item.section)]
  text('lessonTag',item.id+' · '+tr(zh,en)+'　'+(i+1)+' / '+LESSONS.length)
  text('lessonQuestion',tr(...item.question))
  const away=singleSection&&currentSection!==item.section
  for(const id of ['lessonLabel','lessonGuess','lessonUnit','lessonCheck'])el(id).hidden=away
  el('lessonReturn').hidden=!away
  el('lessonUndo').hidden=!lessonOrigin
  el('lessonAdvance').hidden=i+1===LESSONS.length
  text('lessonUnit',item.unit)
  text('lessonLabel',tr('预估','Estimate'))
  const digits=item.places?tr(item.places+' 位小数',item.places+' decimals'):tr('整数','Integer')
  el('lessonGuess').placeholder=digits
  el('lessonGuess').setAttribute('aria-label',tr('预估值，可留空','Estimate, optional')+' · '+digits+' '+item.unit)
  el('lessonUndo').title=tr('还原开始练习前的全部项目设置和留样','Restore all settings and pins from before the exercises')
  el('lessonExit').title=tr('保留当前参数和留样','Keep the current settings and pins')
}
function checkLesson(){
  const item=lessonById(lessonId),answer=el('lessonAnswer'),guess=el('lessonGuess')
  if(!guess.reportValidity())return
  if((item.section==='atlas'&&!atlasArchive)||(['uart','linkLab','faultLab'].includes(item.section)&&!uartCapture)){
    text('lessonAnswer',tr('当前数据尚未就绪。请查看下方解压状态。','Data unavailable. Check the unpacking status below.'))
    return
  }
  const project=snapshotProject()
  const reading=lessonValue(item.id,project,lessonData)
  rememberReading(project,guess.value===''?null:guess.valueAsNumber,reading)
  const show=v=>v===null?tr('无此事件','No such event'):v.toFixed(item.places)+' '+item.unit
  const score=document.createElement('b'),note=document.createElement('span')
  score.textContent=tr('本次核对 ','Checked ')+show(reading)+tr('　原题 ','　Original ')+show(item.expected)
  if(guess.value!==''&&reading!==null){
    const matches=bookMatch(item.id,guess.valueAsNumber,reading)==='matched'
    note.classList.toggle('matched',matches)
    note.textContent=matches?
      tr('预估与当前读数一致。','Your estimate matches the current reading.'):
      tr('预估和当前读数不同。检查单位与参数。','Estimate differs from the current reading. Check units and settings.')
  }
  const tip=tr('原题提示 · ','Original setup · ')+tr(...item.tip)
  answer.replaceChildren(score,note,document.createTextNode(tip))
}
el('lessonCheck').onclick=checkLesson
el('lessonGuess').onkeydown=e=>{
  if(e.key==='Enter'&&!e.isComposing){e.preventDefault();checkLesson()}
}
el('lessonGuess').oninput=()=>text('lessonAnswer','')
// A checked value is a snapshot. Keep it visible, but explicitly mark it
// when the user interacts with a lab after checking.
function markLessonReading(event){
  if(!lessonId||event.target.closest('#lessonBox'))return
  const answer=el('lessonAnswer')
  if(!answer.querySelector('b'))return
  const label=answer.querySelector('span')
  label.classList.remove('matched')
  label.textContent=tr('上次核对的结果。调整参数后请重新核对。','Last check shown. Check again after changing settings.')
}
for(const action of ['input','change','click'])el('experiment').addEventListener(action,markLessonReading,true)
el('lessonReset').onclick=()=>startLesson(lessonId)
el('lessonReturn').onclick=()=>jumpLab(lessonById(lessonId).section)
el('lessonAdvance').onclick=()=>startLesson(LESSONS[LESSONS.indexOf(lessonById(lessonId))+1].id)
el('lessonUndo').onclick=()=>restoreProject(lessonOrigin)
el('lessonExit').onclick=()=>{
  lessonId=null
  lessonOrigin=null
  jumpLab(currentSection)
}

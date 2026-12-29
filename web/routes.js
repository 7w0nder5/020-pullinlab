Object.assign(strings,{
  guideTitle:['实验指南','Lab guide'],
  guideModel:['模型说明','Model'],
  guideRoutes:['学习路线','Study routes'],
  routeChoice:['选择一个问题','Choose a question'],
  routeInstructions:['点击区名保留参数并前往该区。题号会载入练习参数。进度按实验本中核对过的题目计，包括未预估和无读数的记录。',
    'Choose a section to keep your settings or an exercise to load its setup. Progress counts checked entries in the notebook, including missing readings and blank estimates.']
})
function routeExercise(id){
  el('guide').close()
  startLesson(id)
}
function renderStudyRoute(){
  const route=STUDY_ROUTES[el('routeChoice').selectedIndex]
  const {items,total,checked,next}=routeProgress(route,bookRows)
  text('routeTask',tr(...route.task))
  text('routeCount',tr('已核对 ','Checked ')+checked+' / '+total)
  const meter=el('routeProgress')
  meter.max=total
  meter.value=checked
  const resume=el('routeResume')
  resume.disabled=next===null
  resume.textContent=next?tr('下一题 ','Continue with ')+next:tr('全部核对过','All checked')
  resume.onclick=next?()=>routeExercise(next):null
  const list=el('routeItems')
  list.replaceChildren()
  for(const item of items){
    const li=document.createElement('li')
    const index=SECTIONS.indexOf(item.section)
    const [zh,en,key]=labSections[index]
    const jump=document.createElement('button')
    jump.dataset.section=item.section
    const number=String(index+1).padStart(2,'0')
    jump.textContent=number+' · '+tr(zh,en)
    jump.title=tr(...strings[key])
    jump.setAttribute('aria-label',jump.textContent+' · '+jump.title)
    if(currentSection===item.section)jump.setAttribute('aria-current','location')
    jump.onclick=()=>{el('guide').close();jumpLab(item.section)}
    const status=document.createElement('span')
    status.textContent=item.checked+' / '+item.total
    status.className='route-count'
    li.append(jump,status)
    if(item.next){
      const button=document.createElement('button')
      button.textContent=item.next
      button.dataset.exercise=item.next
      button.title=tr(...lessonById(item.next).question)
      button.setAttribute('aria-label',item.next+' · '+button.title)
      button.onclick=()=>routeExercise(item.next)
      li.append(button)
    }else{
      const done=document.createElement('span')
      done.textContent=tr('已核对','Checked')
      li.append(done)
    }
    list.append(li)
  }
}
function setGuideView(routes){
  el('copy').hidden=routes
  el('routeMap').hidden=!routes
  el('guideModel').setAttribute('aria-pressed',String(!routes))
  el('guideRoutes').setAttribute('aria-pressed',String(routes))
  if(routes)renderStudyRoute()
  el('guide').scrollTop=0
}
function openStudyGuide(){
  const select=el('routeChoice')
  select.replaceChildren(...STUDY_ROUTES.map((r,i)=>new Option((i+1)+' · '+tr(...r.title),String(i))))
  select.selectedIndex=STUDY_ROUTES.findIndex(r=>r.sections.includes(currentSection))
  setGuideView(false)
}
el('routeChoice').onchange=renderStudyRoute
el('guideModel').onclick=()=>setGuideView(false)
el('guideRoutes').onclick=()=>setGuideView(true)

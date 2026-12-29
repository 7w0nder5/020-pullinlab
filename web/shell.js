// The navigation rail follows instrument numbers. Study routes retain their own order.
Object.assign(strings,{
  shellSearch:['查找实验','Find a lab'],shellAdjust:['调参','Tune'],
  shellCompare:['保存对照','Set baseline'],shellRestore:['恢复对照','Restore'],
  shellDrop:['清除','Clear'],shellExpand:['放大图表','Expand plot']
})
const firstGroupTitles=[
  ['静电拉入','Pull-in'],['电压扫描','Bias sweep'],['报警判定','Trip rules'],['采样时钟','Sampling clock'],
  ['判定翻转','Verdict flips'],['读出前端','Front end'],['阈值选型','Thresholds'],['读出噪声','Noise']
]
const railGroups=[
  [1,'器件与读出','Device & readout','M2 12h5l3-8 4 16 3-8h5'],
  [9,'断电与控制','Cutoff & control','M13 2 4 14h7l-1 8 10-13h-8Z'],
  [15,'梁与实测','Beam measurements','M3 4v16m18-16v16M3 9q9 12 18 0M3 7h18'],
  [20,'硬件与通信','Logic & link','M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3'],
  [25,'位置与解码','Position sensing','M12 2v5m0 10v5M2 12h5m10 0h5M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M11 12h2'],
  [29,'运动与观测','Motion tracking','M3 18h18M4 14l4-5 4 4 7-9m-4 0h4v4'],
  [35,'瞬态与边界','Dynamics & limits','M3 19V5m0 14h18M4 12q3-15 6 0t6 0 5 0'],
  [39,'容错与门控','Faults & timing','M12 2 3 6v6q1 6 9 10 8-4 9-10V6zM8 12l3 3 5-6']
]
const shellIcons={
  directoryButton:'M3 6h18M3 12h18M3 18h18',
  measurementOpen:'M2 12h5l3-8 4 16 3-8h5',
  reportOpen:'M5 2h10l4 4v16H5zM14 2v6h5M9 12h6m-6 4h6',
  projectButton:'M3 5h7l2 3h9v12H3z',
  export:'M4 15v5h16v-5M12 3v12m-5-5 5 5 5-5',
  studyRail:'M3 4q6-1 9 2 3-3 9-2v15q-6-1-9 2-3-3-9-2V4zm9 2v15',
  quickSettings:'M3 7h4m4 0h10M3 17h10m4 0h4M7 5h4v4H7zm6 10h4v4h-4z',
  searchRail:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0m-2 5 6 6',
  expandScope:'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6'
}
function shellIcon(d){
  return '<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="'+d+'"/></svg>'
}
let railLanguage=null,railActive=null
function syncRail(){
  const nav=el('groups')
  document.querySelector('.bar').dataset.mode=tr('静电驱动实验台','Electrostatic actuation')
  if(railLanguage!==english){
    railLanguage=english
    railActive=null
    nav.replaceChildren()
    nav.setAttribute('aria-label',tr('实验分组','Lab groups'))
    railGroups.forEach(([start,zh,en,path],g)=>{
      const item=document.createElement('details')
      const end=(railGroups[g+1]?.[0]??SECTIONS.length+1)-1
      item.name='instruments'
      item.innerHTML='<summary>'+shellIcon(path)+tr(zh,en)+'</summary>'
      for(let i=start-1;i<end;i++){
        const [cn,label,key]=labSections[i]
        const link=document.createElement('a')
        link.href='#'+SECTIONS[i]
        link.innerHTML='<small>'+String(i+1).padStart(2,'0')+'</small>'+(firstGroupTitles[i]?tr(...firstGroupTitles[i]):tr(cn,label))
        link.title=tr(...strings[key])
        link.onclick=e=>{
          if(e.ctrlKey||e.shiftKey||e.metaKey||e.altKey)return
          e.preventDefault()
          jumpLab(SECTIONS[i])
        }
        item.append(link)
      }
      nav.append(item)
    })
  }
  if(railActive!==currentSection){
    railActive=currentSection
    nav.querySelector('[aria-current]')?.removeAttribute('aria-current')
    const target=nav.querySelector('a[href="#'+currentSection+'"]')
    target.setAttribute('aria-current','page')
    target.parentElement.open=true
    if(nav.offsetWidth){
      const box=target.getBoundingClientRect(),area=nav.getBoundingClientRect()
      if(box.top<area.top||box.bottom>area.bottom)nav.scrollTop+=box.top-area.top-area.height/2
    }
  }
  for(const [id,path] of Object.entries(shellIcons)){
    const btn=el(id)
    if(!btn.querySelector('svg'))btn.insertAdjacentHTML('afterbegin',shellIcon(path))
    if(btn.textContent.trim())btn.title=btn.textContent.trim()
  }
  el('directoryButton').setAttribute('aria-label',tr(...strings.directory))
  text('singleToggle',singleSection?tr('整页','Show all'):tr('单区','Focus'))
  el('quickSettings').hidden=singleSection&&currentSection!=='experiment'
  el('expandScope').setAttribute('aria-label',tr(...strings.shellExpand))
  el('expandScope').title=tr(...strings.shellExpand)
  document.title=tr(...strings[labSections[SECTIONS.indexOf(currentSection)][2]])+' · PullInLab'
  updateBaseline()
}
el('studyRail').onclick=()=>{el('help').click();setGuideView(true)}
el('searchRail').onclick=()=>el('directoryButton').click()

// Keep one set of form controls and their listeners across desktop and small screens.
const settingsSheet=el('settingsSheet'),settingsPanel=document.querySelector('.layout > aside')
function showSheetValues(){
  if(settingsSheet.open)text('sheetValues',Array.from(el('metrics').children,m=>m.innerText.replaceAll('\n',' ')).slice(0,2).join('   ·   '))
}
el('quickSettings').onclick=()=>{
  pause()
  settingsSheet.append(settingsPanel)
  settingsSheet.showModal()
  settingsSheet.scrollTop=0
  showSheetValues()
}
function dockSettings(){
  if(settingsPanel.parentElement===settingsSheet)document.querySelector('.layout').append(settingsPanel)
  if(settingsSheet.open)settingsSheet.close()
}
settingsSheet.onclose=dockSettings
el('closeSheet').onclick=dockSettings
settingsSheet.onclick=e=>{if(e.target===settingsSheet&&e.clientY<settingsSheet.getBoundingClientRect().top)dockSettings()}
matchMedia('(min-width:991px)').addEventListener('change',dockSettings)

let labBaseline=null
function updateBaseline(){
  el('baselineRow').hidden=!labBaseline
  if(!labBaseline)return
  const delta=(n,unit)=> (n>0?'+':'')+n.toFixed(2)+unit
  const items=['step','ramp'].map((drive,i)=>{
    const a=labBaseline.result[drive],b=result[drive]
    const value=a.hitUs===null||b.hitUs===null?
      [a,b].map(run=>run.hitUs===null?tr('无触限','No stop'):fmt(run.hitUs)+' µs').join(' → '):
      delta(b.hitUs-a.hitUs,' µs')
    return (i?tr('斜坡','Ramp'):tr('阶跃','Step'))+'  '+value
  })
  text('baselineStats',tr('触限时间对照','Stop vs baseline')+' · '+fmt(labBaseline.result.device.voltage,3)+' V  |  '+items.join('   /   '))
}
el('compareDevice').onclick=()=>{
  labBaseline={params:{...params},result}
  updateBaseline()
}
el('restoreDevice').onclick=()=>update({...labBaseline.params})
el('dropDevice').onclick=()=>{labBaseline=null;updateBaseline()}
new MutationObserver(()=>{showSheetValues();if(labBaseline)updateBaseline()}).observe(el('metrics'),{childList:true})
const expandedChart=el('plotDialog'),scopeCard=document.querySelector('.workspace > article')
el('expandScope').onclick=()=>{
  if(expandedChart.open){expandedChart.close();return}
  expandedChart.append(scopeCard)
  expandedChart.showModal()
  el('expandScope').title=tr('退出放大','Exit expanded plot')
  el('expandScope').setAttribute('aria-label',el('expandScope').title)
  el('expandScope').focus()
}
expandedChart.onclose=()=>{
  el('metrics').after(scopeCard)
  el('expandScope').title=tr(...strings.shellExpand)
  el('expandScope').setAttribute('aria-label',el('expandScope').title)
  if(!document.querySelector('dialog[open]')&&scopeCard.getClientRects().length)
    el('expandScope').focus({preventScroll:true})
}

Object.assign(strings,{
  bookTitle:['实验记录本','Lab notebook'],
  bookOpen:['记录本','Notebook'],
  bookIntro:['每次核对会记下本题最新的预估、读数和项目设置。点击一条记录回放当时的参数。','Each check keeps the latest estimate, reading and project settings for that exercise. Select an entry to replay it.'],
  bookPrivacy:['记录只在本页内存中保留。关闭或刷新前请下载 JSON，文件包含每题核对时的项目设置和留样。载入时逐题复算，全部通过后合并，同题保留载入值。','Entries stay in memory. Download JSON before closing or refreshing. It contains the project settings and pins at each check. Imports are recomputed in full before merging. Imported entries replace earlier checks of the same exercise.'],
  bookSave:['保存 JSON','Save JSON'],bookExport:['读数 CSV','Readings CSV'],bookLoad:['载入并复算','Load and verify'],
  bookUndo:['撤销合并','Undo merge']
})
const bookLabels={
  all:['全部','All'],matched:['预估相符','Matched'],different:['预估有差异','Different'],
  blank:['未填预估','No estimate'],missing:['无此事件','No event']
}
let bookRows=[],bookFilter='all',bookUndoRows=null,bookTask=0,bookBusy=false
function bookShowCount(){
  const label=tr(...strings.bookOpen)+' · '+bookRows.length
  text('bookInProject',label)
  text('bookInLesson',label)
}
function rememberReading(project,guess,reading){
  bookRows=bookRecord(bookRows,bookEntry(project,guess,reading))
  bookUndoRows=null
  bookShowCount()
}
function bookClose(){
  el('notebook').close()
}
function replayEntry(r){
  const before=snapshotProject()
  const item=lessonById(r.id)
  const p=projectSetup({...structuredClone(r.project),section:item.section,single:true,
    language:english?'en':'zh-CN'},PAIR_DATA)
  bookClose()
  restoreProject(p,lessonOrigin??(before.lesson===null?before:null))
  el('lessonGuess').value=r.guess??''
  el('lessonGuess').focus({preventScroll:true})
}
function bookRender(){
  bookShowCount()
  const {total,count,next}=bookStats(bookRows)
  text('bookCount',tr('已核对 ','Checked ')+count.all+' / '+total)
  el('bookProgress').max=total
  el('bookProgress').value=count.all
  const resume=el('bookResume')
  resume.disabled=!next||bookBusy
  resume.textContent=next?tr('下一道未做题 ','Next unchecked ')+next:tr('已全部核对','All checked')
  resume.onclick=()=>{if(next){bookClose();startLesson(next)}}
  el('bookFilters').setAttribute('aria-label',tr('筛选核对结果','Filter readings'))
  for(const b of el('bookFilters').children){
    const k=b.dataset.result
    b.textContent=tr(...bookLabels[k])+' · '+count[k]
    b.setAttribute('aria-pressed',k===bookFilter)
    b.disabled=bookBusy
  }
  const list=el('bookList')
  list.replaceChildren()
  for(const r of bookRows){
    if(bookFilter!=='all'&&r.outcome!==bookFilter)continue
    const item=lessonById(r.id)
    const b=document.createElement('button')
    b.dataset.lesson=r.id
    b.dataset.result=r.outcome
    b.disabled=bookBusy
    const id=document.createElement('b'),q=document.createElement('span')
    const read=document.createElement('span'),kind=document.createElement('em')
    id.textContent=r.id
    q.textContent=tr(...item.question)
    read.className='book-value'
    const value=r.reading===null?tr('无此事件','No event'):r.reading.toFixed(item.places)+' '+item.unit
    read.textContent=(r.guess??'—')+' → '+value
    kind.textContent=tr(...bookLabels[r.outcome])
    b.append(id,q,read,kind)
    b.onclick=()=>replayEntry(r)
    list.append(b)
  }
  if(!list.childElementCount){
    list.textContent=bookRows.length?tr('本组没有记录。','No entries in this filter.'):
      tr('从第一题开始，或载入已保存的记录。','Start an exercise or load a saved notebook.')
  }
  list.scrollTop=0
  el('bookSave').disabled=el('bookExport').disabled=bookBusy||!bookRows.length
  el('bookLoad').disabled=bookBusy
  el('bookUndo').hidden=!bookUndoRows
  el('bookUndo').disabled=bookBusy
}
function openBook(){
  pause()
  if(el('project').open)el('project').close()
  bookFilter='all'
  text('bookStatus','')
  bookRender()
  el('notebook').showModal()
}
for(const k of BOOK_FILTERS){
  const b=document.createElement('button')
  b.dataset.result=k
  b.onclick=()=>{bookFilter=k;bookRender()}
  el('bookFilters').append(b)
}
el('bookInLesson').onclick=openBook
el('bookInProject').onclick=openBook
el('bookSave').onclick=()=>save('PullInLab-notebook.json',bookJson(bookRows),'application/json')
el('bookExport').onclick=()=>save('PullInLab-readings.csv',bookCsv(bookRows),'text/csv')
el('bookUndo').onclick=()=>{
  bookRows=bookUndoRows
  bookUndoRows=null
  bookFilter='all'
  text('bookStatus',tr('已还原合并前的记录。','Restored the previous notebook.'))
  bookRender()
}
el('notebook').addEventListener('close',()=>{
  bookTask++
  bookBusy=false
})
el('bookLoad').onclick=()=>el('bookFile').click()
el('bookFile').onchange=async e=>{
  const file=e.target.files[0]
  e.target.value=''
  if(!file||bookBusy)return
  const token=++bookTask
  bookBusy=true
  bookRender()
  try{
    if(file.size>BOOK_BYTES)throw Error('Notebook size limit')
    const parsed=bookParse(await file.text())
    const batch=[]
    for(const r of parsed){
      if(token!==bookTask||!el('notebook').open)return
      const {section}=lessonById(r.id)
      if((section==='atlas'&&!atlasArchive)||(['uart','linkLab','faultLab'].includes(section)&&!uartCapture))
        throw Error('Data unavailable')
      batch.push(bookVerify(r,lessonData))
      if(batch.length%6===0){
        text('bookStatus',tr('正在复算 ','Verifying ')+batch.length+' / '+parsed.length)
        await new Promise(resolve=>setTimeout(resolve,0))
      }
    }
    if(token!==bookTask||!el('notebook').open)return
    const ids=new Set(batch.map(r=>r.id))
    const merged=[...batch,...bookRows.filter(r=>!ids.has(r.id))]
    bookJson(merged)
    if(batch.length){
      bookUndoRows=bookRows
      bookRows=merged
    }
    bookFilter='all'
    text('bookStatus',tr('逐题复算通过，载入 '+batch.length+' 条。','Verified and loaded '+batch.length+' entries.'))
  }catch(err){
    if(token===bookTask)text('bookStatus',err.message==='Data unavailable'?
      tr('实验数据未就绪，请稍后重试。','Lab data is still loading. Try again shortly.'):
      tr('载入失败。请检查记录格式、版本、8 MiB 上限与读数。原记录已保留。','Load failed. Check the format, version, 8 MiB limit and readings. Existing entries were kept.'))
  }finally{
    if(token===bookTask){bookBusy=false;bookRender()}
  }
}

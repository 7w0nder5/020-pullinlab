Object.assign(strings,{
  atlasTag:['13 / 全网格对照','13 / Full grid'],
  atlasTitle:['从 A 换到 B 后新增和避免的触限','Stops added and prevented by switching to B'],
  atlasIntro:['每格固定断电延迟和放电时间常数。对同一条轨迹、同一个采样相位，分别用规则 A 和 B 控制断电。选一格对比新增和避免的触限次数，可按编号回放首例。','Each cell fixes the switch delay and discharge time constant. Both rules use the same trajectory and sampling phase. Select a cell to count stops that B adds or prevents, then replay the lowest matching ID.'],
  atlasExport:['导出分组 CSV','Grouped CSV'],atlasPhase:['采样相位','Phase'],
  atlasFast:['仅阶跃','Step only'],atlasSlow:['上升 ≥ 3.25 T₀','Rise ≥ 3.25 T₀'],atlasReset:['恢复全网格','Reset grid'],
  atlasRise:['上升时间 / T₀','Rise time / T₀'],atlasVoltage:['电压 / % Vπ','Voltage / % Vπ'],atlasDamping:['阻尼比 ζ','Damping ratio ζ'],
  atlasNet:['触限次数变化 · B − A','Change in stops · B − A'],
  atlasAxes:['横轴为断电延迟，纵轴为 R C₀，单位均为 T₀/512。第 0 行表示理想断电。','Columns give delay, rows give R C₀, both in T₀/512. Row 0 uses ideal switch-off.'],
  atlasBy:['按条件分组','Group by'],
  atlasPrevious:['← 上一组','← Previous'],atlasNext:['下一组 →','Next →'],
  atlasScope:['每个相位等权计数。同一轨迹上的 32 个相位共享运动过程，不能当作 32 个独立器件。这里统计指定网格的结果，不能推断生产失效率。','Each phase has equal weight. All 32 phases on a path share the same initial motion. These counts describe this grid and cannot estimate production failure rates.']
})
let atlasState={...DEFAULT_ATLAS},atlasArchive,atlasRun,atlasPending=false,atlasBinIndex=null
const atlasNumber=n=>n.toLocaleString('en-US')
const atlasSign=n=>(n>0?'+':n<0?'−':'')+atlasNumber(Math.abs(n))
const atlasRanges=[
  ['rise','atlasRise',0,31,v=>String(v/4)],
  ['voltage','atlasVoltage',85,116,v=>String(v)],
  ['damping','atlasDamping',0,255,v=>fmt(v/1000,3)]
]
function atlasChoices(select,lo,hi,format){
  select.replaceChildren()
  for(let i=lo;i<=hi;i++)select.add(new Option(format(i),String(i)))
}
function atlasSet(change,focus=false){
  atlasState=atlasSettings({...atlasState,...change})
  atlasBinIndex=null
  renderAtlas()
  if(focus)el('atlasCells').querySelector('[aria-pressed=true]').focus({preventScroll:true})
}
for(const [id,key,other] of [['atlasA','left','right'],['atlasB','right','left']]){
  atlasChoices(el(id),0,NOISE_RULES.length-1,i=>NOISE_RULES[i].join(' / N '))
  el(id).onchange=()=>{
    const v=+el(id).value
    atlasSet(v===atlasState[other]?{[key]:v,[other]:atlasState[key]}:{[key]:v})
  }
}
el('atlasPhase').onchange=()=>atlasSet({phase:+el('atlasPhase').value})
el('atlasReset').onclick=()=>{el('atlasAxis').value='rise';atlasSet(DEFAULT_ATLAS)}
el('atlasFast').onclick=()=>atlasSet({riseMin:0,riseMax:0})
el('atlasSlow').onclick=()=>atlasSet({riseMin:13,riseMax:31})
el('atlasExport').onclick=()=>save('atlas.csv',atlasCsv(atlasRun),'text/csv')
el('atlasAxis').onchange=()=>{atlasBinIndex=null;drawAtlasChart()}
function atlasControls(){
  const s=atlasState
  el('atlasA').value=s.left
  el('atlasB').value=s.right
  atlasChoices(el('atlasPhase'),-1,31,i=>i<0?tr('全部 32 个','All 32'):String(i))
  el('atlasPhase').value=s.phase
  const bounds=[]
  const ranges=el('atlasRanges')
  for(const [key,label,lo,hi,format] of atlasRanges){
    const min=key+'Min',max=key+'Max'
    const desc=tr(...strings[label])
    bounds.push(desc+' '+format(s[min])+'–'+format(s[max]))
    for(const k of [min,max]){
      const name='atlas-'+k
      if(!el(name)){
        const item=document.createElement('label'),select=document.createElement('select')
        select.id=name
        atlasChoices(select,lo,hi,format)
        select.onchange=()=>{
          const v=+select.value
          const change={[k]:v}
          if(k===min&&v>atlasState[max])change[max]=v
          if(k===max&&v<atlasState[min])change[min]=v
          atlasSet(change)
        }
        item.append(document.createElement('span'),select)
        ranges.append(item)
      }
      el(name).previousElementSibling.textContent=desc+(k===min?tr(' 下限',' min'):tr(' 上限',' max'))
      el(name).value=s[k]
    }
  }
  text('atlasBounds',tr('筛选','Filters')+'　'+bounds.join(' · '))
}

function decodeOfflineBytes(encoded){
  if(typeof Uint8Array.fromBase64==='function')return Uint8Array.fromBase64(encoded)
  const binary=atob(encoded),bytes=new Uint8Array(binary.length)
  for(let i=0;i<bytes.length;i++)bytes[i]=binary.charCodeAt(i)
  return bytes
}
async function unpackOffline(encoded){
  const bytes=decodeOfflineBytes(encoded)
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}
async function inflateAtlas(){
  atlasPending=true
  try{
    atlasArchive=readAtlas(await unpackOffline(ATLAS_DATA))
    if(!singleSection||currentSection==='atlas')renderAtlas()
  }catch(error){
    text('atlasStatus',tr('网格数据解压失败，请用新版 Microsoft Edge 打开完整离线包。','Grid decompression failed. Open the complete package in an up-to-date Microsoft Edge.'))
    console.error(error)
  }finally{atlasPending=false}
}
function atlasArrow(host,fixedColumns){
  host.onkeydown=e=>{
    const buttons=Array.from(host.querySelectorAll('button'))
    const i=buttons.indexOf(e.target)
    if(i<0)return
    const cols=fixedColumns??getComputedStyle(host).gridTemplateColumns.split(' ').length
    const step={ArrowLeft:-1,ArrowRight:1,ArrowUp:-cols,ArrowDown:cols,Home:-i,End:buttons.length-1-i}[e.key]
    if(step===undefined)return
    e.preventDefault()
    buttons[i+step]?.click()
  }
}
function atlasMatrix(){
  const host=el('atlasCells')
  host.setAttribute('aria-label',tr(...strings.atlasNet))
  const label=value=>{
    const span=document.createElement('span')
    span.textContent=value
    host.append(span)
  }
  host.replaceChildren()
  label('RC ↓')
  POP_DELAYS.forEach(label)
  for(const cell of atlasRun.cells){
    const {delay,load,leftOnly,rightOnly}=cell
    if(delay===POP_DELAYS[0])label(load)
    const n=rightOnly-leftOnly
    const b=document.createElement('button')
    const active=cell===atlasRun.selected
    b.setAttribute('aria-pressed',String(active))
    b.tabIndex=active?0:-1
    const compact=Math.abs(n)>=100000?(n<0?'−':'+')+(Math.abs(n)/1000000).toFixed(2)+'M':atlasSign(n)
    b.innerHTML='<span>'+atlasSign(n)+'</span><span>'+compact+'</span>'
    b.className=n<0?'avoided':n>0?'added':'equal'
    b.title=tr('延迟 ','Delay ')+delay+' · RC '+load+' · '+tr('避免 ','Avoided ')+atlasNumber(leftOnly)+' · '+tr('新增 ','Added ')+atlasNumber(rightOnly)
    b.setAttribute('aria-label',b.title+' · '+atlasSign(n))
    b.onclick=()=>atlasSet({delay,load},true)
    host.append(b)
  }
  atlasArrow(host,4)
}
function atlasWitness(host,bin){
  const {left,right,delay,load}=atlasState
  host.replaceChildren()
  for(const [w,zh,en] of [[bin.firstLeft,'避免','Avoided'],[bin.firstRight,'新增','Added']]){
    if(!w)continue
    const button=document.createElement('button')
    button.textContent=tr(zh,en)+' #'+w.id+' · '+tr('相位 ','Phase ')+w.phase+' ↗'
    button.onclick=()=>openComparison({...w,left,right,delay,load})
    host.append(button)
  }
}
function atlasDetails(){
  const {leftOnly,rightOnly,both,neither,leftPaths,rightPaths,mixedPaths,delay,load}=atlasRun.selected
  text('atlasCondition',tr('延迟 ','Delay ')+delay*10/CUT_RATE+' µs · '+
    (load?'R C₀ '+load*10/CUT_RATE+' µs':tr('理想断电','Ideal switch')))
  const rows=[[tr('避免 · 仅 A 触限','Avoided · only A'),leftOnly,'avoided'],[tr('新增 · 仅 B 触限','Added · only B'),rightOnly,'added'],
    [tr('均触限','Both stop'),both,''],[tr('均未触限','Neither stops'),neither,'']]
  el('atlasCounts').innerHTML=rows.map(([label,n,css])=>'<div class="'+css+'"><span>'+label+'</span><b>'+atlasNumber(n)+'</b></div>').join('')
  atlasWitness(el('atlasReplay'),atlasRun.selected)
  const paths=atlasNumber(leftPaths+rightPaths-mixedPaths)
  text('atlasExplain','Δ '+atlasSign(rightOnly-leftOnly)+' · '+tr('有 '+paths+' 条轨迹出现分歧。',paths+' paths differ at one or more phases.')+
    (mixedPaths?tr('其中 '+atlasNumber(mixedPaths)+' 条在不同相位出现两种方向的变化。',' '+atlasNumber(mixedPaths)+' show changes in both directions.'):''))
}
function drawAtlasChart(){
  const axis=el('atlasAxis').value
  const [key,title,,,format]=atlasRanges.find(([k])=>k===axis)
  const min=atlasState[key+'Min'],max=atlasState[key+'Max']
  const host=el('atlasChart')
  host.replaceChildren()
  host.setAttribute('aria-label',tr(...strings[title]))
  const bins=atlasRun[axis]
  const present=bins.map((bin,i)=>({bin,i})).filter(({bin})=>bin.paths)
  const peak=Math.max(1,...present.flatMap(({bin})=>[bin.leftOnly,bin.rightOnly]))
  if(!bins[atlasBinIndex]?.paths){
    const crossing=present.find(({bin,i})=>bins[i-1]?.paths&&
      (bin.rightOnly-bin.leftOnly)*(bins[i-1].rightOnly-bins[i-1].leftOnly)<0)
    atlasBinIndex=(crossing??present[0]).i
  }
  const stride=Math.max(1,Math.ceil(present.length/6))
  text('atlasLegend',tr('↑ 避免　↓ 新增　每侧满刻度 ','↑ Avoided　↓ Added　Scale per side ')+atlasNumber(peak))
  for(const [j,{bin,i}] of present.entries()){
    const low=axis==='damping'?Math.max(i*8,min):axis==='voltage'?i+85:i
    const high=axis==='damping'?Math.min(i*8+7,max):low
    const label=format(low)+(low===high?'':'–'+format(high))
    const b=document.createElement('button')
    b.innerHTML='<i style="height:'+49*bin.leftOnly/peak+'%"></i><i style="height:'+49*bin.rightOnly/peak+'%"></i><span></span>'
    if(j%stride===0&&(j===0||j<present.length-3))b.lastElementChild.textContent=format(low)
    b.title=tr(...strings[title])+' '+label+' · '+tr('避免 ','Avoided ')+atlasNumber(bin.leftOnly)+' · '+tr('新增 ','Added ')+atlasNumber(bin.rightOnly)+' · Δ '+atlasSign(bin.rightOnly-bin.leftOnly)
    b.setAttribute('aria-label',b.title)
    function choose(){
      atlasBinIndex=i
      el('atlasPrevious').disabled=j===0
      el('atlasNext').disabled=j===present.length-1
      for(const [name,step] of [['atlasPrevious',-1],['atlasNext',1]]){
        el(name).onclick=()=>{
          host.children[j+step]?.click()
          const target=el(name).disabled?el(step<0?'atlasNext':'atlasPrevious'):el(name)
          target.focus({preventScroll:true})
        }
      }
      for(const child of host.children){
        child.tabIndex=child===b?0:-1
        child.setAttribute('aria-pressed',String(child===b))
      }
      const detail=el('atlasBin')
      const line=document.createElement('strong'),actions=document.createElement('div')
      line.textContent=b.title+' · '+tr('总数 ','Total ')+atlasNumber(bin.total)
      atlasWitness(actions,bin)
      detail.replaceChildren(line,actions)
    }
    b.onclick=()=>{choose();b.focus({preventScroll:true})}
    host.append(b)
    b.tabIndex=-1
    b.setAttribute('aria-pressed','false')
    if(i===atlasBinIndex)choose()
  }
  atlasArrow(host,1)
}

function renderAtlas(){
  atlasControls()
  if(!atlasArchive){
    text('atlasStatus',tr('正在解压本页内置的网格数据…','Unpacking the grid embedded in this page…'))
    if(!atlasPending)inflateAtlas()
    return
  }
  if(!atlasRun||Object.keys(DEFAULT_ATLAS).some(key=>atlasState[key]!==atlasRun.settings[key]))
    atlasRun=compareAtlas(atlasArchive,atlasState)
  const {paths,total}=atlasRun.selected
  text('atlasStatus',atlasNumber(paths)+tr(' 条轨迹 × ',' paths × ')+(total/paths)+tr(' 个相位 = 每格 ',' phases = ')+atlasNumber(total)+tr(' 对结果',' pairs per cell'))
  atlasMatrix()
  atlasDetails()
  drawAtlasChart()
  el('atlasOutput').hidden=false
  el('atlasExport').disabled=false
  if(currentSection==='uart'&&location.hash==='#uart')el('uart').scrollIntoView()
}

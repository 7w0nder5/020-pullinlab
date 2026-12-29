Object.assign(strings,{
  witnessTag:['20 / 数字电路 · 形式验证','20 / Digital logic · Formal verification'],
  witnessTitle:['采样暂停了，为什么开关仍会切断？','Why does the switch still open during a sampling pause?'],
  witnessIntro:['选择一段由形式验证生成的输入。在 D = 1 示例中，第 3 拍报警，即使没有新采样，第 4 拍仍会切断。点击波形查看当前拍，也可以替换一拍输入。','Select a formal witness. In the D = 1 example the alarm fires on edge 3. Its delay expires on edge 4 even without another valid sample. Click the waveform to inspect an edge or replace its input.'],
  witnessExport:['逐拍 CSV','Edge CSV'],witnessHeading:['上升沿后 · 逻辑电平','After each rising edge'],
  witnessTrip:['首次报警','First trip'],witnessCut:['首次切断','First cut'],witnessDifference:['改动造成的首处差异','First edit effect'],
  witnessFaultEdge:['首处故障差异','First fault effect'],witnessEdit:['替换当前一拍','Replace this edge'],
  witnessUndo:['还原序列','Restore trace'],
  witnessScope:['青色为正常逻辑，橙色为故障版切断输出。灰色虚线标出替换前的电平。首拍复位保留。六段原始序列及全部单拍替换共 5,186 条，已在 Icarus Verilog 回放 1,985,242 拍。时钟按拍计，不含模拟延迟或实板时序。','Teal shows the production logic. Orange shows the faulty cut. Gray dashes mark levels before your substitution. Initial reset stays fixed. Icarus Verilog replayed 1,985,242 edges across 5,186 original and edited runs. Counts are in clock edges and exclude analog and board timing.']
})
const witnessNames={
  priority:['优先级','Priority'],delay0:['D = 0','D = 0'],delay1:['D = 1','D = 1'],
  delay511:['D = 511','D = 511'],index255:['索引 255','Index 255'],overflow257:['第 257 次','Sample 257']
}
const witnessActions={pause:['暂停','Pause'],high:['高码 8191','High 8191'],low:['低码 0','Low 0'],arm:['重装','Arm'],reset:['复位','Reset']}
let witnessView=witnessSettings(WITNESS_DEFAULT),witnessResult
function witnessGo(edge){
  witnessView.edge=edge
  renderProofLab()
}
el('witnessExport').onclick=()=>save('witness.csv',witnessCsv(witnessResult),'text/csv')
el('witnessCursor').oninput=e=>witnessGo(e.target.valueAsNumber)
el('witnessNext').onclick=()=>witnessGo(witnessView.edge+1)
el('witnessPrev').onclick=()=>witnessGo(witnessView.edge-1)
el('witnessUndo').onclick=()=>{witnessView.edit=null;renderProofLab()}
for(const [trace,n] of Object.entries(WITNESS_LENGTHS)){
  const b=document.createElement('button')
  b.dataset.trace=trace
  b.onclick=()=>{
    witnessView={trace,edge:n,edit:null}
    renderProofLab()
  }
  el('witnessCases').append(b)
}
for(const action of WITNESS_EDITS){
  const b=document.createElement('button')
  b.dataset.action=action
  b.onclick=()=>{
    witnessView.edit={edge:witnessView.edge,action}
    renderProofLab()
  }
  el('witnessActions').append(b)
}
const witnessChannels=[
  ['reset','reset','复位'],['arm','arm','重装'],['valid','valid','有效'],['first_trip','first_trip','首报'],
  ['alarm','alarm','报警'],['overflow','overflow','溢出'],['cut_active','cut_active','切断'],['mutated','mutant','故障版']
]
function witnessPlot(){
  const {path,baseline,current}=witnessResult
  const host=el('witnessPlot')
  const width=Math.max(220,Math.floor(host.clientWidth))
  const left=english?90:57
  const n=Math.min(path.length,Math.max(4,Math.min(16,Math.floor((width-left-8)/33))))
  const start=Math.min(path.length-n,Math.max(0,current.edge-1-Math.floor(n/2)))
  const displayed=path.slice(start,start+n)
  const step=(width-left-5)/n
  text('witnessWindow','#'+(start+1)+' – #'+(start+n))
  const svg=['<svg viewBox="0 0 '+width+' 300" width="100%" aria-hidden="true">']
  svg.push('<rect x="'+(left+(current.edge-1-start)*step)+'" y="0" width="'+step+'" height="298" rx="5" fill="#234759"/>')
  for(let j=0;j<n;j++){
    const x=left+j*step
    svg.push('<path stroke="#335466" d="M'+x+' 32 V296"/>')
    svg.push('<text x="'+(x+step/2)+'" y="19" text-anchor="middle" fill="'+(current.edge===start+1+j?'white':'#adcad5')+'">'+(start+j+1)+'</text>')
  }
  for(const [i,[key,en,zh]] of witnessChannels.entries()){
    const y=36+i*33
    const color=key==='mutated'?'#ffb066':'#59e1cd'
    svg.push('<text x="1" y="'+(y+14)+'" fill="'+(key==='mutated'?color:'#d5e8f1')+'">'+tr(zh,en)+'</text>')
    let line=''
    for(const [j,r] of displayed.entries()){
      const x=left+j*step,level=y+(r[key]?0:18)
      line+=(j===0?'M'+x+' '+level:' V'+level)+' H'+(x+step)
      const raw=baseline[start+j][key]
      if(r[key]!==raw)svg.push('<path fill="none" stroke="#d7e3eb" stroke-dasharray="4 3" d="M'+x+' '+(y+(raw?0:18))+' h'+step+'"/>')
    }
    svg.push('<path d="'+line+'" fill="none" stroke="'+color+'" stroke-width="2.5"/>')
  }
  host.innerHTML=svg.join('')+'</svg>'
  host.setAttribute('aria-label','#'+current.edge+' · '+witnessChannels.map(([key,en,zh])=>tr(zh,en)+' '+current[key]).join(', '))
  host.onclick=e=>{
    const box=host.querySelector('svg').getBoundingClientRect()
    const j=Math.floor(((e.clientX-box.left)*width/box.width-left)/step)
    if(j>=0&&j<n)witnessGo(start+j+1)
  }
}
new ResizeObserver(()=>{if(witnessResult)witnessPlot()}).observe(el('witnessPlot'))

function renderProofLab(){
  witnessResult=witnessStudy(WITNESS_DATA,witnessView)
  const {current:r,path,changed,fault}=witnessResult
  const {trace,edge,edit}=witnessView
  el('witnessCases').setAttribute('aria-label',tr('形式验证序列','Formal witnesses'))
  for(const b of el('witnessCases').children){
    const key=b.dataset.trace
    b.textContent=tr(...witnessNames[key])
    b.setAttribute('aria-pressed',trace===key)
  }
  const slider=el('witnessCursor')
  slider.max=path.length
  slider.value=edge
  slider.setAttribute('aria-label',tr('物理时钟上升沿','Physical rising edge'))
  el('witnessPrev').disabled=edge===1
  el('witnessNext').disabled=edge===path.length
  text('witnessEdge','#'+edge+' / '+path.length)
  for(const [id,loc] of [['witnessTrip',path.find(p=>p.first_trip)?.edge],['witnessCut',path.find(p=>p.cut_active)?.edge],
    ['witnessDifference',changed[0]],['witnessFaultEdge',fault[0]]]){
    el(id).disabled=loc===undefined
    el(id).onclick=loc===undefined?null:()=>witnessGo(loc)
  }
  for(const b of el('witnessActions').children){
    b.textContent=tr(...witnessActions[b.dataset.action])
    b.disabled=edge===1
    b.setAttribute('aria-pressed',edit?.edge===edge&&edit.action===b.dataset.action)
  }
  el('witnessUndo').disabled=!edit
  const operation=r.reset?tr('复位','Reset'):r.arm?tr('重装','Arm'):r.valid?tr('接收采样','Accept sample'):tr('采样暂停','Sampling paused')
  text('witnessStatus','#'+edge+' · '+operation+' · '+tr('码值 ','Code ')+r.sample)
  text('witnessConfig',tr('生效阈值 ','Active threshold ')+r.activeThreshold+' · N = '+r.activeN+' · D = '+r.activeDelay)
  if(r.activeThreshold!==r.threshold||r.activeN!==r.hold_minus_one+1||r.activeDelay!==r.delay_ticks)
    el('witnessConfig').append(document.createElement('br'),tr('引脚输入阈值 ','Pin threshold ')+r.threshold+' · N = '+(r.hold_minus_one+1)+' · D = '+r.delay_ticks)
  const metric=[[tr('已接收','Accepted'),r.accepted],[tr('连续高码','Streak'),r.run_length],[tr('首次索引','First index'),r.alarm?r.first_index:'—'],
    [tr('报警沿','Trip edge'),r.tripEdge??'—'],[tr('到期沿','Due edge'),r.due??'—'],[tr('溢出','Overflow'),r.overflow]]
  el('witnessMetrics').innerHTML=metric.map(([name,v])=>'<div><span>'+name+'</span><b>'+v+'</b></div>').join('')
  const note=r.reset?tr('复位优先，阈值和 N 恢复默认，延迟取当前输入。','Reset has priority. It restores the default threshold and N and captures the delay.'):
    r.arm?tr('装载阈值、N 和 D，清除上帧的报警与待切断状态。','Capture threshold, N and D. Clear any alarm and scheduled cut.'):
    r.overflow?tr('硬件计数饱和在 256，第 257 个有效样本使溢出位置位。','The hardware count saturates at 256. Accepted sample 257 sets overflow.'):
    r.first_trip&&r.first_index===255?tr('有效样本从 0 编号。第 256 个样本索引为 255，尚未溢出。','Indices start at zero. Accepted sample 256 has index 255 without overflow.'):
    r.first_trip?tr('首次报警只维持一拍。D = 0 同拍切断，其余按物理时钟等待。','First trip pulses for one edge. D = 0 cuts immediately. Other delays count physical edges.'):
    r.due!==null&&edge>=r.due?tr('切断已锁存，直到复位或重装才解除。','Cut stays latched until reset or arm.'):
    r.due!==null?tr('距切断还剩 '+(r.due-edge)+' 个物理时钟周期。',(r.due-edge)+' physical cycles remain before cut.'):
    r.valid?tr('达到或超过生效阈值才计入连续高码。','A sample counts toward the streak at or above the active threshold.'):
    tr('没有接收新样本。连续高码数保留，配置输入的变化不会重装参数。','No sample accepted. The streak and captured configuration are unchanged.')
  text('witnessNote',note)
  text('witnessFault',tr('切断 · 正常 ','Cut · Production ')+r.cut_active+tr(' / 故障 ',' / Faulty ')+r.mutated+
    (r.cut_active!==r.mutated?tr(' · 晚了一拍',' · One edge late'):''))
  el('witnessFault').classList.toggle('fault-visible',r.cut_active!==r.mutated)
  text('witnessResult',edit?'#'+edit.edge+' · '+tr(...witnessActions[edit.action])+tr(' · 与原序列相比，六路输出在 '+changed.length+' 拍有差异。',' · Changes to the six original outputs span '+changed.length+' edges.'):
    tr('原始序列。可替换除首拍外的任意一拍。','Original trace. Replace any edge after the initial reset.'))
  witnessPlot()
}

Object.assign(strings,{
  singleMode:['单区','Focus'],pinInProject:['留存第 04 区读出','Pin section 04'],
  directory:['实验目录','Explore'],project:['项目','Project'],pin:['＋ 留样','＋ Pin'],
  findLab:['搜索实验名称或关键词','Search experiment titles or keywords'],
  keyHint:['↑ ↓ 选择，回车打开，Esc 关闭。用 / 或 Ctrl + K 打开目录，Shift + PageUp / PageDown 前后切区，Alt + 1–9、0 直达前十区。','Use ↑ ↓ to select, Enter to open and Esc to close. Press / or Ctrl + K to search, Shift + PageUp / PageDown to change sections, or Alt + 1–9 and 0 for sections 01–10.'],
  projectTitle:['实验项目','Lab project'],
  projectIntro:['保存各区实验参数、主图游标、留样、筛选和测量组合。关闭页面前请下载项目。本页不会自动保存。','Save lab settings, the main plot cursor, pins, filters and selected readings. Download the project before leaving. There is no autosave.'],
  projectSave:['保存项目','Save project'],projectLoad:['载入文件','Load file'],
  projectLink:['生成复现链接','Create link'],
  linkHint:['复制下方链接。离线时仅复制 # 开头的片段，粘到另一份相同版本页面的地址末尾。','Copy the link below. Offline, append this # fragment to another copy of the same lab version.'],
  pinTitle:['留样对照 · 第 04 区','Pinned readouts · 04']
})
const labSections=[
  ['器件','Device','title','MEMS voltage spring 间隙 刚度 平衡 极板'],
  ['扫描','Grid','sweep','bias damping voltage 阻尼 电压'],
  ['报警','Alarm','trade','false miss 误报 漏报 连续'],
  ['时钟','Clock','phaseTitle','ADC phase readout clock 采样 相位 寄生 读出'],
  ['翻转','Flips','flipTitle','phase replay 相位 回放'],
  ['前端','Pairs','pairTitle','paired bandwidth delay filter 限带 寄生 延迟 对照'],
  ['选型','Design','designTitle','threshold persistence holdout lead 迟报 留出 阈值 提前量 选型'],
  ['噪声','Noise','noiseTitle','offset probability errors correlation 偏移 误差 概率 相关性 噪声'],
  ['断电','Cutoff','cutTitle','delay inertia intervention cutoff switch 关断 控制 断电 惯性 延迟'],
  ['放电','Discharge','rcTitle','RC resistor energy charge shunt 放电 电荷 储能 电阻 并联'],
  ['对照','Policies','cmpTitle','population ID compare 262144 policy codes 编号 轨迹 规则 逐拍 对照'],
  ['单拍','One sample','senseTitle','sensitivity perturbation single sample margin 最小 变动 敏感度 单拍 改码'],
  ['全网格','Atlas','atlasTitle','atlas crossover 全网格 分组 上升时间 交叉 新增 避免'],
  ['串口','UART','uartTitle','UART FPGA TX ppm baud framing 串口 波特率 频偏 时序 停止位 漏收'],
  ['实测','Beams','beamTitle','beam measurements static pull-in 弯曲 桥梁 实测 静态 吸合 留出'],
  ['重复','Repeats','repeatTitle','repeats sensitivity modulus inversion 杨氏 模量 组合 反演 重复'],
  ['梁形','Modes','flexTitle','flex modes Galerkin bifurcation stability continuation 对称 失稳 梁形 稳定性 模态 延拓'],
  ['重拟合','Refit','refitTitle','refit calibration conditioning cross validation 重拟合 参数 条件数 交叉验证'],
  ['分配','Plan','planTitle','allocation measurement plan optimal design D-optimal 分配 测量 规划 最优设计'],
  ['见证','Proof','witnessTitle','witness proof timing RTL formal fault mutation delay 形式验证 时钟 见证 波形 故障 溢出'],
  ['电源','Supply','supplyTitle','supply source resistance drive current terminal charging 充电 电源 内阻 回流 端电压 能量'],
  ['时限','Deadline','recoveryTitle','recovery phase limit budget delay margin energy 余量 延迟 切断 能量 相位'],
  ['接收','Receiver','linkTitle','RX PL20v001 frame parser UART synchronization 接收 同步 报头 帧 脉冲'],
  ['查错','Faults','faultTitle','bit flip frame consistency delay redundancy 比特 翻转 记录 检错 冗余 一致性'],
  ['反演','Inversion','meterTitle','meter charge sharing inverse peak quantization ambiguity RC 充电 电荷 共享 保持 反演 量化 多解'],
  ['反作用','Loading','loadingTitle','loading force sensing backaction bias moving charge 探针 扰动 反作用 电荷 运动 反向'],
  ['双读','Dual','dualTitle','dual probe inversion ambiguity minimax uncertainty rank energy error 双次 脉宽 多解 不确定度 误差 上界'],
  ['解码','Decode','decoderTitle','decode fixed point cutoff rank serial handshake stalls ROM Q16 定点 取整 查表 分界 握手 反演'],
  ['动测','Motion','burstTitle','motion pulse order moving interval coverage displacement 运动 双次 时差 未覆盖 覆盖 反演'],
  ['限速','Bounds','envelopeTitle','speed limit interval propagation smoothing range motion tracking 限速 区间 传播 约束 覆盖 回看 运动 速度'],
  ['峰速','Peaks','tubeTitle','time bounds Taylor Picard continuous peak speed cert interval 拍内 峰值 速度 区间 验证 泰勒'],
  ['观测器','Observer','observerTitle','online motion interval observer hull gap UART 在线 位置 缺口 数字电路 双区间'],
  ['错码','Repairs','diagnosisTitle','bit flip diagnosis word fault location correction 错码 单比特 翻转 诊断 修复 故障定位'],
  ['长测','Endurance','enduranceTitle','controller stress test replay blocks threads 软件模型 长测 时钟 线程 控制器'],
  ['频谱','Spectrum','spectrumTitle','frequency spectrum split electrode modes resonance 梁 振型 分区电极 频率 软化 模态'],
  ['瞬态','Transient','ringTitle','ring distributed step modes dynamics energy damping 回弹 梁 阶跃 能量 触限 多模态 瞬态'],
  ['能量界','Barrier','barrierTitle','energy clamp continuous proof bounds 端部修正 能量上界 位移界 连续梁'],
  ['参数界','Fit bounds','robustTitle','material refit hull stress modulus 配对 参数界 预应力 矩形 凸包'],
  ['存储纠错','Memory ECC','guardTitle','rom lookup secded syndrome uart ecc logic 错址 校验 奇偶位 存储 翻转 纠错'],
  ['标签接线','Tag wiring','foldTitle','wiring tag address distance memory xor triple errors 综合征 三错 四错 接线 异或'],
  ['脉宽界','Pulse bound','pulseTitle','timing beam energy passive discharge pulse rc 脉宽 电荷 梁 放电 能量 界'],
  ['开关梁','Switched beam','portTitle','terminal voltage circuit drain charge multimode 开关 梁 电阻 放电 模态'],
  ['压缩查表','Packed ROM','packedTitle','compressed pulse plane prefix ROM FPGA 电压 脉冲 查表 前缀 位平面'],
  ['脉冲门控','Pulse gate','gateTitle','pulse one shot controller divider cancel clock 撤销 关断 余量 延迟 门控'],
  ['时长分界','Time bounds','durationTitle','timing counts rational fraction RC rounding 分界 取整 枚举 序号 脉宽'],
  ['整数比较','Cross products','ratioTitle','product serial FPGA ROM check fault error rank 缩减 分数 页 乘积 误放行 校验']
]
let pins=[], currentSection='experiment',noticeTimer,singleSection=true,topicFilter='all'
const topicLabels={all:['全部','All'],device:['器件','Device'],readout:['读出','Readout'],
  control:['断电','Switching'],materials:['实测与梁','Beams'],digital:['数字电路','Logic']}
function updateStudyMode(){
  const index=SECTIONS.indexOf(currentSection)
  const first=index===0
  el('singleToggle').setAttribute('aria-pressed',String(singleSection))
  el('singleToggle').title=singleSection?tr('显示全部实验区','Show all sections'):tr('仅显示当前实验区','Show only this section')
  el('chapters').hidden=singleSection
  el('singleNav').hidden=!singleSection
  el('singleNav').setAttribute('aria-label',tr('单区导航','Focus navigation'))
  el('sectionBack').disabled=first
  el('sectionNext').disabled=index===SECTIONS.length-1
  for(const [id,label] of [['sectionBack',tr('上一区','Previous section')],['sectionNext',tr('下一区','Next section')]]){
    el(id).setAttribute('aria-label',label)
    el(id).title=label
  }
  const [zh,en,key]=labSections[index]
  el('sectionIndex').innerHTML='<b>'+String(index+1).padStart(2,'0')+' / '+SECTIONS.length+'</b><span>'+tr(zh,en)+'</span>'
  el('sectionIndex').title=tr(...strings[key])
  document.body.classList.toggle('single-section',singleSection)
  for(const node of document.querySelectorAll('#experiment > .layout,#experiment > .title'))
    node.hidden=singleSection&&!first
  for(const id of SECTIONS.slice(1))el(id).hidden=singleSection&&id!==currentSection
  el('export').hidden=singleSection&&!first
  renderLesson()
  syncRail()
}
function moveSection(direction){
  const destination=SECTIONS[SECTIONS.indexOf(currentSection)+direction]
  if(destination)jumpLab(destination)
}
el('sectionBack').onclick=()=>moveSection(-1)
el('sectionNext').onclick=()=>moveSection(1)
el('singleToggle').onclick=()=>{
  pause()
  singleSection=!singleSection
  jumpLab(currentSection)
}
el('pinInProject').onclick=()=>{
  el('pin').click()
  renderPins()
  el('shareBox').hidden=true
  text('projectStatus',el('notice').textContent)
}
function notifyLab(message){
  clearTimeout(noticeTimer)
  text('notice',message)
  noticeTimer=setTimeout(()=>text('notice',''),3900)
}
function activeChapter(){
  if(singleSection)return
  const chapter=SECTIONS.filter(id=>el(id).getBoundingClientRect().top<=92).at(-1)??SECTIONS[0]
  currentSection=window.innerHeight+window.scrollY>=document.documentElement.scrollHeight-2?SECTIONS.at(-1):chapter
  if(currentSection!==railActive)syncRail()
  for(const a of el('chapters').children){
    if(a.hash==='#'+currentSection){
      if(!a.hasAttribute('aria-current')){
        a.setAttribute('aria-current','location')
        const nav=a.parentElement,box=nav.getBoundingClientRect(),link=a.getBoundingClientRect()
        if(link.right>box.right)nav.scrollLeft+=link.right-box.right
        if(link.left<box.left)nav.scrollLeft-=box.left-link.left
      }
    }
    else a.removeAttribute('aria-current')
  }
}
let pendingLinkJump=false
function cancelLinkJump(){pendingLinkJump=false}
for(const event of ['wheel','pointerdown','keydown'])window.addEventListener(event,cancelLinkJump,{passive:true})
let applyingLabHash=false
function jumpLab(id,control=null){
  if(!SECTIONS.includes(id))return
  pendingLinkJump=['linkLab','faultLab','meterLab','loadingLab','dualLab','decoderLab','burstLab','envelopeLab','tubeLab','observerLab','diagnosisLab','enduranceLab','spectrumLab','ringLab','barrierLab','robustLab','guardLab','foldLab','pulseLab','portLab','packedLab','gateLab','durationLab','ratioLab'].includes(id)&&!singleSection&&!uartCapture?id:false
  if(singleSection&&id!=='experiment')pause()
  dockSettings()
  if(!applyingLabHash&&location.hash!=='#'+id&&(location.hash||id!=='experiment')){
    history.pushState(null,'','#'+id)
  }
  currentSection=id
  updateStudyMode()
  if(singleSection)renderLabSection(id)
  else ensureFullLabs()
  // Resolve preceding lazy panels before measuring the scroll destination.
  const panels={supply:renderSupply,recovery:renderRecovery,linkLab:renderLink,faultLab:renderFaults,meterLab:renderMeter,loadingLab:renderLoading,dualLab:renderDual,decoderLab:renderDecoder,burstLab:renderBurst,envelopeLab:renderEnvelope,tubeLab:renderTube,observerLab:renderObserver,diagnosisLab:renderDiagnosis,enduranceLab:renderEndurance,spectrumLab:renderSpectrum,ringLab:renderRing,barrierLab:renderBarrier,robustLab:renderRobust,guardLab:renderGuard,foldLab:renderFold,pulseLab:renderPulse,portLab:renderPort,packedLab:renderPacked,gateLab:renderGate,durationLab:renderDuration,ratioLab:renderRatio}
  for(const [key,render] of Object.entries(panels))
    if(!singleSection&&SECTIONS.indexOf(key)<=SECTIONS.indexOf(id))render(true)
  const section=el(id)
  section.tabIndex=-1
  const focusTarget=control?el(control):section
  const hiddenPanel=settingsPanel.contains(focusTarget)&&!focusTarget.getClientRects().length
  ;(hiddenPanel?el('quickSettings'):focusTarget).focus({preventScroll:true})
  if(singleSection)window.scrollTo(0,0)
  else {
    section.scrollIntoView()
    activeChapter()
  }
}
function renderTopics(){
  const host=el('labTopics')
  host.setAttribute('aria-label',tr('按主题筛选','Filter by topic'))
  host.replaceChildren()
  for(const [topic,label] of Object.entries(topicLabels)){
    const button=document.createElement('button')
    button.textContent=tr(...label)
    button.dataset.topic=topic
    button.setAttribute('aria-pressed',topic===topicFilter)
    button.onclick=()=>{
      topicFilter=topic
      for(const node of host.children)node.setAttribute('aria-pressed',node===button)
      filterLabs()
    }
    host.append(button)
  }
}
function filterLabs(){
  const container=el('labResults')
  container.replaceChildren()
  container.scrollTop=0
  const query=el('findLab').value.trim().toLowerCase()
  if(browsingLessons){
    filterLessons(container,query)
    return
  }
  labSections.forEach(([zh,en,key,tags],i)=>{
    if(topicFilter!=='all'&&!LAB_TOPICS[topicFilter].includes(SECTIONS[i]))return
    const number=String(i+1).padStart(2,'0')
    const words=[number,zh,en,...strings[key],tags].join(' ').toLowerCase()
    if(!query.split(/\s+/).every(s=>words.includes(s)))return
    const button=document.createElement('button')
    button.innerHTML='<b>'+number+' · '+tr(zh,en)+'</b><span>'+tr(...strings[key])+'</span>'
    if(SECTIONS[i]===currentSection)button.setAttribute('aria-current','location')
    button.onclick=()=>{el('directory').close();jumpLab(SECTIONS[i])}
    container.append(button)
  })
  const count=container.childElementCount
  text('labMatches',tr('找到 '+count+' 项',count+' '+(count===1?'result':'results')))
  if(!count)container.textContent=tr('没有匹配的实验。','No matching experiments.')
}
function renderProjectNavigation(){
  const nav=el('chapters')
  nav.setAttribute('aria-label',tr(...strings.directory))
  nav.replaceChildren()
  SECTIONS.forEach((id,i)=>{
    const a=document.createElement('a')
    a.href='#'+id
    const [zh,en,key]=labSections[i]
    a.textContent=String(i+1).padStart(2,'0')+' '+tr(zh,en)
    a.title=tr(...strings[key])
    if(i<10)a.setAttribute('aria-keyshortcuts','Alt+'+((i+1)%10))
    nav.append(a)
  })
  for(const close of document.querySelectorAll('.dismiss'))close.setAttribute('aria-label',tr('关闭','Close'))
  text('pinCount',pins.length)
  updateStudyMode()
  activeChapter()
}
function snapshotProject(){
  return projectSetup({format:CURRENT_FORMAT,ratio:ratioState,duration:durationState,gate:gateState,packed:packedState,port:portState,pulse:pulseState,fold:foldState,guard:guardState,robust:robustState,barrier:barrierState,ring:ringState,spectrum:spectrumState,endurance:enduranceState,diagnosis:diagnosisState,observer:observerState,tube:tubeState,envelope:envelopeState,burst:burstState,decoder:decoderState,dual:dualState,loading:loadingState,meter:meterState,fault:faultState,link:linkState,recovery:recoveryState,supply:supplyState,lesson:lessonId,single:singleSection,language:english?'en':'zh-CN',section:currentSection,policies:cmpState,
    witness:witnessView,
    refit:refitView,allocation:planView,
    flex:flexStateView,
    beam:beamState,repeatId,
    uart:uartState,
    atlas:{settings:atlasState,axis:el('atlasAxis').value,bin:atlasBinIndex},
    sensitivity:senseState,
    design:designState,noise:noiseState,cutoff:cutState,discharge:rcState,
    readout:probeData(),display:{drive,view,detail,tick:+range.value,geometry:el('geometry').open},
    comparison:{profile:pairFront,change:pairKind,index:pairCursor},pins},PAIR_DATA)
}
function restoreProject(data,origin=null){
  // A restored project changes the reference used for residuals. Retire any
  // open snapshots before replacing the model. The source samples stay local.
  el('reportDialog').close()
  el('measurementDialog')?.close()
  el('plotDialog').close()
  if(el('project').open)el('project').close()
  pause()
  lessonId=data.lesson??null
  lessonOrigin=origin
  english=data.language==='en'
  singleSection=data.single??false
  currentSection=data.section
  pins=data.pins
  designState={...(data.design??DEFAULT_DESIGN)}
  noiseState={...(data.noise??DEFAULT_NOISE)}
  cutState={...(data.cutoff??DEFAULT_CUTOFF)}
  rcState={...(data.discharge??DEFAULT_DISCHARGE)}
  cmpState={...(data.policies??DEFAULT_COMPARISON)}
  senseState={...(data.sensitivity??{side:'right',clock:null})}
  sensePrevious=null
  atlasState={...(data.atlas?.settings??DEFAULT_ATLAS)}
  el('atlasAxis').value=data.atlas?.axis??'rise'
  atlasBinIndex=data.atlas?.bin??null
  uartState={...(data.uart??UART_DEFAULT)}
  beamState={...(data.beam??BEAM_DEFAULT)}
  repeatId=data.repeatId??REPEAT_DATA.minId
  flexStateView={...(data.flex??FLEX_DEFAULT)}
  refitView={...(data.refit??REFIT_DEFAULT)}
  planView=planSettings(data.allocation??PLAN_DEFAULT)
  witnessView=witnessSettings(data.witness??WITNESS_DEFAULT)
  supplyState=supplySettings(data.supply??SUPPLY_DEFAULT)
  recoveryState=recoverySettings(data.recovery??RECOVERY_DEFAULT)
  linkState=linkSettings(data.link??LINK_DEFAULT)
  faultState=faultSettings(data.fault??FAULT_DEFAULT)
  meterState=meterSettings(data.meter??METER_DEFAULT)
  loadingState=loadingSettings(data.loading??LOADING_DEFAULT)
  dualState=dualSettings(data.dual??DUAL_DEFAULT)
  decoderState=decoderSettings(data.decoder??DECODER_DEFAULT)
  burstState=burstSettings(data.burst??BURST_DEFAULT)
  envelopeState=envelopeSettings(data.envelope??ENVELOPE_DEFAULT)
  tubeState=tubeSettings(data.tube??TUBE_DEFAULT)
  observerState=observerSettings(data.observer??OBSERVER_DEFAULT)
  diagnosisState=diagnosisSettings(data.diagnosis??DIAGNOSIS_DEFAULT)
  enduranceState=enduranceSettings(data.endurance??ENDURANCE_DEFAULT)
  spectrumState=spectrumSettings(data.spectrum??SPECTRUM_DEFAULT)
  ringState=ringSettings(data.ring??RING_DEFAULT)
  barrierState=barrierSettings(data.barrier??BARRIER_DEFAULT)
  robustState=robustSettings(data.robust??ROBUST_DEFAULT)
  guardState=guardSettings(data.guard??GUARD_DEFAULT)
  foldState=foldSettings(data.fold??FOLD_DEFAULT)
  pulseState=pulseSettings(data.pulse??PULSE_DEFAULT)
  portState=portSettings(data.port??PORT_DEFAULT)
  packedState=packedSettings(data.packed??PACKED_DEFAULT)
  gateState=gateSettings(data.gate??GATE_DEFAULT)
  durationState=durationSettings(data.duration??DURATION_DEFAULT)
  ratioState=ratioSettings(data.ratio??RATIO_DEFAULT)
  decoderEdge=4
  recoveryKey=null
  supplyKey=null
  drive=data.display.drive
  view=data.display.view
  detail=data.display.detail
  el('geometry').open=data.display.geometry
  pairFront=data.comparison.profile
  pairKind=data.comparison.change
  pairCursor=data.comparison.index
  flipKey=null
  loadProbe(data.readout,true)
  range.value=data.display.tick
  language(true)
  jumpLab(data.section)
}
function openLabHash(){
  applyingLabHash=true
  try{applyLabFragment()}finally{applyingLabHash=false}
}
function applyLabFragment(){
  const hash=location.hash
  if(hash.startsWith('#project=')){
    try{restoreProject(parseFragment(hash,PAIR_DATA))}
    catch{notifyLab(tr('项目链接无效，当前设置已保留。','Invalid link. Current settings retained.'))}
  }else if(SECTIONS.includes(hash.slice(1)))jumpLab(hash.slice(1))
  else if(!hash&&currentSection!=='experiment')jumpLab('experiment')
}
function renderPins(){
  const board=el('pinBoard')
  text('pinCount',pins.length)
  board.replaceChildren()
  if(!pins.length)board.textContent=tr('点顶栏「＋ 留样」，最多保留 8 组读出。','Use ＋ Pin to keep up to eight readouts.')
  pins.forEach((item,i)=>{
    const {config,front,drive:wave,phase}=item
    const {hitUs,phases}=readout(config,wave,front)
    const {alarmUs,leadUs}=phases[phase]
    const row=document.createElement('div')
    const show=document.createElement('button')
    const remove=document.createElement('button')
    const verdict=hitUs===null?(alarmUs===null?tr('无报警','Quiet'):tr('误报','False alarm')):
      alarmUs===null?tr('漏报','Miss'):tr('提前 ','Lead ')+fmt(leadUs,4)+' µs'
    const settings=[tr(...names[wave]),config.voltagePct+'% Vπ','ζ '+fmt(config.dampingMilli/1000,3),
      phase+'/32','N '+config.holdSamples,'Cₚ '+front.parasiticPct+'%',
      front.bandwidthRatio?front.bandwidthRatio*config.frequencyKHz+' kHz':tr('直通','Bypass')].join(' · ')
    show.innerHTML='<b>#'+(i+1)+'　'+verdict+' ↗</b><span>'+settings+'</span>'
    show.onclick=()=>{el('project').close();loadProbe(item);jumpLab('phaseLab','phaseIndex')}
    remove.textContent=tr('移除','Remove')
    remove.setAttribute('aria-label',remove.textContent+' #'+(i+1))
    remove.onclick=()=>{
      pins.splice(i,1)
      el('shareBox').hidden=true
      renderPins()
      const target=board.children[Math.min(i,pins.length-1)]?.lastElementChild??el('projectSave')
      target.focus()
    }
    row.append(show,remove)
    board.append(row)
  })
}
el('pin').onclick=()=>{
  const item=readoutSetup(probeData())
  if(pins.some(p=>JSON.stringify(p)===JSON.stringify(item)))
    return notifyLab(tr('当前读出已留样。','Already pinned.'))
  if(pins.length>=PIN_LIMIT)return notifyLab(tr('已满 8 组，请先在项目中移除一组。','Eight pins saved. Remove one in Project first.'))
  pins.push(item)
  text('pinCount',pins.length)
  notifyLab(tr('已留样，点「项目」查看对照。','Pinned. Open Project to compare.'))
}
el('projectButton').onclick=()=>{
  pause()
  el('shareBox').hidden=true
  text('projectStatus','')
  renderPins()
  el('project').showModal()
}
el('projectSave').onclick=()=>save('project.json',JSON.stringify(snapshotProject(),null,2)+'\n','application/json')
el('projectLoad').onclick=()=>el('file').click()
el('projectLink').onclick=()=>{
  const prefix=location.protocol==='file:'?'':location.origin+location.pathname
  el('projectURL').value=prefix+projectFragment(snapshotProject(),PAIR_DATA)
  el('shareBox').hidden=false
  el('projectURL').select()
}
el('directoryButton').onclick=()=>{
  pause()
  el('findLab').value=''
  topicFilter='all'
  setDirectoryView(false)
  renderTopics()
  el('directory').showModal()
  el('findLab').focus()
}
el('findLab').oninput=filterLabs
el('findLab').onkeydown=e=>{
  if(e.isComposing)return
  const list=el('labResults').children
  if(!list.length)return
  if(e.key==='Enter')list[0].click()
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
    e.preventDefault()
    list[e.key==='ArrowDown'?0:list.length-1].focus()
  }
}
el('labResults').onkeydown=e=>{
  if(e.isComposing || !['ArrowDown','ArrowUp','Home','End'].includes(e.key))return
  const list=Array.from(el('labResults').children),i=list.indexOf(e.target)
  if(i===-1)return
  e.preventDefault()
  const next={ArrowDown:i+1,ArrowUp:i-1,Home:0,End:list.length-1}[e.key]
  ;(list[next]??el('findLab')).focus()
}
document.addEventListener('keydown',e=>{
  if(e.isComposing||e.repeat||e.defaultPrevented||document.querySelector('dialog[open]'))return
  if(e.shiftKey&&!e.altKey&&!e.metaKey&&!e.ctrlKey&&['PageDown','PageUp'].includes(e.key)&&
    !e.target.closest('input,textarea,select,[contenteditable]')){
    e.preventDefault()
    moveSection(e.key==='PageDown'?1:-1)
    return
  }
  const slash=e.key==='/'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.target.closest('input,textarea,select,[contenteditable]')
  if(slash||((e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&e.code==='KeyK')){
    e.preventDefault()
    el('directoryButton').click()
  }else if(e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&/^[0-9]$/.test(e.key)){
    e.preventDefault()
    jumpLab(SECTIONS[(Number(e.key)||10)-1])
  }
})
el('phaseCells').onkeydown=e=>{
  const buttons=el('phaseCells').children
  const i=Array.from(buttons).indexOf(e.target)
  if(i<0)return
  const columns=getComputedStyle(el('phaseCells')).gridTemplateColumns.split(' ').length
  const step={ArrowRight:1,ArrowLeft:-1,ArrowUp:-columns,ArrowDown:columns,Home:-i,End:buttons.length-1-i}[e.key]
  if(step===undefined)return
  e.preventDefault()
  const next=buttons[i+step]
  if(next){next.click();next.focus()}
}
window.addEventListener('hashchange',openLabHash)
window.addEventListener('scroll',activeChapter,{passive:true})

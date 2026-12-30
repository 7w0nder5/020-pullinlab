Object.assign(strings,{
  gateTag:['44 / 控制 · 保守时长换算','44 / Control · Conservative timing'],
  gateTitle:['关断余量与门控时序','Turn-off allowance and gate timing'],
  gateIntro:['根据外部给定的 RC 下界和关断余量，把时钟拍数换算成脉宽格数。控制器向上取整后，查第 43 区的电压上限表。左图回放数字输出，右侧比较不同的换算方式。','Use the supplied RC lower bound and turn-off allowance to convert clock counts to pulse-width bins. The controller rounds up and looks up the voltage limit in section 43. Follow the digital output on the left and compare rounding methods on the right.'],
  gateTicks:['请求拍数','Requested clocks'],gateTail:['关断余量 / 拍','Tail / clocks'],
  gateRc:['RC 下界 / 拍','RC floor / clocks'],gateCancel:['撤销拍号 · 0 关闭','Cancel edge · 0 off'],
  gateSweep:['余量 CSV','Margins CSV'],gateLookup:['核对查表 ↗','Inspect ROM ↗'],
  gateSim:['模拟预算脉宽 ↗','Simulate budget ↗'],gateClock:['输出与计时','Gate and timing'],
  gateCompare:['换算方式 · 格数 · 上限','Method · ticks · limit'],
  gateDivide:['除法末拍','Division end'],gateDecision:['判定拍','Decision'],gateDone:['结束拍','End'],
  gateScan:['允许的关断余量 · 0–63 拍','Passing turn-off allowances · 0–63 clocks'],
  gateReplay:['串口回放 · 256 帧','UART replay · 256 frames'],
  gateRest:['复位或一次输出结束后，外部静止确认信号必须先拉低再拉高。控制器还需收到 valid 才接受新请求。输出期间撤销请求会缩短脉冲。','After reset or completion, the external rest signal must go low and then high. The controller also needs valid to accept a new request. Cancelling during output shortens the pulse.'],
  gateNote:['RC 下界表示 R Cg₀ 至少包含多少个最长时钟周期。余量要覆盖最慢关断。两者与静止初态由外部保证。表内上限截到 24000 mV，未量化公式单列。模拟只传递预算宽度，不含实际开关波形。','RC floor counts the longest clock periods that fit in R Cg₀. Tail must cover the slowest turn-off. Both bounds and the resting initial state are external assumptions. The table caps limits at 24000 mV. The direct formula is reported separately. Simulation uses the budget width and excludes the physical switching waveform.']
})
let gateState={...GATE_DEFAULT},gateView=null
const gateNames={
  round:['余数为 1','Remainder 1'],unproved:['下取整越界','Floor exceeds bound'],edge:['恰好通过','At the limit'],
  tail:['多留一拍','One extra clock'],abort:['输出中撤销','Cancel high'],pre:['查表前撤销','Cancel early'],
  slow:['最长查表','Longest lookup'],invalid:['宽度越界','Invalid width'],short:['单拍','One clock'],last:['最长输出','Longest pulse']
}
const gateLabels=[['Ticks','ticks'],['Tail','tail'],['Rc','rc'],['Mv','mv'],['Cancel','cancel']]
function gateChange(patch){
  gateState=gateSettings({...gateState,...patch})
  renderGate()
}
for(const k of Object.keys(gateNames)){
  const b=document.createElement('button')
  b.dataset.example=k
  b.onclick=()=>gateChange(GATE_EXAMPLES[k])
  el('gateExamples').append(b)
}
PACKED_PROFILES.forEach((r,i)=>el('gateProfile').add(new Option('',String(i))))
el('gateProfile').onchange=e=>gateChange({profile:Number(e.target.value)})
for(const [id,k] of gateLabels){
  const input=el('gate'+id)
  input.onchange=()=>{
    if(input.reportValidity())gateChange({[k]:input.valueAsNumber})
    else input.value=gateState[k]
  }
}
el('gateLookup').onclick=()=>{
  const {profile,mv}=gateState
  packedChange({profile,mv,width:gateView.plan.width,cursor:26})
  jumpLab('packedLab')
}
el('gateSim').onclick=()=>{
  portChange({...gateView.profile,width:gateView.plan.width,mv:gateState.mv,cursor:'cut'})
  jumpLab('portLab')
}
el('gateCursor').oninput=e=>gateChange({cursor:e.target.valueAsNumber})
el('gateDone').onclick=()=>gateChange({cursor:null})
el('gateDivide').onclick=()=>gateChange({cursor:24})
el('gateDecision').onclick=()=>gateChange({cursor:gateView.plan.decision})
el('gateLoad').onclick=()=>{
  const f=el('gateFrame')
  if(f.reportValidity())gateChange(gateFrame(PACKED_DATA,f.valueAsNumber))
}
el('gateExport').onclick=()=>save('gate-clocks.csv',gateCsv(gateView),'text/csv')
el('gateSweep').onclick=()=>save('gate-margins.csv',gateSweepCsv(PACKED_DATA,gateView),'text/csv')

function gateTimeline({plan:p,settings:s,at}){
  // Expand the first 52 clocks for long pulses. Show the break explicitly.
  const pivot=52,split=p.end>104
  const x=t=>84+(split?(t<=pivot?228*t/pivot:228+196*(t-pivot)/(p.end-pivot)):424*t/p.end)
  const phases=[['DIV',1,Math.min(25,p.end)],['ROM',25,Math.min(p.decision,p.end)],
    ['DRIVE',p.start??p.end,p.end],['DONE',p.end,p.end+1]]
  let svg='<svg viewBox="0 0 552 256" width="100%">'
  const tags=split?[0,26,52,p.end]:[...new Set([0,Math.round(p.end/2),p.end])]
  for(const t of tags)svg+='<path d="M'+x(t)+' 16 V211" stroke="#365467"/>'+
    '<text x="'+x(t)+'" y="235" text-anchor="middle">'+t+'</text>'
  if(split)svg+='<text x="335" y="235" fill="#ffbd79">‖</text>'
  for(const [i,[name,lo,hi]] of phases.entries()){
    const y=52+47*i,active=hi>lo&&lo<=p.end,a=x(lo),b=i===3?520:x(hi)
    const path=active?' H'+a+' v-26 H'+b+' v26':''
    svg+='<text x="72" y="'+(y-6)+'" text-anchor="end">'+name+'</text>'+
      '<path d="M84 '+y+path+' H525" fill="none" stroke="'+(i===2?'#55e3cf':'#9bb9e5')+'" stroke-width="3"/>'
  }
  const here=x(at.t)
  svg+='<path d="M'+here+' 14 V213" stroke="#ffb371" stroke-dasharray="4 3" stroke-width="2"/>'
  if(s.cancel>0&&s.cancel===p.end&&p.status===4)svg+='<circle cx="'+x(p.end)+'" cy="146" r="5" fill="#ffb371"/>'
  const chart=el('gateScope')
  chart.innerHTML=svg+'</svg>'
  chart.onclick=e=>{
    const u=new DOMPoint(e.clientX,e.clientY).matrixTransform(chart.querySelector('svg').getScreenCTM().inverse()).x-84
    const t=split?(u<=228?pivot*u/228:pivot+(u-228)*(p.end-pivot)/196):p.end*u/424
    gateChange({cursor:Math.min(p.end,Math.max(0,Math.round(t)))})
  }
}
function renderGate(){
  gateView=gateStudy(PACKED_DATA,gateState)
  const {settings:s,plan:p,at,comparison,direct}=gateView
  el('gateExamples').setAttribute('aria-label',tr('门控示例','Gate examples'))
  for(const b of el('gateExamples').children){
    const key=b.dataset.example
    b.textContent=tr(...gateNames[key])
    b.setAttribute('aria-pressed',Object.entries(GATE_EXAMPLES[key]).every(([k,v])=>k==='cursor'||v===s[k]))
  }
  for(const [i,r] of PACKED_PROFILES.entries())el('gateProfile').options[i].text=
    i+' · '+(r.model==='stretch'?tr('伸长','Stretch'):tr('应力','Stress'))+' · '+r.lengthUm+' µm · '+r.pct+'% g · '+r.shuntPct+'% Cg₀'
  el('gateProfile').value=s.profile
  for(const [id,k] of gateLabels)el('gate'+id).value=s[k]
  for(const key of ['Lookup','Sim'])el('gate'+key).disabled=comparison[0].limit===null
  el('gateCursor').max=p.end
  el('gateCursor').value=at.t
  el('gateDivide').disabled=p.end<24
  el('gateDecision').disabled=p.end<p.decision
  const status=['',tr('已完成','Complete'),tr('无结论','Inconclusive'),tr('输入越界','Invalid'),tr('已撤销','Cancelled'),tr('超时','Timeout')][p.status]
  el('gateSummary').innerHTML=[
    [tr('预算格数','Budget ticks'),p.width??'—',comparison[0].limit!==null],
    [tr('首次为高','First high'),p.start??'—',p.start!==null],
    [status,p.high+tr(' 拍输出',' high clocks'),p.status===1]
  ].map(([label,value,ok])=>'<div data-pass="'+ok+'"><span>'+label+'</span><b>'+value+'</b></div>').join('')
  const phases={accept:tr('接收','Accept'),divide:tr('除法','Divide'),launch:tr('请求查表','Lookup'),wait:tr('等待应答','Wait'),drive:tr('输出','Drive'),done:status}
  text('gatePhase',phases[at.stage]+' · '+at.t+' / '+p.end)
  gateTimeline(gateView)
  text('gateRead','DRIVE = '+Number(at.drive)+' · '+tr('累计 ','High ')+at.delivered+(p.end>104?tr(' · 第 52 拍后压缩',' · Compressed after 52'):''))
  text('gateRatio',p.numerator+' / '+s.rc)
  const labels={checked:tr('上取整','Ceiling'),floor:tr('下取整','Floor'),noTail:tr('忽略余量','No tail'),direct:tr('未量化','Direct')}
  const rows=comparison.slice()
  const raw=direct&&direct.exact?direct.floor:null
  rows.push({key:'direct',width:s.rc?fmt(p.numerator/s.rc,4):null,limit:raw,pass:raw!==null&&raw>=s.mv})
  el('gateAlternatives').innerHTML=rows.map(({key,width,limit,pass})=>
    '<div data-key="'+key+'" data-pass="'+pass+'"><span>'+labels[key]+'</span><b>'+(width??'—')+'</b><b>'+
    (limit===null?'—':(pass?'✓ ':'× ')+limit+' mV')+'</b></div>').join('')
  const d=at.digit
  text('gateDigit',d?tr('商 ','Quotient ')+d.q+tr(' · 余数 ',' · Remainder ')+d.r:
    tr('绿色通过 · 橙色未通过','Teal pass · Orange no pass'))
  const sweep=gateSweep(PACKED_DATA,gateView)
  const n=sweep.filter(r=>r.checked).length
  const strip=el('gateStrip')
  strip.replaceChildren()
  for(const r of sweep){
    const span=document.createElement('span')
    span.dataset.pass=r.checked
    span.dataset.selected=r.tail===s.tail
    span.title=r.tail+' · '+(r.limit===null?'—':r.limit+' mV')
    span.onclick=()=>gateChange({tail:r.tail})
    strip.append(span)
  }
  text('gateExplain',(n===0?tr('没有通过的余量','No passing allowance'):tr('通过范围 0–','Passing range 0–')+(n-1))+
    tr(' · 每格一拍，按查表结果着色，不考虑撤销。',' · Each cell adds one clock. Colors show lookup results before cancellation.'))
  text('gateLock',tr('结束拍 ','End clock ')+p.end+tr(' · 等待重新确认',' · Wait for fresh confirmation'))
}

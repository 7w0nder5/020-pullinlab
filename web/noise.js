Object.assign(strings,{
  noiseLabel:['08 / 首次报警分布','08 / First-trip distribution'],
  noiseTitle:['读数误差的时间相关性与误报概率','Error correlation and false alarm probability'],
  noiseIntro:['沿用第 04 区的器件、驱动和采样起点，固定 25% 寄生电容和截止频率 f₀。采样码叠加服从均匀分布的整数误差。误差可以每拍重抽，也可以每拍以 7/8 的概率沿用上一次的值，或整帧固定。','Use the device, waveform and sampling phase from section 04, with 25% parasitic capacitance and cutoff f₀. Add a uniform integer error to each code. Draw a new error at every sample, reuse the previous one with probability 7/8, or keep one error for the entire frame.'],
  noiseExport:['概率 CSV','Probability CSV'],noiseRule:['码阈值与连续点数','Threshold and persistence'],
  noiseAmp:['码误差范围','Code error range'],noiseExample:['载入本规则最大差异案例','Load largest contrast for this rule'],
  noiseCursor:['采样时钟','Sample clock'],noiseHoldout:['检验组 · 9,920 个序列','Holdout · 9,920 sequences'],
  noiseBoundary:['曲线是截至各采样时刻已经报警的概率。首次报警概率是该拍新增的概率。下方检验组使用固定工况，要求至少提前 0.625 µs。所有概率均以这里的离散误差模型为条件，未用实测数据校准。','Curves show the probability of a trip by each clock. First-trip probability is the increase at that clock. The fixed holdout requires at least 0.625 µs warning. All probabilities depend on this discrete error model, which has no calibration to measured data.']
})
let noiseState={...DEFAULT_NOISE},noiseFrame,noiseKey
const noiseLabels=[['独立','Fresh'],['保留 7/8','Keep 7/8'],['整帧','Fixed']]
const noiseColors=['#54ead1','#ffb470','#d8bcff']
const noiseName=i=>tr(...noiseLabels[i])
const noisePercent=p=>fmt(100*p,2)+'%'
for(const [i,[threshold,n]] of NOISE_RULES.entries())
  el('noiseRule').add(new Option(threshold+' / N '+n,String(i)))
for(const a of NOISE_AMPLITUDES)el('noiseAmp').add(new Option('± '+a,String(a)))
for(const key of ['noiseRule','noiseAmp'])el(key).oninput=()=>{
  noiseState=noiseSettings({rule:+el('noiseRule').value,amplitude:+el('noiseAmp').value})
  renderNoise()
}
el('noiseExample').onclick=()=>{
  const example=noiseExample(NOISE_DATA,noiseState.rule)
  noiseState=example.noise
  loadProbe(example.readout)
}
el('noiseExport').onclick=()=>{
  const {samples,hitUs,threshold,n,amplitude}=noiseFrame
  save('noise.csv',noiseCsv(samples,hitUs,threshold,n,amplitude,NOISE_LEAD),'text/csv')
}
el('noiseClock').oninput=paintNoiseClock

function noiseTable(labels,columns){
  return '<table><thead><tr>'+labels.map(s=>'<th scope="col">'+s+'</th>').join('')+
    '</tr></thead><tbody>'+RETENTIONS.map((_,i)=>'<tr><th scope="row">'+noiseName(i)+'</th>'+
    columns(i).map(s=>'<td>'+s+'</td>').join('')+'</tr>').join('')+'</tbody></table>'
}
function renderNoise(){
  const {phase,drive:wave,config}=probeData()
  const {rule,amplitude}=noiseState
  const [threshold,n]=NOISE_RULES[rule]
  const key=JSON.stringify([designMotionKey,phase,rule,amplitude,english])
  if(key===noiseKey)return
  noiseKey=key
  el('noiseRule').value=rule
  el('noiseAmp').value=amplitude
  const {phases,hitUs}=designMeasure(FRONTS[3],n)
  const samples=phases[phase].samples
  const bounds=noiseEnvelope(samples,threshold,n,amplitude)
  const runs=RETENTIONS.map(rho=>{
    const stats=noiseVerdict(samples,hitUs,threshold,n,amplitude,rho,NOISE_LEAD)
    let total=0
    const cumulative=stats.first.map(v=>total+=v)
    return {...stats,cumulative}
  })
  noiseFrame={samples,hitUs,threshold,n,amplitude,runs}
  text('noiseSetup',[tr(...names[wave]),config.voltagePct+'% Vπ','ζ '+fmt(config.dampingMilli/1000,3),
    phase+'/32',hitUs===null?tr('未触限','No stop'):tr('触限 ','Stop ')+fmt(hitUs,4)+' µs'].join(' · '))
  el('noiseKey').innerHTML=noiseLabels.map((_,i)=>'<span style="color:'+noiseColors[i]+'">'+noiseName(i)+'</span>').join('')
  const type=tr('误差','Error')
  text('noiseOutcome',hitUs===null?tr('当前序列 · 未触限','This sequence · no stop'):tr('当前序列 · 触限','This sequence · stop'))
  el('noiseRates').innerHTML=hitUs===null?
    noiseTable([type,tr('误报','False'),tr('无报警','Quiet')],i=>[noisePercent(runs[i].falseAlarm),noisePercent(runs[i].silent)]):
    noiseTable([type,tr('按时','Timely'),tr('迟报','Late'),tr('漏报','Miss')],i=>
      [runs[i].onTime,runs[i].late,runs[i].miss].map(noisePercent))
  const time=i=>fmt(samples[i].us,4)+' µs'
  text('noiseBounds',bounds.earliest===null?tr('误差在范围内时，任何序列都无法报警。','No admissible offset sequence can cause a trip.'):
    tr('最早可能报警 ','Earliest possible trip ')+time(bounds.earliest)+
    (bounds.latest===null?tr('。部分误差序列不会报警。','. Some error sequences never trip.'):
      tr('，最迟保证报警 ',' · Guaranteed by ')+time(bounds.latest)))
  const rows=NOISE_DATA.rows.filter(r=>r.threshold===threshold&&r.n===n&&r.amplitude===amplitude)
  el('noiseSummary').innerHTML=noiseTable([type,tr('按时 / 触限','Timely / stop'),tr('误报 / 未触限','False / clear')],i=>
    [noisePercent(rows[i].onTime/NOISE_DATA.hits),noisePercent(rows[i].falseAlarm/NOISE_DATA.clears)])
  el('noiseClock').max=samples.length-1
  let best=samples.length-1,gap=0
  for(let i=0;i<samples.length;i++){
    const delta=Math.abs(runs[0].cumulative[i]-runs[2].cumulative[i])
    if(delta>gap){best=i;gap=delta}
  }
  el('noiseClock').value=best
  drawNoise()
}

function drawNoise(){
  if(!noiseFrame)return
  const {samples,runs}=noiseFrame
  const host=el('noisePlot')
  const w=Math.max(210,host.clientWidth),h=232
  const x0=40,x1=w-13,y0=22,y1=200
  const X=i=>x0+i/Math.max(1,samples.length-1)*(x1-x0)
  const Y=p=>y1-p*(y1-y0)
  const parts=[]
  const label=(x,y,t,anchor='start')=>parts.push(`<text x="${x}" y="${y}" text-anchor="${anchor}" fill="#c7dce2" font-size="11">${t}</text>`)
  label(x0,12,tr('累计报警概率','Trip probability'))
  label(x1,12,tr('时钟编号','Clock'),'end')
  for(let i=0;i<=4;i++){
    const y=Y(i/4)
    parts.push(`<path d="M${x0} ${y}H${x1}" stroke="#365565"/>`)
    label(x0-6,y+4,(25*i)+'%','end')
    const tick=Math.round(i*(samples.length-1)/4)
    label(X(tick),y1+20,tick+1,i===4?'end':'middle')
  }
  for(const [i,r] of runs.entries()){
    let d='M'+x0+' '+y1
    r.cumulative.forEach((v,j)=>d+='H'+X(j)+'V'+Y(v))
    parts.push(`<path d="${d}" stroke="${noiseColors[i]}" stroke-width="${3-i*.55}" stroke-dasharray="${['none','7 4','2 3'][i]}" fill="none"/>`)
  }
  parts.push(`<path id="noiseLine" d="M0 ${y0}V${y1}" stroke="#fff" opacity=".65" stroke-dasharray="3 4"/>`)
  host.innerHTML=`<svg width="100%" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">${parts.join('')}</svg>`
  host.setAttribute('aria-label',tr('累计报警概率 ','Cumulative trip probability ')+runs.map((r,i)=>noiseName(i)+' '+noisePercent(r.trip)).join(', '))
  host.onpointerdown=e=>{
    const f=(e.clientX-host.getBoundingClientRect().left-x0)/(x1-x0)
    el('noiseClock').value=Math.round(f*(samples.length-1))
    paintNoiseClock()
  }
  noiseFrame.x=X
  paintNoiseClock()
}
function paintNoiseClock(){
  const i=+el('noiseClock').value
  const {samples,runs,x}=noiseFrame
  const info='#'+(i+1)+' · '+fmt(samples[i].us,4)+' µs · '+tr('码 ','Code ')+samples[i].code
  text('noiseCount',info)
  el('noiseClock').setAttribute('aria-valuetext',info)
  el('noiseLine').setAttribute('transform','translate('+x(i)+' 0)')
  el('noisePoint').innerHTML=runs.map((r,j)=>'<span>'+noiseName(j)+'<b>'+noisePercent(r.cumulative[i])+'</b><small>'+
    tr('首次 ','First ')+noisePercent(r.first[i])+'</small></span>').join('')
}
new ResizeObserver(drawNoise).observe(el('noisePlot'))

strings.measurementOpen=['外部波形','CSV overlay']
let measurementActive=null
function externalReportData(){
  if(!measurementActive)return null
  const {input,source}=measurementActive
  return {source,...compareMeasurement(input,result).metrics}
}

function measurementLabel(v){
  return v===null?'—':String(+v.toPrecision(6))
}
function measurementPlot(comparison,index){
  const {reference,rows,metrics}=comparison
  const host=el('measurementChart')
  const width=Math.max(210,host.clientWidth),height=218
  const compact=width<465
  const t0=Math.min(0,metrics.startUs),t1=Math.max(reference.at(-1).us,metrics.endUs)
  let lo=0,hi=0
  for(const series of [reference,rows])for(const point of series){
    lo=Math.min(lo,point.value)
    hi=Math.max(hi,point.value)
  }
  if(lo===hi)hi=1
  const left=66,right=width-12,top=26,bottom=height-30
  const x=t=>left+(t-t0)/(t1-t0)*(right-left)
  const y=v=>bottom-(v-lo)/(hi-lo)*(bottom-top)
  const textAt=(a,b,content,align='start')=>'<text text-anchor="'+align+'" x="'+a+'" y="'+b+'">'+content+'</text>'
  const svg=[textAt(10,16,metrics.unit),textAt(right,16,tr('时间','Time')+' (µs)','end')]
  for(let i=0;i<=4;i++){
    const v=lo+(hi-lo)*i/4
    const compactValue=+v.toPrecision(3)
    svg.push(textAt(left-6,y(v)+4,String(compactValue).length>8?v.toExponential(1):compactValue,'end'),
      '<path stroke="#355566" d="M'+left+' '+y(v)+'H'+right+'"/>')
  }
  const ticks=compact?1:4
  for(let i=0;i<=ticks;i++){
    const t=t0+(t1-t0)*i/ticks
    svg.push(textAt(x(t),bottom+19,+t.toPrecision(4),!i?'start':i===ticks?'end':'middle'))
  }
  const position=p=>x(p.us).toFixed(2)+','+y(p.value).toFixed(2)
  const path=(points,color,extra)=>'<polyline points="'+points.map(position).join(' ')+'" fill="none" stroke="'+color+'" stroke-width="2" '+extra+'/>'
  svg.push(path(reference,MINT,''))
  // Retain first, last and the two extrema of each occupied pixel column.
  const shown=[]
  let penUp=true
  for(let i=0;i<rows.length;){
    let min=i,max=i,j=i+1
    while(j<rows.length&&Math.floor(x(rows[j].us))===Math.floor(x(rows[i].us))){
      if(measurementGapExceeded(rows[j-1].us,rows[j].us,metrics.maxGapUs))break
      if(rows[j].value<rows[min].value)min=j
      if(rows[j].value>rows[max].value)max=j
      j++
    }
    const disconnected=penUp
    for(const k of new Set([i,Math.min(min,max),Math.max(min,max),j-1])){
      shown.push((penUp?'M':'L')+position(rows[k]))
      penUp=false
    }
    penUp=j<rows.length&&measurementGapExceeded(rows[j-1].us,rows[j].us,metrics.maxGapUs)
    if(disconnected&&(penUp||j===rows.length)&&j===i+1&&rows.length>100)shown.push('h0.01')
    i=j
  }
  svg.push('<path d="'+shown.join(' ')+'" fill="none" stroke="'+ORANGE+'" stroke-width="2" stroke-linecap="round" stroke-dasharray="5 4"/>')
  if(rows.length<=100)for(const p of rows)
    svg.push('<circle cx="'+x(p.us)+'" cy="'+y(p.value)+'" fill="'+ORANGE+'" r="2.7"/>')
  const p=rows[index]
  svg.push('<path stroke="#f5fafc" opacity=".7" d="M'+x(p.us)+' '+top+'V'+bottom+'"/>',
    '<circle r="4" fill="'+ORANGE+'" stroke="white" cx="'+x(p.us)+'" cy="'+y(p.value)+'"/>')
  host.innerHTML='<svg width="100%" height="'+height+'" viewBox="0 0 '+width+' '+height+'" xmlns="http://www.w3.org/2000/svg">'+svg.join('')+'</svg>'
  host.onclick=e=>{
    const pos=e.clientX-host.getBoundingClientRect().left
    let nearest=0
    for(let i=1;i<rows.length;i++)if(Math.abs(x(rows[i].us)-pos)<Math.abs(x(rows[nearest].us)-pos))nearest=i
    el('measurementCursor').value=nearest
    el('measurementCursor').oninput()
  }
}
function measurementMessage(error){
  const messages={
    size:['文件不能超过 2 MiB。','Maximum file size is 2 MiB.'],
    rows:['每条轨迹至少需要两点，文件最多 50,000 行数据。','Use at least two points per trace and up to 50,000 data rows per file.'],
    record:['检查空行、控制字符和引号。','Check empty lines, control characters and quotes.'],
    width:['每行列数应与表头一致。','Each record must have the same width as the header.'],
    header:['需要 2 至 32 个不同列名。去掉首尾空格。','Use 2–32 distinct column names without outer spaces.'],
    number:['需要有限的十进制数。','Enter a finite decimal number.'],
    range:['换算后的时间或读数超出范围。','Converted time or reading is out of range.'],
    order:['时间必须严格递增。','Times must strictly increase.'],
    offset:['时间平移量限于 ±10⁹ µs。','Time shift must be within ±10⁹ µs.'],
    gap:['最大间隔须为正数，留空表示不限。','Enter a positive gap limit or leave it blank.'],
    drive:['驱动列只接受 step 或 ramp。','Drive must be step or ramp.'],
    mapping:['请指定两个不同的列和对应的单位。','Choose two different columns and their units.']
  }
  return (error.line?tr('第 '+error.line+' 行 · ','Line '+error.line+' · '):'')+
    tr(...(messages[error.code]??['请检查文件能否以 UTF-8 读取。','Check that the file can be read as UTF-8.']))
}

el('measurementOpen').onclick=()=>{
  pause()
  const dialog=document.createElement('dialog')
  dialog.id='measurementDialog'
  dialog.setAttribute('aria-labelledby','measurementTitle')
  dialog.innerHTML=`
    <form method="dialog"><button class="dismiss" aria-label="${tr('关闭','Close')}">×</button></form>
    <div class="eyebrow">01 / CSV</div>
    <h2 id="measurementTitle">${tr('外部波形与当前仿真','CSV overlay on the current simulation')}</h2>
    <p>${tr('导入位移、电容或位移比，和第 01 区的阶跃或斜坡比较。文件只在本页使用，项目与链接不保存原始波形。','Compare displacement, capacitance or travel ratio with a step or ramp in section 01. Files stay in this tab and are omitted from projects and links.')}</p>
    <div class="measurementActions">
      <button class="dark" id="measurementChoose">${tr('选择 CSV','Choose CSV')}</button>
      <input hidden type="file" id="measurementFile" accept=".csv,text/csv">
      <button id="measurementDemo">${tr('载入合成示例','Load synthetic data')}</button>
      <button id="measurementTemplate">${tr('下载样表','Download sample')}</button>
      <button id="measurementRemove" hidden>${tr('移除','Remove')}</button>
    </div>
    <p class="measurementHint">${tr('UTF-8，逗号分隔，至多 2 MiB。样表列名为','UTF-8, comma-separated, up to 2 MiB. Sample header')} <b>time_us,displacement_um</b>${tr('。其他表头可手动选列。',' Other headers can be mapped manually.')}</p>
    <form id="measurementMap" hidden>
      <b id="measurementName"></b>
      <div class="measurementFields">
        <label>${tr('时间列','Time column')}<select id="measurementTimeColumn"></select></label>
        <label>${tr('时间单位','Time unit')}<select id="measurementTimeUnit"></select></label>
        <label>${tr('读数列','Signal column')}<select id="measurementValueColumn"></select></label>
        <label>${tr('读数单位','Signal unit')}<select id="measurementValueUnit"></select></label>
        <label>${tr('仿真驱动','Model drive')}<select id="measurementDrive"><option value="step">${tr(...names.step)}</option><option value="ramp">${tr(...names.ramp)}</option></select></label>
        <label>${tr('时间平移','Time shift')} (µs)<input id="measurementOffset" inputmode="decimal" value="0"></label>
        <label>${tr('最大间隔','Max gap')} (µs)<input id="measurementGap" inputmode="decimal" placeholder="${tr('不限','No limit')}"></label>
      </div>
      <div class="measurementActions">
        <button class="dark" id="measurementApply" type="submit">${tr('应用并复算','Apply and compare')}</button>
        <button id="measurementDiscard" type="button" hidden>${tr('放弃更改','Discard changes')}</button>
      </div>
    </form>
    <p id="measurementStatus" role="status"></p>
    <div id="measurementOutput" hidden>
      <p id="measurementSummary"></p>
      <b>${tr('逐点统计','By sample')}</b>
      <div id="measurementStats"></div>
      <b>${tr('按时间积分','By duration')}</b>
      <div id="measurementIntegral"></div>
      <p id="measurementCoverage" class="measurementHint"></p>
      <div class="measurementPanel">
        <div class="measurementLegend"><span>${tr('仿真','Simulation')}</span><span id="measurementOrigin"></span></div>
        <div id="measurementChart" role="img"></div>
        <input type="range" id="measurementCursor" min="0" step="1" aria-label="${tr('输入数据行','Source sample')}">
        <output id="measurementReading" for="measurementCursor"></output>
      </div>
      <p>${tr('误差为输入减仿真。逐点统计只看采样时刻。时间统计在窗口内对两条折线积分，超过最大间隔就断开。插值峰值不代表实测峰值。','Errors are input minus simulation. Samples count equally above. Duration metrics integrate both linear traces inside the window, breaking at gaps above the limit. Interpolated peaks are estimates.')}</p>
      <div class="measurementActions">
        <button id="measurementDownload">${tr('下载逐点误差 CSV','Download residual CSV')}</button>
        <button class="dark" id="measurementReport" aria-haspopup="dialog">${tr('导出波形对照图与报告','Export overlay and report')}</button>
      </div>
    </div>`
  document.body.append(dialog)
  let pending=null,task=0,comparison=null
  const cursor=el('measurementCursor')
  const message=(s,error=false)=>{
    text('measurementStatus',s)
    el('measurementStatus').classList.toggle('measurementError',error)
  }
  const drawSample=()=>{
    if(!comparison||!dialog.open)return
    const point=comparison.rows[+cursor.value]
    measurementPlot(comparison,+cursor.value)
    const fmt=measurementLabel
    const reading=tr('第 '+point.line+' 行','Line '+point.line)+' · '+fmt(point.us)+' µs · '+
      tr('输入 ','Input ')+fmt(point.value)+' · '+tr('仿真 ','Model ')+fmt(point.simulation)+' · '+
      tr('误差 ','Error ')+fmt(point.error)+' ('+comparison.metrics.unit+')'
    text('measurementReading',reading)
    cursor.setAttribute('aria-valuetext',reading)
  }
  function showComparison(){
    if(!measurementActive)return
    const {input,source}=measurementActive
    comparison=compareMeasurement(input,result)
    const m=comparison.metrics
    const origin=source==='synthetic'?tr('合成示例 · 默认阶跃 +5 nm','Synthetic · default step +5 nm'):tr('外部 CSV · 来源未核验','External CSV · unverified')
    const summary=tr(...names[m.drive])+' · '+m.matched+' / '+m.count+tr(' 点参与比较',' points compared')+
      ' · '+tr('超出区间 ','Outside window ')+m.excluded+' · '+m.unit
    text('measurementSummary',summary+(m.matched?'':tr(' · 时间无重叠',' · No overlap')))
    text('measurementOrigin',origin)
    el('measurementChart').setAttribute('aria-label',origin+' · '+summary)
    const stats=(rmse,mae,bias,peak)=>[['RMSE',rmse],['MAE',mae],[tr('平均偏差','Bias'),bias],
      [tr('最大绝对误差','Peak |error|'),peak]].map(([k,v])=>'<div>'+k+'<strong>'+measurementLabel(v)+'</strong></div>').join('')
    el('measurementStats').innerHTML=stats(m.rmse,m.mae,m.bias,m.maxAbs)
    el('measurementIntegral').innerHTML=stats(m.timeRmse,m.timeMae,m.timeBias,m.timeMaxAbs)
    const f=measurementLabel
    text('measurementCoverage',tr('覆盖时长 ','Duration ')+f(m.coveredUs)+' / '+f(m.windowUs)+' µs ('+f(100*m.coverage)+'%) · '+
      tr('窗口内最长间隔 ','Largest in-window gap ')+f(m.largestGapUs)+' µs · '+tr('跳过 ','Gaps skipped ')+m.skippedGaps+
      (m.coveredUs?tr(' · 插值误差峰值时刻 ',' · Peak error at ')+f(m.timePeakUs)+' µs':
        tr(' · 无可用相邻点，无法积分',' · No eligible sample pair to integrate')))
    el('measurementOutput').hidden=false
    cursor.max=m.count-1
    cursor.value=Math.max(0,comparison.rows.findIndex(p=>p.us===m.peakErrorUs))
    drawSample()
  }
  cursor.oninput=drawSample
  el('measurementReport').onclick=()=>{drawSample();openLabReport(true)}
  const observer=new ResizeObserver(drawSample)
  observer.observe(el('measurementChart'))
  dialog.onclose=()=>{
    task++
    observer.disconnect()
    dialog.remove()
  }
  function choices(id,values,selected){
    const select=el(id)
    select.replaceChildren(new Option(tr('请选择','Choose'),''))
    for(const [key,label] of values)select.add(new Option(label,String(key)))
    select.value=selected??''
  }
  function mappingForm(data){
    pending=data
    el('measurementMap').hidden=!data
    el('measurementRemove').hidden=!data
    el('measurementDiscard').hidden=true
    if(!data)return
    const {table,mapping}=data
    text('measurementName',data.name)
    const columns=table.headers.map((name,i)=>[i,name])
    choices('measurementTimeColumn',columns,mapping?.timeColumn)
    choices('measurementValueColumn',columns,mapping?.valueColumn)
    choices('measurementTimeUnit',[['s','s'],['ms','ms'],['us','µs'],['ns','ns']],mapping?.timeUnit)
    choices('measurementValueUnit',[['um','µm'],['nm','nm'],['m','m'],['fF','fF'],['pF','pF'],['F','F'],['ratio','x/g'],['percent','% g']],mapping?.valueUnit)
    el('measurementDrive').value=mapping?.drive??'step'
    el('measurementOffset').value=mapping?.offsetUs??0
    el('measurementGap').value=mapping?.maxGapUs??''
  }
  function dirty(){
    comparison=null
    el('measurementOutput').hidden=true
    el('measurementDiscard').hidden=!measurementActive
    message(tr('请确认列和单位，再应用。关闭窗口会放弃尚未应用的更改。','Confirm columns and units, then apply. Closing discards pending changes.'))
  }
  function apply(){
    const col=id=>el(id).value===''?-1:Number(el(id).value)
    try{
      const mapping={timeColumn:col('measurementTimeColumn'),valueColumn:col('measurementValueColumn'),
        timeUnit:el('measurementTimeUnit').value,valueUnit:el('measurementValueUnit').value,
        drive:el('measurementDrive').value,offsetUs:measurementNumber(el('measurementOffset').value),
        maxGapUs:el('measurementGap').value.trim()===''?null:measurementNumber(el('measurementGap').value)}
      const input=readMeasurement(pending.table,mapping)
      measurementActive={...pending,mapping,input}
      pending=measurementActive
      el('measurementOpen').classList.add('measurementLoaded')
      el('measurementDiscard').hidden=true
      message('')
      showComparison()
    }catch(e){
      dirty()
      message(measurementMessage(e)+(measurementActive?tr(' 已保留上次结果。',' Previous data retained.') :''),true)
    }
  }
  function load(body,source,name){
    const table=measurementTable(body)
    mappingForm({table,source,name,mapping:table.mapping})
    if(table.mapping)apply()
    else dirty()
  }
  el('measurementMap').oninput=dirty
  el('measurementMap').onsubmit=e=>{e.preventDefault();apply()}
  el('measurementChoose').onclick=()=>el('measurementFile').click()
  el('measurementFile').onchange=async e=>{
    const file=e.target.files[0]
    e.target.value=''
    if(!file)return
    const id=++task
    try{
      if(file.size>MEASUREMENT_LIMIT)measurementFail('size')
      const bytes=await file.arrayBuffer()
      if(id!==task||!dialog.open)return
      load(new TextDecoder('utf-8',{fatal:true}).decode(bytes),'file',file.name)
    }catch(error){if(id===task&&dialog.open)message(measurementMessage(error),true)}
  }
  el('measurementDemo').onclick=()=>{
    task++
    load(measurementDemo(),'synthetic','synthetic-displacement.csv')
  }
  el('measurementTemplate').onclick=()=>save('synthetic-displacement.csv',measurementDemo(),'text/csv')
  el('measurementDownload').onclick=()=>save('residuals.csv',measurementCsv(comparison),'text/csv')
  el('measurementDiscard').onclick=()=>{
    task++
    mappingForm(measurementActive)
    message('')
    showComparison()
  }
  el('measurementRemove').onclick=()=>{
    task++
    measurementActive=null
    comparison=null
    mappingForm(null)
    el('measurementOpen').classList.remove('measurementLoaded')
    el('measurementOutput').hidden=true
    message(tr('已移除输入数据。','Input data removed.'))
    el('measurementChoose').focus()
  }
  dialog.showModal()
  mappingForm(measurementActive)
  showComparison()
}

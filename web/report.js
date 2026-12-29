Object.assign(strings,{reportOpen:['报告','Report']})

// The export canvas only receives drawing primitives and plain text. No source
// markup, images, hrefs, style rules or foreignObject nodes are ever embedded.
function reportVisible(node){
  return !!node?.getClientRects().length&&getComputedStyle(node).visibility!=='hidden'
}
function reportColor(node){
  for(let p=node;p;p=p.parentElement){
    const color=getComputedStyle(p).backgroundColor
    if(color.startsWith('rgb('))return color
  }
  return '#fff'
}
function reportShape(context,node){
  const css=getComputedStyle(node)
  if(css.display==='none'||css.visibility==='hidden')return
  const matrix=node.getScreenCTM()
  if(!matrix)return
  const n=name=>Number(node.getAttribute(name))
  const fill=css.fill.startsWith('rgb'),stroke=css.stroke.startsWith('rgb')
  context.save()
  context.transform(matrix.a,matrix.b,matrix.c,matrix.d,matrix.e,matrix.f)
  context.globalAlpha=Number(css.opacity)
  if(fill)context.fillStyle=css.fill
  if(stroke)context.strokeStyle=css.stroke
  context.lineWidth=parseFloat(css.strokeWidth)
  context.lineJoin=css.strokeLinejoin
  context.lineCap=css.strokeLinecap
  if(css.strokeDasharray!=='none')context.setLineDash(css.strokeDasharray.split(/,\s*/).map(v=>parseFloat(v)))
  const path=new Path2D()
  switch(node.localName){
    case 'text':
      if(fill){
        context.font=css.fontWeight+' '+css.fontSize+' '+css.fontFamily
        context.textAlign=css.textAnchor==='middle'?'center':css.textAnchor==='end'?'right':'left'
        context.textBaseline=css.dominantBaseline==='middle'?'middle':'alphabetic'
        context.fillText(node.textContent,n('x'),n('y'))
      }
      break
    case 'rect':
      path.roundRect(n('x'),n('y'),n('width'),n('height'),Math.max(0,n('rx')))
      break
    case 'circle':path.arc(n('cx'),n('cy'),n('r'),0,Math.PI*2);break
    case 'ellipse':path.ellipse(n('cx'),n('cy'),n('rx'),n('ry'),0,0,Math.PI*2);break
    case 'line':path.moveTo(n('x1'),n('y1'));path.lineTo(n('x2'),n('y2'));break
    case 'path':path.addPath(new Path2D(node.getAttribute('d')||''));break
    case 'polyline':
    case 'polygon':
      for(let i=0;i<node.points.length;i++){
        const p=node.points.getItem(i)
        if(i)path.lineTo(p.x,p.y)
        else path.moveTo(p.x,p.y)
      }
      if(node.localName==='polygon')path.closePath()
      break
  }
  if(fill){
    context.globalAlpha=Number(css.opacity)*Number(css.fillOpacity)
    context.fill(path,css.fillRule==='evenodd'?'evenodd':'nonzero')
  }
  if(stroke){
    context.globalAlpha=Number(css.opacity)*Number(css.strokeOpacity)
    context.stroke(path)
  }
  context.restore()
}

// For HTML bar charts, tiles and bit registers, use the computed box geometry.
// Preserve text at its actual position even if the chart scrolls horizontally.
function reportBoxes(context,node){
  if(!reportVisible(node))return
  const style=getComputedStyle(node)
  const {x,y,width,height}=node.getBoundingClientRect()
  context.save()
  context.globalAlpha*=Number(style.opacity)
  context.fillStyle=style.backgroundColor
  context.fillRect(x,y,width,height)
  if(node.classList.contains('over-cap')){
    context.save()
    context.beginPath()
    context.rect(x,y,width,height)
    context.clip()
    context.fillStyle='#553322'
    context.fillRect(x,y,width,height)
    context.strokeStyle='#c0804d'
    context.lineWidth=2
    for(let i=0;i<width+height;i+=7){
      context.beginPath()
      context.moveTo(x+i,y)
      context.lineTo(x+i-height,y+height)
      context.stroke()
    }
    context.restore()
  }
  if(node.classList.contains('automatic')){
    context.fillStyle='white'
    context.beginPath()
    context.arc(x+width/2,y+height/2,Math.min(width,height)/4,0,Math.PI*2)
    context.fill()
  }
  if(node.dataset.change==='true'){
    context.fillStyle='#51e3cf'
    context.fillRect(x,y+height-4,width,4)
  }
  if(node.id==='atlasChart'||node.parentElement?.parentElement?.id==='refitErrorChart'){
    context.fillStyle='#99b1b8'
    context.fillRect(x,y+height/2,width,1)
  }
  const selected=node.getAttribute('aria-pressed')==='true'||node.getAttribute('aria-selected')==='true'
  if(selected||style.outlineStyle!=='none'||parseFloat(style.borderTopWidth)>0){
    context.lineWidth=selected?2:1
    context.strokeStyle=node.getAttribute('aria-selected')==='true'?'white':style.outlineStyle!=='none'?style.outlineColor:selected?style.color:style.borderTopColor
    context.strokeRect(x+.5,y+.5,Math.max(0,width-1),Math.max(0,height-1))
  }
  for(const child of node.childNodes){
    if(child.nodeType===Node.ELEMENT_NODE)reportBoxes(context,child)
    if(child.nodeType!==Node.TEXT_NODE||!child.textContent.trim())continue
    const range=document.createRange()
    context.font=style.fontWeight+' '+style.fontSize+' '+style.fontFamily
    context.fillStyle=style.color
    context.textBaseline='middle'
    range.selectNodeContents(child)
    const boxes=range.getClientRects()
    if(boxes.length===1){
      const box=boxes[0]
      context.fillText(child.textContent.trim(),box.x,box.y+box.height/2,box.width)
    }else{
      let offset=0
      for(const char of child.textContent){
        range.setStart(child,offset)
        offset+=char.length
        range.setEnd(child,offset)
        const box=range.getBoundingClientRect()
        if(box.width)context.fillText(char,box.x,box.y+box.height/2,box.width)
      }
    }
  }
  context.restore()
}

function reportLegend(report,root){
  if(root.id==='measurementOutput'){
    const background=reportColor(el('measurementChart'))
    return [{label:tr('仿真','Simulation'),swatch:MINT,background,text:'#ffffff'},
      {label:el('measurementOrigin').innerText,swatch:ORANGE,background,text:'#ffffff'}]
  }
  const id={experiment:'legend',sweep:'key',audit:'barKey',cutoff:'cutLegend',loadingLab:'loadingLegend',
    dualLab:'dualLegend',noise:'noiseKey',sensitivity:'senseKey'}[report.section]
  if(!id)return []
  const box=root.querySelector('#'+id)
  if(!reportVisible(box))return []
  return Array.from(box.querySelectorAll('span'),node=>{
    const item=node.querySelector('i')
    const css=item?getComputedStyle(item):getComputedStyle(node,'::before')
    const swatch=css.backgroundColor.startsWith('rgb(')?css.backgroundColor:
      parseFloat(css.borderTopWidth)>0?css.borderTopColor:parseFloat(css.borderLeftWidth)>0?css.borderLeftColor:getComputedStyle(node).color
    return {label:node.innerText.trim(),background:reportColor(box),swatch,text:getComputedStyle(node).color}
  }).filter(item=>item.label)
}

function reportCanvas(report,root){
  const charts=report.grid?[el(report.grid)]:Array.from(root.querySelectorAll('svg')).filter(node=>
    !node.closest('button,#model')&&node.getBoundingClientRect().width>90)
  const panels=charts.filter(reportVisible).map(node=>{
    const rect=node.getBoundingClientRect()
    if(node.id==='atlasChart')rect.height+=26
    const scale=Math.min(1080/rect.width,700/rect.height)
    const caption=report.section==='observerLab'?node.previousElementSibling.innerText:''
    return {node,rect,scale,caption,width:rect.width*scale,height:rect.height*scale}
  }).filter(panel=>panel.width>0&&panel.height>0)
  if(!panels.length&&!(report.section==='discharge'&&reportVisible(el('rcEmpty'))))throw Error('No visible chart')
  const canvas=document.createElement('canvas')
  const ctx=canvas.getContext('2d')
  const width=1200
  const legend=reportLegend(report,root)
  const total=(legend.length?64:0)+panels.reduce((sum,p)=>sum+p.height+40+(p.caption?36:0),0)
  const factor=Math.min(2,6500/(total+460))
  canvas.width=Math.round(width*factor)
  canvas.height=Math.ceil((total+460)*factor)
  ctx.scale(factor,factor)
  const label=(s,x,y,size,color,bold=false)=>{
    ctx.fillStyle=color
    ctx.font=(bold?'650 ':'400 ')+size+'px system-ui, sans-serif'
    ctx.fillText(s,x,y,1080)
  }
  ctx.fillStyle='#ffffff'
  ctx.fillRect(0,0,width,total+460)
  ctx.fillStyle='#08766c'
  ctx.fillRect(0,0,width,10)
  label('PullInLab   /   '+report.number+'   /   '+report.section,60,58,24,'#006e67',true)
  label(report.title,60,121,39,'#122f3c',true)
  let y=153
  for(const {node,rect,scale,caption,width:w,height:h} of panels){
    if(caption){
      label(caption.replace(/\s+/g,'  '),60,y+24,21,'#173f50',true)
      y+=36
    }
    ctx.save()
    const x=(width-w)/2
    ctx.fillStyle=reportColor(node)
    ctx.fillRect(x-14,y,w+28,h+24)
    ctx.beginPath()
    ctx.rect(x-10,y+2,w+20,h+20)
    ctx.clip()
    ctx.translate(x,y+12)
    ctx.scale(scale,scale)
    ctx.translate(-rect.x,-rect.y)
    if(report.grid)reportBoxes(ctx,node)
    else for(const item of node.querySelectorAll('rect,circle,ellipse,line,path,polygon,polyline,text')){
      if(item.closest('defs,clipPath,pattern,mask,foreignObject'))continue
      reportShape(ctx,item)
    }
    ctx.restore()
    y+=h+40
  }
  if(legend.length){
    const cell=1080/legend.length
    ctx.fillStyle=legend[0].background
    ctx.fillRect(46,y-16,1108,55)
    for(const [index,item] of legend.entries()){
      const x=60+index*cell
      ctx.fillStyle=item.swatch
      ctx.fillRect(x,1+y,20,20)
      ctx.fillStyle=item.text
      ctx.font='600 21px system-ui, sans-serif'
      ctx.fillText(item.label,x+30,y+20,cell-44)
    }
    y+=64
  }
  const summary=report.values.slice(0,6)
  if(report.section==='sweep')summary.unshift(tr('横轴为电压占静态吸合电压的百分比，纵轴为阻尼比 ζ。','Horizontal axis · voltage as % of static pull-in. Vertical axis · damping ratio ζ.'))
  if(report.section==='design')summary.unshift(tr('阈值 1152–2176，步长 32 · 斜纹超过上限 · 白点为自动选择','Threshold 1152–2176, step 32 · hatched cells exceed the cap · dot marks the automatic choice'))
  if(report.measurement){
    const m=report.measurement
    summary.unshift(tr('时间 RMSE ','Time RMSE ')+measurementLabel(m.timeRmse)+' '+m.unit+' · '+
      tr('覆盖 ','Covered ')+measurementLabel(100*m.coverage)+'% · '+tr('间隔上限 ','Max gap ')+
      (m.maxGapUs===null?tr('不限','None'):measurementLabel(m.maxGapUs)+' µs'))
    summary.unshift(tr('波形对照','Trace comparison')+' · '+m.source+' · '+m.drive+' · '+m.matched+'/'+m.count+' · RMSE '+(m.rmse===null?'—':Number(m.rmse).toPrecision(5)+' '+m.unit))
  }
  for(let i=0;i<Math.min(summary.length,5);i++){
    const row=summary[i]
    const value=[...row].length>84?[...row].slice(0,83).join('')+'…':row
    label(value,60,y+33+i*42,26,i?'#284959':'#006e67',!i)
  }
  ctx.fillStyle='#e8f3f1'
  ctx.fillRect(0,y+242,width,65)
  label(report.format+'    ·    '+report.source+'    ·    '+report.time,60,y+284,21,'#345c63')
  return canvas
}

function reportCapture(overlay=false){
  const project=snapshotProject()
  if(overlay)project.section='experiment'
  const external=project.section==='experiment'&&typeof externalReportData==='function'?externalReportData():null
  const report=reportContext(project,external)
  const root=overlay?el('measurementOutput'):report.section==='experiment'?el('experiment').querySelector(':scope > .layout'):el(report.section)
  const key=labSections[SECTIONS.indexOf(report.section)][2]
  report.title=tr(...strings[key])
  if(overlay){
    report.title=tr('外部波形与仿真对照','External trace and simulation')
    report.source=tr('docs/measurement.md','docs/measurement.en.md')
    report.readings=['measurementOrigin','measurementSummary','measurementStats','measurementIntegral','measurementCoverage']
    report.settings={config:project.readout.config}
    report.scope+=' '+tr('图中包含输入波形。原始表格和文件名未写入。','The image shows the imported trace. The source table and filename are omitted.')
  }
  report.time=new Date().toISOString()
  const read=node=>node.innerText.trim().replace(/\s+/g,' ')
  const labels={
    clock:tr('游标时间','Cursor time'),gap:tr('剩余间隙','Remaining gap'),cap:tr('电容','Capacitance'),
    beamObservations:tr('电压读数 / V','Readings / V'),flexPercent:tr('跨中位移 / 气隙','Midpoint travel / gap'),
    designAxis:tr('阈值轴','Threshold axis'),enduranceLocal:tr('回放','Replay')
  }
  report.values=report.readings.map(el).filter(n=>root.contains(n)&&reportVisible(n)).map(n=>{
    const value=read(n)
    return value&&labels[n.id]?labels[n.id]+' · '+value:value
  }).filter(Boolean)
  report.tables=Array.from(root.querySelectorAll('table')).filter(reportVisible).map(table=>
    Array.from(table.rows).filter(reportVisible).map(row=>Array.from(row.cells,read))).filter(rows=>rows.length)
  if(report.grid){
    const named=Array.from(el(report.grid).querySelectorAll('button[title]'),node=>[node.title]).filter(row=>row[0])
    if(named.length)report.tables.push(named)
  }
  if(!report.values.length)throw Error('No section readings')
  const canvas=reportCanvas(report,root)
  const png=canvas.toDataURL('image/png')
  const html=reportDocument(report,png)
  return {report,canvas,png,html}
}

const reportDialog=document.createElement('dialog')
reportDialog.id='reportDialog'
reportDialog.setAttribute('aria-labelledby','reportTitle')
reportDialog.innerHTML='<button id="reportClose" class="dismiss" type="button">×</button><h2 id="reportTitle"></h2>'+
  '<p id="reportStatus" role="status"></p><img id="reportPreview" hidden><p id="reportScope"></p>'+
  '<div class="reportActions"><button id="reportPng" type="button"></button><button class="dark" id="reportHtml" type="button"></button></div>'
document.body.append(reportDialog)
el('reportClose').onclick=()=>reportDialog.close()
reportDialog.addEventListener('close',()=>{
  el('reportPreview').removeAttribute('src')
  for(const id of ['reportPng','reportHtml'])el(id).onclick=null
})
el('reportOpen').onclick=()=>openLabReport()
function openLabReport(overlay=false){
  if(currentSection==='experiment')pause()
  text('reportTitle',tr('导出当前实验','Export this section'))
  text('reportPng',tr('保存 PNG','Save PNG'))
  text('reportHtml',tr('保存 HTML 报告','Save HTML report'))
  el('reportClose').setAttribute('aria-label',tr('关闭','Close'))
  const preview=el('reportPreview')
  preview.hidden=true
  el('reportPng').disabled=el('reportHtml').disabled=true
  text('reportScope','')
  try{
    const {report,png,html,canvas}=reportCapture(overlay)
    const filename=overlay?'01-overlay':report.number+'-'+report.section
    preview.alt=report.title
    preview.src=png
    preview.hidden=false
    text('reportTitle',report.number+' · '+report.title)
    text('reportStatus',canvas.width+' × '+canvas.height+' px · '+tr('HTML 附本区读数、参数及来源，可离线阅读。','The offline HTML includes readings, settings and sources.'))
    text('reportScope',report.scope)
    el('reportPng').onclick=()=>canvas.toBlob(blob=>{
      if(blob)save(filename+'.png',blob,'image/png')
      else text('reportStatus',tr('PNG 编码失败。','PNG encoding failed.'))
    },'image/png')
    el('reportHtml').onclick=()=>save(filename+'.html',html,'text/html;charset=utf-8')
    el('reportPng').disabled=el('reportHtml').disabled=false
  }catch(error){
    text('reportStatus',tr('本区图表或读数尚未就绪。请关闭后等待数据加载，再重新打开报告。','The chart or readings are unavailable. Close this dialog and reopen after the section loads.'))
    console.warn('PullInLab report',error)
  }
  reportDialog.showModal()
}

const ORANGE='#ffac6b', MINT='#59e1cf', DIM='#a7c0cd'
function traceAt(run, us) {
  const pts=run.points
  if (us>=pts.at(-1).us) return pts.at(-1)
  let low=0, high=pts.length-1
  while(high-low>1) {
    const mid=(low+high)>>1
    if(pts[mid].us<=us) low=mid
    else high=mid
  }
  const a=pts[low], b=pts[high]
  return {us,u:a.u+(b.u-a.u)*(us-a.us)/(b.us-a.us)}
}

// The main plot uses paper colors. Other instruments use the light traces above
// on their dark acquisition panels, including exports of external waveforms.
function plot(result, view, detail) {
  const host=el('chart')
  const stepInk='#ae4023',rampInk='#204e75',labelInk='#3f535e'
  const w=Math.max(218,host.clientWidth),h=Math.max(175,host.clientHeight)
  const small=w<410
  const l=small?30:36,r=w-13,top=34,b=h-32
  const d=result.device, branch=view==='branch', adc=view==='sensor'
  const total=(detail?2:PERIODS)*d.periodUs
  const width=branch?1.25*d.vpi:total
  const peak=adc?Math.max(...[result.step,result.ramp].flatMap(run=>
    run.samples.filter(q=>q.us<=total+1e-8).map(q=>q.code/1024))):0
  const max=adc?Math.min(5,Math.max(2,Math.ceil(peak*1.04))):0.8
  const X=x=>l+x/width*(r-l), Y=y=>b-(b-top)*y/max
  const v=(n)=>n.toFixed(2)
  const s=[]
  function line(x,y,xe,ye,stroke,extra='') {
    s.push(`<line x1="${v(x)}" y1="${v(y)}" x2="${v(xe)}" y2="${v(ye)}" stroke="${stroke}" ${extra}/>`)
  }
  function label(x,y,text,align='start',color=labelInk,size=small?11.5:12.5) {
    s.push(`<text x="${v(x)}" y="${v(y)}" text-anchor="${align}" fill="${color}" font-size="${size}">${text}</text>`)
  }
  function path(coords,color,dash=false) {
    if(coords.length===0) return
    const body=coords.map(([x,y],i)=>(i?'L':'M')+v(X(x))+' '+v(Y(y))).join('')
    s.push(`<path d="${body}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" ${dash?'stroke-dasharray="6 4"':''}/>`)
  }
  function dot(x,y,color,radius=4) {
    s.push(`<circle cx="${v(X(x))}" cy="${v(Y(y))}" r="${radius}" stroke="${color}" stroke-width="2" fill="#ffffff"/>`)
  }
  const legend=[]
  function key(name,color,dash=false) {
    legend.push(`<span><i style="--swatch:${color}" class="${dash?'dash':''}"></i>${name}</span>`)
  }
  label(l,18,adc?tr('电容比  C / C₀','Ratio  C / C₀'):tr('位移  x / g  (%)','Travel  x / g  (%)'))
  label(r,18,branch?tr('偏置电压  (V)','Bias  (V)'):tr('时间  (µs)','Time  (µs)'),'end')
  const nx=branch?5:detail?4:small?4:6
  for(let i=0;i<=nx;i++){
    const x=width*i/nx
    line(X(x),top,X(x),b,i===0?'#85949a':'#e0e6e9')
    const precision=width<0.2?3:width<2?2:width<12?2:1
    label(X(x),b+19,String(+x.toFixed(precision)),i===nx?'end':i===0?'start':'middle')
  }
  for(let i=0,n=adc?max:4;i<=n;i++){
    const y=max*i/n
    line(l,Y(y),r,Y(y),i===0?'#85949a':'#e0e6e9')
    label(l-8,Y(y)+4,String(Math.round(adc?y:y*100)),'end')
  }
  if(branch) {
    const segment=(a,b)=>Array.from({length:161},(_,i)=>{
      const u=a+(b-a)*i/160
      return [d.vpi*Math.sqrt(27*u*(1-u)**2/4),u]
    })
    path(segment(0,1/3),rampInk)
    path(segment(1/3,STOP),stepInk,true)
    line(X(d.voltage),top,X(d.voltage),b,labelInk,'stroke-dasharray="3 4"')
    for (const root of result.roots) if(root.u<=STOP)
      dot(d.voltage,root.u,root.kind==='unstable'?stepInk:rampInk)
    dot(d.vpi,1/3,labelInk,3)
    label(X(d.vpi)+6,Y(1/3)-8,'Vπ','start',labelInk,12)
    key(tr('稳定','Stable'),rampInk)
    key(tr('不稳定','Unstable'),stepInk,true)
    key(tr('当前偏置','Bias'),labelInk,true)
  }else{
    const level=adc?TRIP_CODE/1024:1/3
    line(l,Y(level),r,Y(level),labelInk,'stroke-dasharray="4 5"')
    label(r-4,Y(level)-6,adc?'1.5 ×':'g / 3','end')
    for (const [name,color] of [['ramp',rampInk],['step',stepInk]]){
      const run=result[name]
      const pts=[]
      if(adc) {
        for(const item of run.samples){
          if(item.us>width+1e-8)break
          if (pts.length) pts.push([item.us,pts.at(-1)[1]])
          pts.push([item.us,item.code/1024])
        }
      } else {
        for(const p of run.points) {
          if(p.us>width+1e-8) break
          pts.push([p.us,p.u])
        }
      }
      path(pts,color)
      const event=adc?run.alarmUs:run.hitUs
      if(event!==null&&event<=width) {
        const y=adc?run.samples.find(q=>q.alarm).code/1024:STOP
        dot(event,y,color)
        const otherEvent=adc?result.step.alarmUs:result.step.hitUs
        const nearOther=name==='ramp' && otherEvent!==null && Math.abs(X(event)-X(otherEvent))<85
        if(!nearOther) {
          const left=X(event)<r-85
          label(X(event)+(left?8:-8),adc?Math.max(top+10,Y(y)-12):top+15,fmt(event,2)+' µs',left?'start':'end',color)
        }
      }
    }
    key(tr('阶跃','Step'),stepInk)
    key(tr('斜坡','Ramp'),rampInk)
    key(adc?tr('报警阈值','Trip level'):tr('静态临界位移','Static fold'),labelInk,true)
    s.push(`<g id="tracking"><line y1="${top}" y2="${b}" stroke="#1c2d35" stroke-width="1.2" stroke-dasharray="2 3"/><circle r="4.2" fill="white" stroke-width="1.8"/><circle r="4.6" stroke="white" stroke-width="1.6"/></g>`)
  }
  host.innerHTML=`<svg viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg" font-family="Consolas, Noto Sans SC, Microsoft YaHei, monospace">${s.join('')}</svg>`
  host.classList.toggle('linked',!branch)
  el('legend').innerHTML=legend.join('')
  const readings=[]
  if(!branch){
    for(const [index,span] of Array.from(el('legend').children).slice(0,2).entries()){
      const value=document.createElement('b')
      value.style.color=index===0?stepInk:rampInk
      readings.push(value)
      span.append(value)
    }
  }
  const [other,selected]=host.querySelectorAll('#tracking circle')
  return {
    toFraction: position => Math.min(1, Math.max(0,(position-l)/(r-l))) * total/(PERIODS*d.periodUs),
    cursor(us,drive) {
      if(branch) return
      const marker=el('tracking')
      const visible=us<=width+1e-9
      marker.setAttribute('visibility',visible?'visible':'hidden')
      marker.setAttribute('transform',`translate(${v(X(us))},0)`)
      for(const [i,name] of ['step','ramp'].entries()){
        const run=result[name],end=adc?run.samples.at(-1).us:run.points.at(-1).us
        const active=us<=end+1e-9
        const circle=name===drive?selected:other
        circle.setAttribute('visibility',visible&&active?'visible':'hidden')
        const sample=adc?run.samples.findLast(row=>row.us<=us+1e-10):null
        const y=adc?sample.code/1024:traceAt(run,us).u
        const ink=name==='step'?stepInk:rampInk
        circle.setAttribute(name===drive?'fill':'stroke',ink)
        circle.setAttribute('cy',Y(y))
        readings[i].textContent=active
          ?adc?String(sample.code)+tr(' 码',' code'):fmt(y*100)+'%'
          :tr('已结束','Ended')
      }
    }
  }
}

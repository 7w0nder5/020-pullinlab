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

function plot(result, view, detail) {
  const host=el('chart')
  const w=Math.max(218,host.clientWidth),h=Math.max(175,host.clientHeight)
  const small=w<410
  const l=small?30:36,r=w-13,top=32,b=h-32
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
  function label(x,y,text,align='start',color=DIM,size=11.5) {
    s.push(`<text x="${v(x)}" y="${v(y)}" text-anchor="${align}" fill="${color}" font-size="${size}">${text}</text>`)
  }
  function path(coords,color,dash=false) {
    if(coords.length===0) return
    const body=coords.map(([x,y],i)=>(i?'L':'M')+v(X(x))+' '+v(Y(y))).join('')
    s.push(`<path d="${body}" fill="none" stroke="${color}" stroke-width="2.35" stroke-linejoin="round" stroke-linecap="round" ${dash?'stroke-dasharray="5 5"':''}/>`)
  }
  function dot(x,y,color,radius=4) {
    s.push(`<circle cx="${v(X(x))}" cy="${v(Y(y))}" r="${radius}" stroke="${color}" stroke-width="2" fill="#0a202f"/>`)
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
    line(X(x),top,X(x),b,'#1e394a')
    const precision=width<0.2?3:width<2?2:width<12?2:1
    label(X(x),b+19,String(+x.toFixed(precision)),i===nx?'end':i===0?'start':'middle')
  }
  for(let i=0,n=adc?max:4;i<=n;i++){
    const y=max*i/n
    line(l,Y(y),r,Y(y),'#254051')
    label(l-8,Y(y)+4,String(Math.round(adc?y:y*100)),'end')
  }
  if(branch) {
    const segment=(a,b)=>Array.from({length:161},(_,i)=>{
      const u=a+(b-a)*i/160
      return [d.vpi*Math.sqrt(27*u*(1-u)**2/4),u]
    })
    path(segment(0,1/3),MINT)
    path(segment(1/3,STOP),ORANGE,true)
    line(X(d.voltage),top,X(d.voltage),b,DIM,'stroke-dasharray="3 4"')
    for (const root of result.roots) if(root.u<=STOP)
      dot(d.voltage,root.u,root.kind==='unstable'?ORANGE:MINT)
    dot(d.vpi,1/3,'#fff',3)
    label(X(d.vpi)+6,Y(1/3)-8,'Vπ','start','#f4fbff',12)
    key(tr('稳定','Stable'),MINT)
    key(tr('不稳定','Unstable'),ORANGE,true)
    key(tr('当前偏置','Bias'),DIM,true)
  }else{
    const level=adc?TRIP_CODE/1024:1/3
    line(l,Y(level),r,Y(level),DIM,'stroke-dasharray="4 5"')
    label(r-4,Y(level)-6,adc?'1.5 ×':'g / 3','end')
    for (const [name,color] of [['ramp',MINT],['step',ORANGE]]){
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
        const nearOther=name==='ramp' && Math.abs(X(event)-X(adc?result.step.alarmUs:result.step.hitUs))<85
        if(!nearOther) {
          const left=X(event)<r-85
          label(X(event)+(left?8:-8),adc?Math.max(top+10,Y(y)-12):top+15,fmt(event,2)+' µs',left?'start':'end',color)
        }
      }
    }
    key(tr('阶跃','Step'),ORANGE)
    key(tr('斜坡','Ramp'),MINT)
    key(adc?tr('报警阈值','Trip level'):tr('静态临界位移','Static fold'),DIM,true)
    s.push(`<g id="tracking"><line y1="${top}" y2="${b}" stroke="#d3ebf3" opacity="0.52"/><circle r="4.2" stroke="#0a202f" stroke-width="1.8"/></g>`)
  }
  host.innerHTML=`<svg viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg" font-family="Consolas,monospace">${s.join('')}</svg>`
  host.classList.toggle('linked',!branch)
  el('legend').innerHTML=legend.join('')
  return {
    toFraction: position => Math.min(1, Math.max(0,(position-l)/(r-l))) * total/(PERIODS*d.periodUs),
    cursor(us,drive) {
      if(branch) return
      const run=result[drive], marker=el('tracking')
      const end=adc?run.samples.at(-1).us:run.points.at(-1).us
      let y
      if(adc) y=run.samples.findLast(row=>row.us<=us+1e-10).code/1024
      else y=traceAt(run,us).u
      marker.setAttribute('visibility',us>width+1e-9?'hidden':'visible')
      marker.setAttribute('transform',`translate(${v(X(us))},0)`)
      const circle=marker.lastElementChild
      circle.setAttribute('visibility',us>width+1e-9||us>end+1e-9?'hidden':'visible')
      circle.setAttribute('fill',drive==='step'?ORANGE:MINT)
      circle.setAttribute('cy',Y(y))
    }
  }
}

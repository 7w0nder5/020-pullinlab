export const TUBE_DEFAULT=Object.freeze({order:'AB',index:0,cap:4083034000})
export const TUBE_COUNT=Object.freeze({AB:15,BA:11})
export const TUBE_EXAMPLES=Object.freeze({
  missed:TUBE_DEFAULT,
  reverse:{order:'BA',index:0,cap:4083424000},
  boundary:{order:'AB',index:0,cap:4083035365},
  limit:{order:'AB',index:0,cap:5000000000},
  largest:{order:'BA',index:2,cap:2783140000},
  close:{order:'AB',index:1,cap:4082404100}
})
export function tubeSettings(input){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==3||
      Object.keys(TUBE_DEFAULT).some(k=>!Object.hasOwn(input,k)))throw new TypeError('Invalid peak fields')
  const {order,index,cap}=input
  if(!['AB','BA'].includes(order)||!Number.isInteger(index)||index<0||index>=TUBE_COUNT[order]||
      !Number.isSafeInteger(cap)||cap<0||cap>8000000000)throw new RangeError('Invalid peak controls')
  return {order,index,cap}
}

// The controls resolve 0.1 of a stored speed unit. A limit equal to the
// upper endpoint satisfies a non-strict speed requirement.
function tubeVerdict(bounds,cap){
  if(bounds[1]*10<=cap)return 'within'
  if(bounds[0]*10>cap)return 'over'
  return 'boundary'
}

export function tubeSummary(run){
  let peak=[0,0],edges=[0,0],maxTravel=0
  const ticks=[]
  if(!run||run.ticks!==6144||run.steps.length!==6144||run.divisions!==65536||
    run.readings.length!==384||!['AB','BA'].includes(run.order))throw Error('Incomplete interval record')
  for(const [i,row] of run.steps.entries()){
    if(row.length!==11||!row.every(Number.isSafeInteger)||row[0]<0||row[0]>row[1]||
      row[2]<0||row[2]>row[3]||row[0]<row[2]||row[1]<row[3]||
      row[4]<0||row[4]>row[5]||row[5]>run.divisions||row[6]<1||
      row[7]<0||row[7]>row[9]||row[9]>row[10]||row[10]>row[8]||row[8]>=800000000000)
      throw Error('Invalid tick bounds '+i)
    for(let j=0;j<2;j++){
      peak[j]=Math.max(peak[j],row[j])
      edges[j]=Math.max(edges[j],row[j+2])
    }
    if(row[0]>row[3])ticks.push(i)
    maxTravel=Math.max(row[8],maxTravel)
  }
  const peakTicks=run.steps.flatMap((r,i)=>r[1]>=peak[0]?[i]:[])
  if(peakTicks.length!==1||!ticks.includes(peakTicks[0])||ticks.length!==TUBE_COUNT[run.order]||
      run.details.length!==ticks.length)throw Error('Unresolved peak count')
  const events=ticks.map((tick,i)=>{
    const {samples,tick:recorded}=run.details[i]
    const [a,b,c,d,from,to,visits]=run.steps[tick]
    if(tick!==recorded||samples.length!==129||samples.some(x=>x.length!==2||!x.every(Number.isSafeInteger)||
      x[0]<0||x[0]>x[1]||x[0]>b)||[0,1].some(j=>Math.max(samples[0][j],samples[128][j])!==run.steps[tick][j+2]))
      throw Error('Invalid substep data')
    return {index:i,tick,peak:[a,b],edges:[c,d],excess:[a-d,b-c],from,to,visits,samples}
  })
  for(const [i,entry] of run.readings.entries()){
    const short=i%2===(run.order==='AB'?0:1)
    const [tick,width,code,lo,hi]=entry
    if(entry.length!==5||!entry.every(Number.isSafeInteger)||tick!==32*Math.floor(i/2)+(i%2?31:width)||
      width!==(short?1:29)||code<0||code>8191||lo>hi||lo<(code-.5)*1e9||hi>=(code+.5)*1e9)
      throw Error('Invalid certified reading '+i)
  }
  return {order:run.order,peak,edges,maxTravel,events,peakIndex:ticks.indexOf(peakTicks[0]),peakTick:peakTicks[0]}
}
export function tubeStudy(summary,input=TUBE_DEFAULT){
  const settings=tubeSettings(input)
  const {order,index,cap}=settings
  const run=summary[order]
  if(!run||run.order!==order)throw Error('Missing interval order')
  const event=run.events[index]
  return {settings,event,peakTick:run.peakTick,peakIndex:run.peakIndex,count:run.events.length,
    local:{peak:tubeVerdict(event.peak,cap),edges:tubeVerdict(event.edges,cap)},
    global:{peak:tubeVerdict(run.peak,cap),edges:tubeVerdict(run.edges,cap)}}
}
export function tubeTicksCsv(run){
  const readings=new Map(run.readings.map(([t,...r])=>[t,r]))
  const lines=['order,tick_start,peak_low_1e12,peak_high_1e12,edge_max_low_1e12,edge_max_high_1e12,from_65536,to_65536,search_nodes,travel_low_1e12,travel_high_1e12,end_low_1e12,end_high_1e12,charge_ticks,code,raw_low_1e9,raw_high_1e9']
  for(const [i,row] of run.steps.entries())
    lines.push([run.order,i,...row,...(readings.get(i+1)??[null,null,null,null])].join(','))
  return lines.join('\n')+'\n'
}
export function tubeSamplesCsv(reading){
  const {event,settings}=reading
  const lines=['order,tick_start,offset_128,speed_low_1e12,speed_high_1e12,cap_1e13']
  for(const [j,row] of event.samples.entries())lines.push([settings.order,event.tick,j,...row,settings.cap].join(','))
  return lines.join('\n')+'\n'
}


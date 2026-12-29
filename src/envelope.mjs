import {DECODER_FIXED} from './decoder.mjs'
import {burstSettings,burstCase} from './burst.mjs'

export const ENVELOPE_DEFAULT=Object.freeze({speed:500,cell:100,substeps:2})
export const ENVELOPE_CHOICES=Object.freeze({
  speed:Object.freeze([0,100,200,300,400,500,600,800,1000,1500,2000,3000,4000,6000,8000,12000,16000]),
  cell:Object.freeze([800,400,200,100,50,25]),
  substeps:Object.freeze([1,2,4])
})
export function envelopeSettings(input){
  const fields=Object.keys(ENVELOPE_DEFAULT)
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==fields.length||
     fields.some(k=>!Object.hasOwn(input,k)||!ENVELOPE_CHOICES[k].includes(input[k])))
    throw new RangeError('Invalid motion envelope')
  return {speed:input.speed,cell:input.cell,substeps:input.substeps}
}


export const ENVELOPE_CASES=Object.freeze({
  ramp:{},tight:{speed:300},reverse:{preset:'reverse'},fine:{substeps:4,cell:25},
  fast:{preset:'step',speed:6000},
  split:{preset:'step',speed:16000,substeps:4,clock:{phase:2,index:8,shortError:-1,longError:1}}
})
export function envelopeCase(name){
  if(typeof name!=='string'||!Object.hasOwn(ENVELOPE_CASES,name))throw new RangeError('Unknown envelope example')
  const {preset='ramp',clock={},...controls}=ENVELOPE_CASES[name]
  const setup=burstCase(preset)
  return {...setup,burst:burstSettings({...setup.burst,...clock}),
    envelope:envelopeSettings({...ENVELOPE_DEFAULT,...controls})}
}

// Distance in parts per million of the initial gap. Each charge substep
// starts at an exact multiple of 25 ppm on the endpoint cone.
const ENV_UNIT=25,ENV_LIMIT=800000,ENV_SCALE=2**25
const envCeil=(n,d)=>Math.floor((n+d-1)/d)
const envKernels=new Map()
function envelopeKernel(substeps){
  if(envKernels.has(substeps))return envKernels.get(substeps)
  const n=ENV_LIMIT/ENV_UNIT+1,S=ENV_SCALE
  const arrays=Array.from({length:4},()=>new Int32Array(n))
  const [cLo,cHi,kLo,kHi]=arrays
  for(let j=0;j<n;j++){
    const a=1000000-ENV_UNIT*j,b=4000000+a,den=b*substeps
    cLo[j]=Math.floor(S*b/(4*a))
    cHi[j]=envCeil(S*b,4*a)
    // x = 1/(4 c substeps), 0 < x <= 1/5. Bound 1-exp(-x)
    // by the even and odd alternating partial sums at orders 8 and 9.
    let low=S,high=S,l=0,h=0
    for(let r=1;r<=9;r++){
      low=Math.floor(low*a/(r*den))
      high=envCeil(high*a,r*den)
      if(r%2){
        if(r<9)l+=low
        h+=high
      }else{
        l-=high
        h-=low
      }
    }
    kLo[j]=l
    kHi[j]=h
  }
  const result={cLo,cHi,kLo,kHi}
  envKernels.set(substeps,result)
  return result
}

// q(t+dt)=(1-k)q(t)+k*c. The interval calculation also covers a falling
// capacitance with q>c. All products and sums stay below 2^53.
function envelopeCharge(kernel,start,stride,count,upper){
  const {cLo,cHi,kLo,kHi}=kernel,S=ENV_SCALE,last=cLo.length-1
  const cap=upper?cHi:cLo
  let q=0
  for(let i=count;i>0;i--){
    const j=Math.max(0,Math.min(last,start+stride*i))
    const c=cap[j],k=(c>=q)===upper?kHi[j]:kLo[j]
    const total=(S-k)*q+k*c
    q=upper?envCeil(total,S):Math.floor(total/S)
  }
  return q
}

function envelopeCode(q,c,zero){
  // Divide by the zero-displacement voltage and round half up.
  const n=5376n*BigInt(ENV_SCALE)*BigInt(q)
  const d=BigInt(c+4*ENV_SCALE)*BigInt(zero)
  return Math.min(8191,Number((2n*n+d)/(2n*d)))
}

function envelopePulse(settings,kernel,width){
  const {cell,speed,substeps}=settings
  const stride=speed/(ENV_UNIT*substeps),count=width*substeps
  const n=ENV_LIMIT/cell,length=cell/ENV_UNIT
  const minimum=new Uint16Array(n),maximum=new Uint16Array(n)
  const zlo=envelopeCharge(kernel,0,0,count,false)
  const zhi=envelopeCharge(kernel,0,0,count,true)
  for(let i=0;i<n;i++){
    const a=i*length,b=a+length
    const low=envelopeCharge(kernel,a,-stride,count,false)
    const high=envelopeCharge(kernel,b,stride,count,true)
    minimum[i]=envelopeCode(low,kernel.cHi[b],zhi)
    maximum[i]=envelopeCode(high,kernel.cLo[a],zlo)
    if(minimum[i]>maximum[i])throw Error('Reversed charge bounds')
  }
  const cache=new Map()
  function support(observed){
    if(!Number.isInteger(observed)||observed<0||observed>8191)throw new RangeError('Invalid envelope reading')
    if(cache.has(observed))return cache.get(observed)
    const intervals=[]
    const low=observed-DECODER_FIXED.tolerance,high=observed+DECODER_FIXED.tolerance
    let begin=null
    for(let i=0;i<n;i++){
      if(maximum[i]>=low&&minimum[i]<=high)begin??=i
      else if(begin!==null){
        intervals.push(Object.freeze([begin*cell,i*cell]))
        begin=null
      }
    }
    if(begin!==null)intervals.push(Object.freeze([begin*cell,ENV_LIMIT]))
    cache.set(observed,Object.freeze(intervals))
    return intervals
  }
  return {width,minimum,maximum,support}
}

function envelopeExpand(ranges,amount){
  const out=[]
  for(const [low,high] of ranges){
    const a=Math.max(0,low-amount),b=Math.min(ENV_LIMIT,high+amount)
    const last=out.at(-1)
    if(last&&a<=last[1])last[1]=Math.max(last[1],b)
    else out.push([a,b])
  }
  return out
}

function envelopeIntersect(a,b){
  let i=0,j=0
  const out=[]
  while(i<a.length&&j<b.length){
    const lo=Math.max(a[i][0],b[j][0]),hi=Math.min(a[i][1],b[j][1])
    if(lo<=hi)out.push([lo,hi])
    if(a[i][1]<b[j][1])i++
    else j++
  }
  return out
}

export function prepareEnvelope(input=ENVELOPE_DEFAULT){
  const settings=envelopeSettings(input),kernel=envelopeKernel(settings.substeps)
  const {speed}=settings
  const short=envelopePulse(settings,kernel,DECODER_FIXED.firstTicks)
  const long=envelopePulse(settings,kernel,DECODER_FIXED.secondTicks)
  function decode(first,second,order){
    if(order!=='AB'&&order!=='BA')throw new RangeError('Invalid envelope order')
    const a=short.support(first),b=long.support(second)
    const [early,late,lag]=order==='AB'?[a,b,30]:[b,a,2]
    const expanded=envelopeExpand(early,lag*speed)
    return {first,second,order,lag,early,late,expanded,pair:envelopeIntersect(expanded,late)}
  }
  return {settings,short,long,decode}
}

function envelopeSize(ranges,u){
  const width=ranges.reduce((v,[a,b])=>v+b-a,0)
  const span=ranges.length?ranges.at(-1)[1]-ranges[0][0]:null
  const inside=ranges.some(([a,b])=>a<=u*1e6&&u*1e6<=b)
  return {ranges,width,span,state:!ranges.length?'reject':inside?'cover':'miss'}
}

// Forward and backward passes condition the outer intervals at each
// sample on all earlier and later measurements, respectively. No reset
// after a contradiction. Only the full pairs chosen in section 29 enter.
export function envelopeTrack(prepared,observations,order){
  if(!Array.isArray(observations)||!['AB','BA'].includes(order))throw new TypeError('Invalid envelope observations')
  const {speed}=prepared.settings
  const rows=observations.map(({first,second})=>prepared.decode(first,second,order))
  if(!rows.length)return rows
  const lag=rows[0].lag,between=32-lag
  let prior=[[0,ENV_LIMIT]]
  for(const row of rows){
    const early=envelopeIntersect(prior,row.early)
    row.forward=envelopeIntersect(envelopeExpand(early,lag*speed),row.late)
    prior=envelopeExpand(row.forward,between*speed)
  }
  let future=[[0,ENV_LIMIT]]
  for(let i=rows.length-1;i>=0;i--){
    const row=rows[i]
    row.smooth=envelopeIntersect(row.forward,future)
    const late=envelopeIntersect(row.late,future)
    const early=envelopeIntersect(row.early,envelopeExpand(late,lag*speed))
    future=envelopeExpand(early,between*speed)
  }
  return rows
}

export const ENVELOPE_PASSES=Object.freeze(['pair','forward','smooth'])
export function envelopeStudy(prepared,result){
  const {order}=burstSettings(result.settings)
  const track=envelopeTrack(prepared,result.frames.map(f=>f.decision),order)
  const {speed}=prepared.settings
  const totals={},diagnostics={maxObservedSpeed:0,outside:false,firstConflict:null}
  const points=result.run.points
  if(!points.length)throw new Error('Envelope diagnostics need a clock trace')
  const lastTick=result.frames.at(-1)?.tick??-1
  for(const p of points){
    if(p.tick>lastTick)break
    diagnostics.maxObservedSpeed=Math.max(diagnostics.maxObservedSpeed,Math.abs(p.v)*Math.PI*1e6/256)
    if(p.u<0||p.u>.8)diagnostics.outside=true
  }
  diagnostics.over=diagnostics.maxObservedSpeed>speed
  for(const k of ENVELOPE_PASSES)totals[k]={cover:0,reject:0,miss:0,maxSpan:null,widthSum:0}
  const rows=track.map((row,i)=>{
    const {index,u,tick,decision}=result.frames[i]
    const details={index,u,tick,decision,early:row.early,expanded:row.expanded,late:row.late}
    for(const key of ENVELOPE_PASSES){
      const stats=totals[key],bound=envelopeSize(row[key],u)
      stats[bound.state]++
      stats.widthSum+=bound.width
      if(bound.span!==null)stats.maxSpan=Math.max(stats.maxSpan??0,bound.span)
      if(key==='forward'&&!bound.ranges.length)diagnostics.firstConflict??=index
      details[key]=bound
    }
    return details
  })
  const selected=result.selected?rows[result.selected.index]:null
  return {settings:prepared.settings,clock:result.settings,rows,diagnostics,totals,selected}
}

export function envelopeCsv(study,result){
  const {speed,cell,substeps}=study.settings,{phase,order,shortError,longError}=study.clock
  const {drive,resolution,device:d,settings:m}=result.run
  const base=[drive,d.voltagePct,d.dampingMilli,d.riseCycles,d.gapUm,d.frequencyKHz,d.springNpm,d.areaUm2,
    m.areaPct,m.biasPct,resolution,order,phase,shortError,longError,speed,cell,substeps]
  const out=['drive,voltage_pct,damping_milli,rise_cycles,gap_um,frequency_kHz,spring_Npm,drive_area_um2,sense_area_pct,bias_pct,resolution,order,phase,offset_A,offset_B,speed_ppm_per_tick,cell_ppm,substeps,index,tick,short_code,long_code,truth_ppm,static_state,pass,state,span_ppm,width_ppm,component,lower_ppm,upper_ppm']
  for(const row of study.rows){
    const {index,tick,u,decision}=row
    const input=[...base,index,tick,decision.first,decision.second,u*1e6,decision.state]
    for(const key of ENVELOPE_PASSES){
      const {ranges,state,width,span}=row[key]
      const fields=[...input,key,state,span,width]
      if(!ranges.length)out.push([...fields,null,null,null].join(','))
      else for(const [i,[a,b]] of ranges.entries())out.push([...fields,i,a,b].join(','))
    }
  }
  return out.join('\n')+'\n'
}


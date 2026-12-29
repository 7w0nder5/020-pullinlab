import {DEFAULTS} from './lab.mjs'
import {prepareReadout} from './readout.mjs'
import {FRONTS} from './paired.mjs'
import {designCases,DESIGN_RESOLUTION} from './design.mjs'

export const RETENTIONS=Object.freeze([0,0.875,1])
export const NOISE_AMPLITUDES=Object.freeze([0,1,8,32,64])
export const NOISE_RULES=Object.freeze([[1504,1],[1504,4],[1536,4],[1696,1]].map(rule=>Object.freeze(rule)))
export const NOISE_LEAD=0.625
export const DEFAULT_NOISE=Object.freeze({rule:0,amplitude:64})

export function noiseSettings(input){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==2||
    !Object.hasOwn(input,'rule')||!Object.hasOwn(input,'amplitude')||
    !Number.isInteger(input.rule)||input.rule<0||input.rule>=NOISE_RULES.length||
    !NOISE_AMPLITUDES.includes(input.amplitude))throw new RangeError('Invalid noise settings')
  return {rule:input.rule,amplitude:input.amplitude}
}

export function noiseExample(study,rule){
  const {voltagePct,dampingMilli,amplitude,phase,drive}=study.examples[rule]
  const [,holdSamples]=NOISE_RULES[rule]
  return {noise:noiseSettings({rule,amplitude}),
    readout:{config:{...DEFAULTS,voltagePct,dampingMilli,holdSamples},phase,drive,front:FRONTS[3]}}
}

function checkNoiseInput(samples,threshold,n,amplitude,retention){
  if(!Number.isInteger(n)||n<1||n>16||!Number.isInteger(threshold)||threshold<1||threshold>8191||
    !Number.isInteger(amplitude)||amplitude<0||amplitude>255||
    !Number.isFinite(retention)||retention<0||retention>1)throw new RangeError('Invalid noise model')
  if(!Array.isArray(samples))throw new TypeError('Expected a clock sequence')
  let previous=-1
  for(const {us,code} of samples){
    if(!Number.isFinite(us)||us<0||us<=previous||!Number.isInteger(code)||code<0||code>8191)
      throw new RangeError('Invalid sample')
    previous=us
  }
}

// Two integer offsets belong to the same class if every clock gives the same
// comparator bit for both. A redraw lands in a class in proportion to its size.
// Keeping an offset keeps the class, so this reduction preserves first passage.
function errorClasses(samples,threshold,amplitude){
  const edges=new Set([-amplitude,amplitude+1])
  for(const {code} of samples){
    const boundary=threshold-code
    if(boundary>-amplitude && boundary<=amplitude)edges.add(boundary)
  }
  const sorted=[...edges].sort((a,b)=>a-b)
  return sorted.slice(0,-1).map((lo,i)=>({lo,weight:(sorted[i+1]-lo)/(2*amplitude+1)}))
}

// Before the first sample, draw uniformly on all integer offsets [-A,A].
// At each subsequent clock retain the offset with probability rho or redraw
// independently from the same uniform law. The alarm state is absorbing.
export function tripDistribution(samples,threshold,n,amplitude,retention){
  checkNoiseInput(samples,threshold,n,amplitude,retention)
  const groups=errorClasses(samples,threshold,amplitude)
  const first=new Float64Array(samples.length)
  const width=groups.length
  if(width===1){
    let streak=0
    for(let i=0;i<samples.length;i++){
      streak=samples[i].code>=threshold?streak+1:0
      if(streak===n){first[i]=1;return {first,silent:0,classes:1}}
    }
    return {first,silent:1,classes:1}
  }
  let state=new Float64Array(width*n),next=new Float64Array(width*n)
  const totals=new Float64Array(n)
  for(let g=0;g<width;g++)state[g*n]=groups[g].weight
  let silent=1
  for(let clock=0;clock<samples.length;clock++){
    const boundary=threshold-samples[clock].code
    next.fill(0)
    totals.fill(0)
    let fired=0
    for(let g=0;g<width;g++){
      const base=g*n, high=groups[g].lo>=boundary
      for(let k=0;k<n;k++){
        const mass=state[base+k]
        if(!mass)continue
        const j=high?k+1:0
        if(j===n)fired+=mass
        else{
          next[base+j]+=mass
          totals[j]+=mass
        }
      }
    }
    first[clock]=fired
    silent=0
    for(let k=0;k<n;k++)silent+=totals[k]
    if(silent===0)break
    if(retention!==1){
      for(let g=0;g<width;g++){
        const w=(1-retention)*groups[g].weight
        for(let k=0;k<n;k++){
          const j=g*n+k
          next[j]=retention*next[j]+w*totals[k]
        }
      }
    }
    const tmp=state
    state=next
    next=tmp
  }
  return {first,silent,classes:width}
}

export function noiseVerdict(samples,hitUs,threshold,n,amplitude,retention,leadUs){
  if((hitUs!==null && (!Number.isFinite(hitUs)||hitUs<=0||samples.at(-1)?.us>=hitUs)) ||
    !Number.isFinite(leadUs)||leadUs<0)throw new RangeError('Invalid deadline')
  const {first,silent,classes}=tripDistribution(samples,threshold,n,amplitude,retention)
  let trip=0,onTime=0,late=0,timeSum=0
  for(let i=0;i<first.length;i++){
    const mass=first[i]
    if(!mass)continue
    trip+=mass
    timeSum+=samples[i].us*mass
    if(hitUs!==null){
      if(hitUs-samples[i].us>=leadUs)onTime+=mass
      else late+=mass
    }
  }
  if(Math.abs(trip+silent-1)>1e-10)throw Error('First-trip probability is not conserved')
  return {first,classes,trip,silent,onTime,late,miss:hitUs===null?0:silent,falseAlarm:hitUs===null?trip:0,
    expectedTripUs:trip?timeSum/trip:null}
}

// Any error process in [-A,A] is bracketed by constant extremal offsets,
// because raising any individual code cannot delay the first trip.
export function noiseEnvelope(samples,threshold,n,amplitude){
  checkNoiseInput(samples,threshold,n,amplitude,1)
  function at(delta){
    let run=0
    for(let i=0;i<samples.length;i++){
      run=samples[i].code+delta>=threshold?run+1:0
      if(run===n)return i
    }
    return null
  }
  return {earliest:at(amplitude),latest:at(-amplitude)}
}

export function noiseCsv(samples,hitUs,threshold,n,amplitude,leadUs){
  const runs=RETENTIONS.map(r=>noiseVerdict(samples,hitUs,threshold,n,amplitude,r,leadUs))
  const rows=['threshold,holdSamples,amplitude_codes,lead_us,stop_us,retention,clock_zero_based,time_us,code,first_probability,cumulative_probability,silent_after_frame']
  for(const [j,r] of runs.entries()){
    let sum=0
    samples.forEach(({us,code},i)=>{
      sum+=r.first[i]
      rows.push([threshold,n,amplitude,leadUs,hitUs,RETENTIONS[j],i,us,code,r.first[i],sum,r.silent].join(','))
    })
  }
  return rows.join('\r\n')+'\r\n'
}

export function noiseStudy(){
  const rows=[]
  for(const [threshold,n] of NOISE_RULES)for(const amplitude of NOISE_AMPLITUDES)
    for(const retention of RETENTIONS)rows.push({threshold,n,amplitude,retention,
      onTime:0,late:0,miss:0,falseAlarm:0,ambiguous:0})
  let hits=0,clears=0
  const examples=NOISE_RULES.map(()=>null)
  for(const {voltagePct,dampingMilli,drive} of designCases('holdout')){
    const measure=prepareReadout({...DEFAULTS,voltagePct,dampingMilli},drive,DESIGN_RESOLUTION)
    const {phases,hitUs}=measure(FRONTS[3])
    for(const {samples,phase} of phases){
      if(hitUs===null)clears++
      else hits++
      let i=0
      for(const [rule,[threshold,n]] of NOISE_RULES.entries()){
        for(const amplitude of NOISE_AMPLITUDES){
          const bounds=noiseEnvelope(samples,threshold,n,amplitude)
          const values=[]
          for(const retention of RETENTIONS){
            const row=rows[i++]
            const r=noiseVerdict(samples,hitUs,threshold,n,amplitude,retention,NOISE_LEAD)
            for(const field of ['onTime','late','miss','falseAlarm'])row[field]+=r[field]
            if(bounds.earliest!==null && bounds.latest===null)row.ambiguous++
            values.push(hitUs===null?r.falseAlarm:r.onTime)
          }
          const spread=Math.abs(values[0]-values[2])
          if(!examples[rule] || spread>examples[rule].spread)
            examples[rule]={voltagePct,dampingMilli,drive,phase,amplitude,values,spread,hit:hitUs!==null}
        }
      }
    }
  }
  return {front:FRONTS[3],leadUs:NOISE_LEAD,hits,clears,rows,examples}
}

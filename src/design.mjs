import {DEFAULTS,TRIP_CODE} from './lab.mjs'
import {PHASES,prepareReadout} from './readout.mjs'
import {FRONTS} from './paired.mjs'

// Freeze both cohorts and the discrete search space before scoring any setting.
// Hold out entire damping levels so no phase of a training trace appears in evaluation.
export const DESIGN_DAMPING=Object.freeze({
  tuning:Object.freeze([0,10,25,50,100,200]),
  holdout:Object.freeze([5,17,37,75,150])
})
export const THRESHOLDS=Object.freeze(Array.from({length:33},(_,i)=>1152+32*i))
export const LEAD_US=Object.freeze([0,0.3125,0.625,1.25,2.5])
export const DESIGN_COUNT=16*THRESHOLDS.length
export const DESIGN_RESOLUTION=1024
export const DEFAULT_DESIGN=Object.freeze({profile:3,leadUs:0.625,capPct:5,index:null})

export function designSettings(value){
  if(!value || typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==4 ||
    !Object.keys(DEFAULT_DESIGN).every(k=>Object.hasOwn(value,k)))throw new TypeError('Invalid design settings')
  const {profile,leadUs,capPct,index}=value
  if(!Number.isInteger(profile)||profile<0||profile>=FRONTS.length||!LEAD_US.includes(leadUs)||
     !Number.isInteger(capPct)||capPct<0||capPct>100)throw new RangeError('Invalid design settings')
  if(index!==null)designAt(index)
  return {profile,leadUs,capPct,index}
}

export function designIndex(threshold,n) {
  const col=THRESHOLDS.indexOf(threshold)
  if(col<0 || !Number.isInteger(n) || n<1 || n>16) throw new RangeError('Invalid alarm design')
  return (n-1)*THRESHOLDS.length+col
}

export function designAt(index) {
  if(!Number.isInteger(index)||index<0||index>=DESIGN_COUNT)throw new RangeError('Invalid design index')
  return {threshold:THRESHOLDS[index%THRESHOLDS.length],n:1+Math.floor(index/THRESHOLDS.length)}
}

export function *designCases(group){
  if(!Object.hasOwn(DESIGN_DAMPING,group))throw new RangeError('Invalid design cohort')
  for(const dampingMilli of DESIGN_DAMPING[group])for(let voltagePct=80;voltagePct<=110;voltagePct++)
    for(const drive of ['step','ramp']) yield {dampingMilli,voltagePct,drive}
}

// The first clock completing a qualifying N-sample run is the first window
// whose minimum reaches threshold. At each N, newly reached thresholds form
// a contiguous interval. Fill each cell at most once, in chronological order.
export function designClocks(samples){
  const first=new Int16Array(DESIGN_COUNT).fill(-1)
  const next=new Uint8Array(16)
  const width=THRESHOLDS.length
  if(samples.length>32767)throw new RangeError('Too many sample clocks')
  let previous=-1
  for(let i=0;i<samples.length;i++){
    const {us,code}=samples[i]
    if(!Number.isInteger(code)||code<0||code>8191||!Number.isFinite(us)||us<=previous||us<0)
      throw new RangeError('Invalid design sample')
    previous=us
    let low=code
    for(let j=0;j<=i && j<16;j++){
      low=Math.min(low,samples[i-j].code)
      if(low<THRESHOLDS[0])break
      while(next[j]<width && THRESHOLDS[next[j]]<=low){
        first[j*width+next[j]]=i
        next[j]++
      }
    }
  }
  return first
}

function blankProfile(){
  const zero=()=>Array(DESIGN_COUNT).fill(0)
  return {falseAlarms:zero(),misses:zero(),late:LEAD_US.map(zero)}
}

export function designCohort(group){
  const profiles=FRONTS.map(blankProfile)
  let hits=0, clears=0
  for(const {dampingMilli,voltagePct,drive} of designCases(group)){
    const measure=prepareReadout({...DEFAULTS,dampingMilli,voltagePct},drive,DESIGN_RESOLUTION)
    for(const [idx,front] of FRONTS.entries()){
      const {hitUs,phases}=measure(front)
      if(idx===0){
        if(hitUs===null) clears+=PHASES
        else hits+=PHASES
      }
      const p=profiles[idx]
      for(const {samples} of phases){
        const clocks=designClocks(samples)
        for(let k=0;k<DESIGN_COUNT;k++){
          const j=clocks[k]
          if(hitUs===null){
            if(j>=0)p.falseAlarms[k]++
          }else if(j<0) p.misses[k]++
          else {
            const lead=hitUs-samples[j].us
            for(let b=LEAD_US.length-1;b>0 && LEAD_US[b]>lead;b--)p.late[b][k]++
          }
        }
      }
    }
  }
  return {dampingMilli:DESIGN_DAMPING[group],hits,clears,profiles}
}

export function designStudy(){
  return {defaults:DEFAULTS,fronts:FRONTS,thresholds:THRESHOLDS,leadUs:LEAD_US,
    phases:PHASES,resolution:DESIGN_RESOLUTION,tuning:designCohort('tuning'),holdout:designCohort('holdout')}
}

export function designScore(cohort,profile,leadUs,index){
  const limit=LEAD_US.indexOf(leadUs)
  if(limit<0||!Number.isInteger(profile)||profile<0||profile>=FRONTS.length)
    throw new RangeError('Invalid constraints')
  const {threshold,n}=designAt(index)
  const p=cohort.profiles[profile]
  const misses=p.misses[index],late=p.late[limit][index]
  return {index,threshold,n,falseAlarms:p.falseAlarms[index],misses,late,onTime:cohort.hits-misses-late}
}

// Bind the optimizer to one cohort. Evaluation is a separate call with the
// frozen index. Tie order: more timely trips, fewer false alarms, fewer
// outright misses, then smaller N and lower threshold.
export function selectDesign(tuning,profile,leadUs,capPct){
  if(!Number.isInteger(capPct)||capPct<0||capPct>100)throw new RangeError('Invalid false alarm cap')
  const feasible=[]
  for(let i=0;i<DESIGN_COUNT;i++){
    const s=designScore(tuning,profile,leadUs,i)
    if(100*s.falseAlarms<=capPct*tuning.clears)feasible.push(s)
  }
  feasible.sort((a,b)=>b.onTime-a.onTime||a.falseAlarms-b.falseAlarms||a.misses-b.misses||a.index-b.index)
  return {feasible:feasible.length,selected:feasible[0]??null}
}

export function designCsv(study,profile,leadUs,capPct){
  const {selected}=selectDesign(study.tuning,profile,leadUs,capPct)
  const front=FRONTS[profile]
  const rows=['parasiticPct,bandwidthRatio,lead_us,cap_pct,threshold,holdSamples,selected,cohort,stops,no_stops,false_alarms,misses,late,on_time']
  for(let i=0;i<DESIGN_COUNT;i++)for(const group of ['tuning','holdout']){
    const cohort=study[group]
    const s=designScore(cohort,profile,leadUs,i)
    rows.push([front.parasiticPct,front.bandwidthRatio,leadUs,capPct,s.threshold,s.n,
      +(i===selected?.index),group,cohort.hits,cohort.clears,s.falseAlarms,s.misses,s.late,s.onTime].join(','))
  }
  return rows.join('\r\n')+'\r\n'
}

export function designReplay(samples,hitUs,threshold=TRIP_CODE,n=4,leadUs=0){
  const clock=designClocks(samples)[designIndex(threshold,n)]
  const alarmUs=clock<0?null:samples[clock].us
  const warningUs=hitUs===null||clock<0?null:hitUs-alarmUs
  const verdict=hitUs===null?(clock<0?'quiet':'falseAlarm'):
    clock<0?'miss':warningUs<leadUs?'late':'onTime'
  return {clock,alarmUs,warningUs,verdict}
}

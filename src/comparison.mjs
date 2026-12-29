import {PHASES} from './readout.mjs'
import {NOISE_RULES} from './noise.mjs'
import {prepareCutoff} from './cutoff.mjs'
import {discharge} from './discharge.mjs'
import {populationCase,populationRecord,populationIndex,populationScores,phaseCount} from './population.mjs'

export const DEFAULT_COMPARISON=Object.freeze({id:9,phase:0,left:1,right:3,delay:32,load:16})

export function comparisonSettings(value){
  const fields=Object.keys(DEFAULT_COMPARISON)
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==fields.length||
    fields.some(k=>!Object.hasOwn(value,k)))throw new TypeError('Invalid rule comparison')
  const {id,phase,left,right,delay,load}=value
  populationCase(id)
  populationIndex(left,delay,load)
  populationIndex(right,delay,load)
  if(left===right||!Number.isInteger(phase)||phase<0||phase>=PHASES)
    throw new RangeError('Choose distinct rules and a valid phase')
  return {id,phase,left,right,delay,load}
}

export function comparisonPair(record,settings){
  const {left,right,delay,load}=comparisonSettings(settings)
  const L=populationIndex(left,delay,load),R=populationIndex(right,delay,load)
  const a=record[L.stop],b=record[R.stop]
  const leftOnly=(a&~b)>>>0,rightOnly=(~a&b)>>>0,both=(a&b)>>>0,neither=(~(a|b))>>>0
  const counts={both:phaseCount(both),neither:phaseCount(neither),leftOnly:phaseCount(leftOnly),rightOnly:phaseCount(rightOnly)}
  const phases=Array.from({length:PHASES},(_,i)=>{
    const flag=1<<i
    return leftOnly&flag?'leftOnly':rightOnly&flag?'rightOnly':both&flag?'both':'neither'
  })
  return {counts,phases,left:populationScores(record,left,delay,load),right:populationScores(record,right,delay,load)}
}

// The two policies read the same physical trace and the same ADC codes. Each
// has its own counter, actual switch time, and post-switch initial state.
export function prepareComparison(id){
  const {config,drive}=populationCase(id)
  const {motion,replay,series}=prepareCutoff(config,drive)
  const record=populationRecord(id)
  function compare(settings){
    const clean=comparisonSettings(settings)
    if(id!==clean.id)throw new Error('Mismatched population ID')
    const {left,right,phase,delay,load}=clean
    const samples=series.phases[phase].samples.map(({us,code})=>({us,code}))
    function evaluate(rule){
      const [threshold,n]=NOISE_RULES[rule]
      const trial=replay(phase,{rule,delay})
      const rc=load?discharge(motion,trial,{rcTicks:load,shuntPct:25}):null
      const hitUs=rc?rc.hitUs:trial.hitUs
      const applied=trial.cutUs!==null
      const peak=applied?(rc?rc.peak:trial.coastPeak):null
      const outcome=!applied?trial.outcome:motion.open.hitUs===null?
        (hitUs===null?'unneeded':'induced'):hitUs===null?'averted':load?'residualHit':'coastHit'
      const offsets=populationIndex(rule,delay,load)
      const has=k=>Boolean((record[k]>>>phase)&1)
      if(has(offsets.stop)!==(hitUs!==null)||has(offsets.cut)!==applied||has(offsets.alarm)!==(trial.alarmUs!==null))
        throw Error('Full and summary outcomes disagree')
      let count=0
      const streak=samples.map(({code})=>count=code>=threshold?Math.min(count+1,n):0)
      return {rule,n,threshold,alarmUs:trial.alarmUs,commandUs:trial.commandUs,cutUs:trial.cutUs,
        hitUs,idealHitUs:trial.hitUs,outcome,peak,streak}
    }
    return {settings:clean,config,drive,openHitUs:motion.open.hitUs,samples,
      left:evaluate(left),right:evaluate(right),paired:comparisonPair(record,clean)}
  }
  return {compare,record:record.slice()}
}

export function comparisonCsv(result){
  const {settings:{id,phase,delay,load},openHitUs,samples,left,right}=result
  const rows=['id,phase,delay_ticks,rc_ticks,open_stop_us,side,threshold,n,first_trip_us,cut_us,stop_us,outcome,clock,time_us,code,streak']
  for(const [side,policy] of [['A',left],['B',right]]){
    const {threshold,n,alarmUs,cutUs,hitUs,outcome,streak}=policy
    for(const [clock,{us,code}] of samples.entries()){
      rows.push([id,phase,delay,load,openHitUs,side,threshold,n,alarmUs,cutUs,hitUs,outcome,clock,us,code,streak[clock]]
        .map(v=>typeof v==='number'?Number(v.toFixed(9)):v).join(','))
    }
  }
  return rows.join('\r\n')+'\r\n'
}


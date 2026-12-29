import {PHASES} from './readout.mjs'
import {NOISE_RULES} from './noise.mjs'
import {prepareCutoff} from './cutoff.mjs'
import {discharge} from './discharge.mjs'
import {populationCase,populationIndex} from './population.mjs'

export const DEFAULT_SENSITIVITY=Object.freeze({id:23248,phase:14,rule:3,delay:32,load:16,clock:null})

export function sensitivitySettings(value){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==6||
    Object.keys(DEFAULT_SENSITIVITY).some(key=>!Object.hasOwn(value,key)))
    throw new TypeError('Invalid sensitivity settings')
  const {id,phase,rule,delay,load,clock}=value
  populationCase(id)
  populationIndex(rule,delay,load)
  if(!Number.isInteger(phase)||phase<0||phase>=PHASES||
     (clock!==null&&(!Number.isInteger(clock)||clock<0||clock>192)))
    throw new RangeError('Invalid phase or clock')
  return {id,phase,rule,delay,load,clock}
}

// A 13-bit comparator has only two classes. For any one clock, jumping to
// the nearest member of the opposite class covers every different reading
// that can change the trip. Compute all such first completions in linear time.
export function singleClockTrips(codes,threshold,n){
  if(!Array.isArray(codes)||!Number.isInteger(threshold)||threshold<1||threshold>8191||
    !Number.isInteger(n)||n<1||n>16)throw new RangeError('Invalid comparator')
  const len=codes.length
  const ahead=new Int32Array(len+1),suffix=new Int32Array(len+1).fill(-1)
  for(let i=len-1;i>=0;i--){
    if(!Number.isInteger(codes[i])||codes[i]<0||codes[i]>8191)throw new RangeError('Invalid ADC code')
    ahead[i]=codes[i]>=threshold?ahead[i+1]+1:0
    suffix[i]=ahead[i]>=n?i+n-1:suffix[i+1]
  }
  const original=suffix[0],changes=[]
  let before=0
  for(let i=0;i<len;i++){
    const code=codes[i]
    const high=code>=threshold
    const replacement=high?threshold-1:threshold
    let trip
    if(original>=0&&original<i)trip=original
    else if(!high&&before+1+ahead[i+1]>=n)trip=i+n-1-before
    else trip=suffix[i+1]
    changes.push({clock:i,code,replacement,delta:replacement-code,trip})
    before=high?before+1:0
  }
  return {original,changes}
}

export function classifySensitivity(original,changed){
  if(original.clock===changed.clock)return 'sameTrip'
  if(original.cutUs===changed.cutUs)return 'sameCut'
  if((original.hitUs===null)===(changed.hitUs===null))return 'sameStopFlag'
  return original.hitUs===null?'stopAdded':'stopRemoved'
}

export function prepareSensitivity(id){
  const {config,drive}=populationCase(id)
  const {motion,series}=prepareCutoff(config,drive)
  const cache=new Map()
  function inspect(input){
    const settings=sensitivitySettings(input)
    if(id!==settings.id)throw new RangeError('Mismatched sensitivity ID')
    const {phase,rule,delay,load,clock}=settings
    const samples=series.phases[phase].samples
    if(clock!==null&&clock>=samples.length)throw new RangeError('Clock outside trace')
    const [threshold,n]=NOISE_RULES[rule]
    const {original:baseline,changes}=singleClockTrips(samples.map(s=>s.code),threshold,n)
    function evaluate(j){
      const tick=j<0?null:j*PHASES+phase
      const trial=motion.evaluate(tick,delay)
      let hitUs=trial.hitUs
      if(load&&trial.cutUs!==null){
        const key=(tick+delay)+'/'+load
        if(!cache.has(key)){
          const {hitUs:stop}=discharge(motion,trial,{rcTicks:load,shuntPct:25},{summaryOnly:true})
          cache.set(key,stop)
        }
        hitUs=cache.get(key)
      }
      return {clock:j,alarmUs:trial.alarmUs,cutUs:trial.cutUs,hitUs}
    }
    const original=evaluate(baseline)
    let changedTrips=0,changedCuts=0,flips=0
    let critical=null,firstDifferent=null
    const rows=changes.map(item=>{
      const after=item.trip===baseline?original:evaluate(item.trip)
      const kind=classifySensitivity(original,after)
      const row={...item,us:samples[item.clock].us,after,kind}
      if(kind!=='sameTrip'){
        changedTrips++
        if(!firstDifferent||Math.abs(item.delta)<Math.abs(firstDifferent.delta))firstDifferent=row
      }
      if(original.cutUs!==after.cutUs)changedCuts++
      if(kind==='stopAdded'||kind==='stopRemoved'){
        flips++
        if(!critical||Math.abs(item.delta)<Math.abs(critical.delta))critical=row
      }
      return row
    })
    const selected=clock===null?(critical??firstDifferent??rows[0]):rows[clock]
    return {settings,config,drive,threshold,n,openHitUs:motion.open.hitUs,original,
      rows,selected,critical,changedTrips,changedCuts,flips}
  }
  return {inspect}
}

export function sensitivityCsv(run){
  const {id,phase,delay,load}=run.settings
  const {original,threshold,n}=run
  const rows=['id,phase,threshold,n,delay_ticks,rc_ticks,clock,time_us,code,replacement,delta,trip_us,new_trip_us,cut_us,new_cut_us,stop_us,new_stop_us,change']
  for(const {clock,us,code,replacement,delta,after,kind} of run.rows){
    rows.push([id,phase,threshold,n,delay,load,clock,us,code,replacement,delta,original.alarmUs,after.alarmUs,
      original.cutUs,after.cutUs,original.hitUs,after.hitUs,kind].map(x=>typeof x==='number'?Number(x.toFixed(9)):x).join(','))
  }
  return rows.join('\r\n')+'\r\n'
}


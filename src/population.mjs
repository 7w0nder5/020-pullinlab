import {DEFAULTS} from './lab.mjs'
import {PHASES} from './readout.mjs'
import {NOISE_RULES} from './noise.mjs'
import {prepareCutoff,cutoffAlarm} from './cutoff.mjs'
import {discharge} from './discharge.mjs'

// 32 voltages × 256 damping ratios × 32 rise times. IDs and bit ordering
// are also the interchange contract for independently generated records.
export const POPULATION_SIZE=262144
export const POP_DELAYS=Object.freeze([0,16,32,64])
export const POP_LOADS=Object.freeze([0,4,16,64])
export const POP_SCENARIOS=NOISE_RULES.length*POP_DELAYS.length*POP_LOADS.length
export const POP_WORDS=1+NOISE_RULES.length+NOISE_RULES.length*POP_DELAYS.length+POP_SCENARIOS

export function populationCase(id){
  if(!Number.isInteger(id)||id<0||id>=POPULATION_SIZE)throw new RangeError('Invalid population ID')
  const voltagePct=85+id%32
  const dampingMilli=(id>>5)&255
  const riseCycles=(id>>13)/4
  return {drive:riseCycles?'ramp':'step',config:{...DEFAULTS,voltagePct,dampingMilli,riseCycles}}
}

export function populationIndex(rule,delay,load){
  const di=POP_DELAYS.indexOf(delay),li=POP_LOADS.indexOf(load)
  if(!Number.isInteger(rule)||rule<0||rule>=NOISE_RULES.length||di<0||li<0)
    throw new RangeError('Unsupported population comparison')
  const k=rule*POP_DELAYS.length+di
  return {alarm:1+rule,cut:1+NOISE_RULES.length+k,
    stop:1+NOISE_RULES.length*(1+POP_DELAYS.length)+k*POP_LOADS.length+li}
}

const popOffsets=NOISE_RULES.map((_,r)=>POP_DELAYS.map(delay=>populationIndex(r,delay,0)))
const popLoads=POP_LOADS.slice(1).map(rcTicks=>({rcTicks,shuntPct:25}))
export function populationRecord(id,resolution=1024){
  const {config,drive}=populationCase(id)
  const {motion,series}=prepareCutoff(config,drive,resolution)
  const record=new Uint32Array(POP_WORDS)
  const hit=motion.open.hitUs!==null
  record[0]=Number(hit)
  // A specific switch instant defines the entire discharge problem. Different
  // filters on the same samples can request exactly the same action.
  const results=new Map()
  for(let phase=0;phase<PHASES;phase++){
    const flag=1<<phase
    for(let rule=0;rule<NOISE_RULES.length;rule++){
      const tick=cutoffAlarm(series,phase,rule)
      if(tick!==null)record[1+rule]|=flag
      for(let di=0;di<POP_DELAYS.length;di++){
        const {cut,stop}=popOffsets[rule][di]
        const instant=tick===null?null:tick+POP_DELAYS[di]
        if(instant===null||instant>=motion.positions.length){
          if(hit)for(let j=0;j<POP_LOADS.length;j++)record[stop+j]|=flag
          continue
        }
        record[cut]|=flag
        let mask=results.get(instant)
        if(mask===undefined){
          const trial=motion.evaluate(tick,POP_DELAYS[di])
          mask=Number(trial.hitUs!==null)
          for(let j=0;j<popLoads.length;j++){
            if(discharge(motion,trial,popLoads[j],{summaryOnly:true,resolution}).hitUs!==null)
              mask|=2<<j
          }
          results.set(instant,mask)
        }
        for(let j=0;j<POP_LOADS.length;j++)if(mask&(1<<j))record[stop+j]|=flag
      }
    }
  }
  return record
}

export function phaseCount(word){
  const v=word-((word>>>1)&0x55555555)
  const w=(v&0x33333333)+((v>>>2)&0x33333333)
  return ((((w+(w>>>4))&0x0f0f0f0f)*0x01010101)>>>24)
}

export function populationScores(record,rule,delay,load){
  if(!(record instanceof Uint32Array)||record.length!==POP_WORDS||record[0]>1)
    throw new TypeError('Invalid population record')
  const offsets=populationIndex(rule,delay,load)
  const alarm=record[offsets.alarm],cut=record[offsets.cut],stop=record[offsets.stop]
  if((cut&~alarm)!==0 || ((record[0]?~stop:stop)&~cut)!==0)throw Error('Inconsistent control masks')
  return {openHit:!!record[0],alarm:phaseCount(alarm),cut:phaseCount(cut),
    stopped:phaseCount(stop),after:phaseCount(stop&cut)}
}


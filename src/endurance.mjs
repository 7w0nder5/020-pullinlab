import {stressBlock,stressPacked,stressCommitted,stressSelections,STRESS_COVERAGE} from './stress.mjs'
import {WITNESS_INPUTS,WITNESS_OUTPUTS} from './witness.mjs'

export const ENDURANCE_RUNS=Object.freeze({control:Object.freeze([277966049,281842192]),main:Object.freeze([499589970,506214727,499058479,504947467,498421190,506223780])})
export const ENDURANCE_DEFAULT=Object.freeze({profile:'control',offset:2,tick:513})
export const ENDURANCE_EXAMPLES=Object.freeze({
  delay:ENDURANCE_DEFAULT,
  overflow:{profile:'control',offset:3,tick:258},
  index:{profile:'control',offset:4,tick:257},
  sixteen:{profile:'control',offset:5,tick:17},
  rearm:{profile:'control',offset:7,tick:513},
  newFrame:{profile:'control',offset:9,tick:601},
  last:{profile:'control',offset:563684383,tick:2047}
})
export function enduranceSettings(s){
  if(!s||typeof s!=='object'||Array.isArray(s)||Object.keys(s).length!==3||
    !Object.keys(ENDURANCE_DEFAULT).every(k=>Object.hasOwn(s,k)))throw new TypeError('Invalid endurance fields')
  const {profile,offset,tick}=s
  if(typeof profile!=='string'||!Object.hasOwn(ENDURANCE_RUNS,profile)||
    !stressCommitted(ENDURANCE_RUNS[profile],offset)||!Number.isInteger(tick)||tick<0||tick>=2048)
    throw new RangeError('Outside completed blocks')
  return {profile,offset,tick}
}

export function prepareEndurance(profile,log,wire){
  if(typeof profile!=='string'||!Object.hasOwn(ENDURANCE_RUNS,profile)||!Array.isArray(log)||
    !log.length||log.at(-1).event!=='complete')throw Error('Incomplete endurance run')
  const counts=ENDURANCE_RUNS[profile],threads=counts.length
  const minutes=log.map((r,i)=>{
    const prev=log[i-1],from=prev?.stats.cycles??0
    const duration=r.activeWallSeconds-(prev?.activeWallSeconds??0)
    if(r.profile!==profile||r.threads!==threads||r.threadBlocks.length!==threads||
       !r.threadBlocks.every((v,t)=>Number.isSafeInteger(v)&&v>(prev?.threadBlocks[t]??0)&&v<=counts[t])||
       r.stats.cycles!==r.threadBlocks.reduce((a,b)=>a+b,0)*2048||duration<=0)
      throw Error('Invalid minute '+(i+1))
    const resumed=!!prev&&r.processCpuSeconds<prev.processCpuSeconds
    const rate=(r.stats.cycles-from)/duration/1e6
    return {...r,minute:i+1,resumed,rate,increment:r.stats.cycles-from}
  })
  if(counts.some((n,t)=>n!==minutes.at(-1).threadBlocks[t]))throw Error('Wrong block totals')
  const selections=stressSelections(log)
  if(wire!==null&&(!(wire instanceof Uint8Array)||wire.length!==selections.length*6144))
    throw Error('Wrong RTL sample length')
  return {profile,minutes,selections,wire,counts}
}
export function enduranceOffset(run,minute,thread){
  if(!Number.isInteger(minute)||minute<1||minute>run.minutes.length||
    !Number.isInteger(thread)||thread<0||thread>=run.counts.length)throw Error('Invalid worker or minute')
  return (run.minutes[minute-1].threadBlocks[thread]-1)*run.counts.length+thread
}
export function enduranceBlock(run,offset){
  const {profile,minutes,counts,wire,selections}=run
  if(!stressCommitted(counts,offset))throw Error('Unfinished block')
  const block=stressBlock(profile,offset),slot=selections.indexOf(offset)
  const minute=minutes.find(r=>stressCommitted(r.threadBlocks,offset)).minute
  const thread=offset%counts.length,events=[]
  const matched=slot!==-1&&wire!==null
  const values=[]
  for(const [tick,r] of block.rows.entries()){
    const prev=block.rows[tick-1]
    if(r.reset||r.arm||r.first_trip||r.overflow!==prev?.overflow||r.cut_active!==prev?.cut_active)events.push(tick)
    if(matched){
      const i=slot*6144+tick*3
      const word=wire[i]+256*wire[i+1]+65536*wire[i+2]
      if(word!==Number(stressPacked(r)[1]))throw Error('RTL mismatch at block '+offset+' tick '+tick)
      values.push({run_length:word&31,alarm:(word>>5)&1,first_trip:(word>>6)&1,first_index:(word>>7)&255,
        overflow:(word>>15)&1,cut_active:(word>>16)&1})
    }
  }
  return {...block,run,minute,thread,events,slot,matched,values}
}
export function enduranceStudy(run,input,cache=null){
  const settings=enduranceSettings(input)
  const {profile,offset,tick}=settings
  if(profile!==run.profile)throw Error('Wrong endurance profile')
  const block=cache?.run===run&&cache.offset===offset?cache:enduranceBlock(run,offset)
  const row=block.rows[tick],rtl=block.values[tick]??null
  const counter=String(BigInt(block.origin)+BigInt(tick))
  return {settings,block,row,rtl,counter,minute:run.minutes[block.minute-1]}
}
export function enduranceTicksCsv(study){
  const {block}=study
  const fields=['profile','block','offset','tick','counter','thread','minute','reset','arm','valid','sample',
    'hold_minus_one','threshold','delay_ticks','activeN','activeThreshold','activeDelay','accepted','trigger','due',
    ...WITNESS_OUTPUTS,...WITNESS_OUTPUTS.map(k=>'rtl_'+k)]
  const lines=[fields.join(',')]
  for(const [tick,r] of block.rows.entries()){
    const evidence=block.values[tick]
    lines.push([block.profile,block.block,block.offset,tick,String(BigInt(block.origin)+BigInt(tick)),
      block.thread,block.minute,r.reset,r.arm,r.valid,r.sample,r.hold_minus_one,r.threshold,r.delay_ticks,
      r.activeN,r.activeThreshold,r.activeDelay,r.accepted,r.tripEdge===null?null:r.tripEdge-1,r.due===null?null:r.due-1,
      ...WITNESS_OUTPUTS.map(k=>r[k]),...WITNESS_OUTPUTS.map(k=>evidence?.[k]??null)].join(','))
  }
  return lines.join('\n')+'\n'
}
export function enduranceMinutesCsv(run){
  const lines=[['profile','minute','utc','active_seconds','process_cpu_seconds','resumed','blocks','cycles',
    'additional_cycles','million_cycles_per_second','input_digest','output_digest',
    ...run.counts.map((_,i)=>'thread_'+i),...STRESS_COVERAGE].join(',')]
  for(const r of run.minutes){
    const s=r.stats
    lines.push([run.profile,r.minute,r.utc,r.activeWallSeconds,r.processCpuSeconds,+r.resumed,s.blocks,s.cycles,
      r.increment,r.rate.toFixed(6),s.inputDigest,s.outputDigest,...r.threadBlocks,...STRESS_COVERAGE.map(k=>s.coverage[k])].join(','))
  }
  return lines.join('\n')+'\n'
}

export function endurancePreset(profile,name){
  if(typeof profile!=='string'||typeof name!=='string'||!Object.hasOwn(ENDURANCE_RUNS,profile)||!Object.hasOwn(ENDURANCE_EXAMPLES,name))
    throw Error('Unknown endurance run or example')
  const counts=ENDURANCE_RUNS[profile]
  const setup={...ENDURANCE_EXAMPLES[name],profile}
  if(name==='last')setup.offset=(counts[1]-1)*counts.length+1
  return enduranceSettings(setup)
}

// Both profiles have the same 16 scenario IDs, but distinct seeds, counters and workers.
// A difference across runs is not an error in either run's model comparison.
export function endurancePair(block,otherRun){
  if(!otherRun||block.profile===otherRun.profile)throw Error('Two different runs are required')
  if(!stressCommitted(otherRun.counts,block.offset))return null
  const other=enduranceBlock(otherRun,block.offset)
  const main=block.profile==='main'?block:other
  const control=block.profile==='control'?block:other
  const differences=Object.fromEntries(WITNESS_OUTPUTS.map(k=>[k,0]))
  const samples=[],changed=[]
  for(let i=0;i<2048;i++){
    const a=main.rows[i],b=control.rows[i]
    if(WITNESS_INPUTS.some(k=>a[k]!==b[k]))samples.push(i)
    let diff=false
    for(const k of WITNESS_OUTPUTS){
      if(a[k]!==b[k]){differences[k]++;diff=true}
    }
    if(diff)changed.push(i)
  }
  return {main,control,samples,changed,differences}
}
export function endurancePairCsv(pair){
  if(!pair)throw Error('The other run did not complete this block')
  const fields=[...WITNESS_INPUTS,'activeN','activeThreshold','activeDelay','accepted',...WITNESS_OUTPUTS]
  const columns=['counter','thread','minute','rtl_sample',...fields]
  const lines=[['offset','tick','input_diff','output_diff',
    ...columns.map(k=>'main_'+k),...columns.map(k=>'control_'+k)].join(',')]
  const values=(block,i)=>[String(BigInt(block.origin)+BigInt(i)),block.thread,block.minute,
    Number(block.matched),...fields.map(k=>block.rows[i][k])]
  const input=new Set(pair.samples),output=new Set(pair.changed)
  for(let i=0;i<2048;i++)lines.push([pair.main.offset,i,Number(input.has(i)),Number(output.has(i)),
    ...values(pair.main,i),...values(pair.control,i)].join(','))
  return lines.join('\n')+'\n'
}

// Navigate a single output independently of changes elsewhere in the word.
export function enduranceFieldDiff(pair,field){
  if(!pair||!WITNESS_OUTPUTS.includes(field))throw Error('Invalid comparison field')
  const ticks=[]
  for(let i=0;i<2048;i++)if(pair.main.rows[i][field]!==pair.control.rows[i][field])ticks.push(i)
  return ticks
}
export function enduranceDelta(pair,tick){
  if(!pair||!Number.isInteger(tick)||tick<0||tick>=2048)throw Error('Invalid comparison tick')
  const a=pair.main.rows[tick],b=pair.control.rows[tick]
  const byPin=fields=>fields.filter(k=>a[k]!==b[k])
  return {inputs:byPin(WITNESS_INPUTS),outputs:byPin(WITNESS_OUTPUTS),
    prev:pair.changed.findLast(t=>t<tick)??null,next:pair.changed.find(t=>t>tick)??null}
}

// Count the intersection of two finite sets of worker progressions.
// A six-thread lane i contains precisely the offsets i + 6k. In the
// two-thread run these are worker i%2, with local index floor(i/2) + 3k.
export function enduranceCoverage(main,control){
  if(main?.profile!=='main'||control?.profile!=='control'||main.counts.length!==6||control.counts.length!==2)
    throw Error('Expected six main and two control workers')
  const lanes=main.counts.map((n,i)=>{
    const remaining=control.counts[i%2]-Math.floor(i/2)
    return Math.min(n,Math.max(0,Math.ceil(remaining/3)))
  })
  const shared=lanes.reduce((sum,n)=>sum+n,0)
  const selected=run=>{
    if(!run.wire)return new Set()
    if(run.wire.length!==run.selections.length*2048*3)throw Error('Incomplete RTL trace')
    return new Set(run.selections.filter(offset=>stressCommitted(lanes,offset)))
  }
  const a=selected(main),b=selected(control)
  let both=0
  for(const x of a)if(b.has(x))both++
  const mainOnly=a.size-both,controlOnly=b.size-both
  return {shared,lanes,both,mainOnly,controlOnly,neither:shared-both-mainOnly-controlOnly}
}

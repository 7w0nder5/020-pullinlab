import { DEFAULTS, SAMPLE_RATE, TRIP_CODE } from './lab.mjs'
import { IDEAL, PHASES, prepareReadout } from './readout.mjs'

// Order encodes two factors: bit 0 = fixed capacitance, bit 1 = low pass.
export const FRONTS = Object.freeze([IDEAL,
  Object.freeze({parasiticPct:25, bandwidthRatio:0}),
  Object.freeze({parasiticPct:0, bandwidthRatio:1}),
  Object.freeze({parasiticPct:25, bandwidthRatio:1})
])

// Only a run longer than all preceding runs can supply a new first trip.
// Store its zero-based first clock and length, capped at N=16.
export function recordRuns(samples) {
  const runs=[]
  let high=0, best=0
  for(let i=0;i<=samples.length;i++) {
    if(i<samples.length && samples[i].code>=TRIP_CODE) {
      high++
    } else {
      if(high>best) {
        best=Math.min(16,high)
        runs.push(i-high,best)
        if(best===16) break
      }
      high=0
    }
  }
  return runs
}

export function pairedStudy(grid) {
  const traces=[]
  for(const {voltagePct,dampingMilli} of grid.rows) for(const drive of ['step','ramp']) {
    const measure=prepareReadout({...DEFAULTS,voltagePct,dampingMilli},drive)
    const profiles=FRONTS.map(front=>measure(front))
    const hitUs=profiles[0].hitUs
    // Run-length encode identical adjacent phase ranges within a front end.
    const ranges=profiles.map(({phases})=>{
      const groups=[]
      let last=null
      for(const p of phases) {
        const runs=recordRuns(p.samples)
        if(!last || last.length!==runs.length || runs.some((x,i)=>x!==last[i])) {
          groups.push([p.phase,...runs])
          last=runs
        }
      }
      return groups
    })
    traces.push({voltagePct,dampingMilli,drive,hitUs,ranges})
  }
  return {defaults:DEFAULTS,fronts:FRONTS,phases:PHASES,traces}
}

function firstTrip(group,phase,n,period) {
  for(let i=1;i<group.length;i+=2)
    if(group[i+1]>=n) return (group[i]+n-1+phase/PHASES)/SAMPLE_RATE*period
  return null
}

export function *pairedRows(study,n) {
  if(!Number.isInteger(n)||n<1||n>16) throw new RangeError('Invalid holdSamples')
  const period=1000/study.defaults.frequencyKHz
  for(const trace of study.traces) {
    const cursors=FRONTS.map(()=>0)
    for(let phase=0;phase<PHASES;phase++) {
      const times=trace.ranges.map((groups,i)=>{
        if(groups[cursors[i]+1]?.[0]===phase) cursors[i]++
        return firstTrip(groups[cursors[i]],phase,n,period)
      })
      yield {trace,phase,times}
    }
  }
}

export function pairedSetup(study,row,n,index) {
  const {trace:{voltagePct,dampingMilli,drive},phase}=row
  if(!Number.isInteger(index)||index<0||index>=FRONTS.length) throw new RangeError('Invalid profile')
  return {config:{...study.defaults,voltagePct,dampingMilli,holdSamples:n},
    front:{...study.fronts[index]},drive,phase}
}

export function pairChange(row,index) {
  const hit=row.trace.hitUs!==null
  const base=row.times[0], trial=row.times[index]
  if(base===null && trial!==null) return hit?'rescued':'newFalse'
  if(base!==null && trial===null) return hit?'newMiss':'suppressed'
  if(hit && trial!==null && trial!==base) return trial>base?'later':'earlier'
  return 'same'
}

export function pairedAudit(study,n) {
  const stats=FRONTS.map(()=>({misses:0,falseAlarms:0,newMiss:0,rescued:0,
    newFalse:0,suppressed:0,later:0,earlier:0,same:0,sharedHits:0,delayUs:0}))
  let hits=0, clears=0
  for(const row of pairedRows(study,n)) {
    const hit=row.trace.hitUs!==null
    if(hit) hits++
    else clears++
    row.times.forEach((t,i)=>{
      const s=stats[i]
      if(hit && t===null) s.misses++
      if(!hit && t!==null) s.falseAlarms++
      s[pairChange(row,i)]++
      if(hit && t!==null && row.times[0]!==null) {
        s.sharedHits++
        s.delayUs+=t-row.times[0]
      }
    })
  }
  for(const s of stats) {
    s.meanDelayUs=s.sharedHits?s.delayUs/s.sharedHits:null
    delete s.delayUs
  }
  return {n,hits,clears,stats}
}

export function pairedCsv(study,n) {
  const labels=['ideal','cp','pole','both']
  const rows=[['voltagePct','dampingMilli','drive','phase_32','holdSamples','stop_us',
    ...labels.flatMap(k=>[k+'_alarm_us',k+'_lead_us',k+'_change'])].join(',')]
  for(const row of pairedRows(study,n)) {
    const {trace:{voltagePct,dampingMilli,drive,hitUs},phase,times}=row
    rows.push([voltagePct,dampingMilli,drive,phase,n,hitUs,
      ...times.flatMap((t,i)=>[t,t===null||hitUs===null?null:hitUs-t,pairChange(row,i)])].join(','))
  }
  return rows.join('\r\n')+'\r\n'
}

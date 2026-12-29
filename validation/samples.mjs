import {readFileSync} from 'node:fs'
import {simulate,replayCodes} from '../src/lab.mjs'
import {readout} from '../src/readout.mjs'
if (process.argv.length>3 || (process.argv.length===3 && process.argv[2]!=='--readout'))
  throw Error('Usage: node validation/samples.mjs [--readout]')
if (process.argv[2]==='--readout') {
  const reference=JSON.parse(readFileSync(new URL('readout.json',import.meta.url),'utf8'))
  for (const {config,drive,front,firstAlarmIndices} of reference.rows) {
    const {phases}=readout(config,drive,front)
    for (const {phase,samples} of phases) {
      const index=samples.findIndex(p=>p.alarm)
      if ((index===-1?null:index)!==firstAlarmIndices[phase]) throw Error('Reference trip differs')
      console.log(JSON.stringify({hold:config.holdSamples,samples:samples.map(p=>[p.code,p.count,+p.alarm])}))
    }
  }
} else {
  const sweep=JSON.parse(readFileSync(new URL('study.json',import.meta.url),'utf8'))
  for (const row of sweep.rows) {
    const {dampingMilli,voltagePct}=row
    const config={...sweep.defaults,dampingMilli,voltagePct}
    for(const drive of ['step','ramp']){
      const sim=simulate(config,drive)
      for(const key of ['AlarmUs','HitUs']) {
        const now=key==='AlarmUs'?sim.alarmUs:sim.hitUs
        const then=row[drive+key]
        if ((now===null)!==(then===null) || Math.abs(now-then)>1e-8) throw Error('Stale study')
      }
      if (sim.longest !== row[drive+'Longest']) throw Error('Stale longest streak')
      for(let hold=1;hold<=16;hold++){
        const verdict = replayCodes(sim.samples,hold)
        if((verdict.alarmUs!==null)!==(sim.longest>=hold)) throw Error('Trip decision')
        console.log(JSON.stringify({hold,
          samples:verdict.samples.map(r=>[r.code,r.count,Number(r.alarm)])}))
      }
    }
  }
}

import {readFileSync} from 'node:fs'
import {simulate,replayCodes} from '../src/lab.mjs'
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

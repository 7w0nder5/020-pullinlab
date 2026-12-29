import {DEFAULTS} from '../src/lab.mjs'
import {prepareCutoff,cutoffAlarm,CUT_RATE} from '../src/cutoff.mjs'
import {NOISE_RULES} from '../src/noise.mjs'

const cases=[
  {label:'inertia-delay-0',voltagePct:98,dampingMilli:5,drive:'step',phase:3,rule:0,delay:0},
  {label:'inertia-delay-32',voltagePct:98,dampingMilli:5,drive:'step',phase:3,rule:0,delay:32},
  {label:'inertia-delay-64',voltagePct:98,dampingMilli:5,drive:'step',phase:3,rule:0,delay:64},
  {label:'missed-trip',voltagePct:95,dampingMilli:5,drive:'step',phase:17,rule:1,delay:32},
  {label:'quiet-no-stop',voltagePct:80,dampingMilli:5,drive:'step',phase:0,rule:0,delay:32},
  {label:'long-delay',voltagePct:98,dampingMilli:5,drive:'step',phase:3,rule:0,delay:256}
]

for(const item of cases){
  const config={...DEFAULTS,voltagePct:item.voltagePct,dampingMilli:item.dampingMilli}
  const prepared=prepareCutoff(config,item.drive)
  const samples=prepared.series.phases[item.phase].samples.map(({code})=>code)
  const alarmTick=cutoffAlarm(prepared.series,item.phase,item.rule)
  const trial=prepared.replay(item.phase,{rule:item.rule,delay:item.delay})
  const [threshold,n]=NOISE_RULES[item.rule]
  const periodUs=prepared.motion.d.periodUs
  const cutTick=trial.cutUs===null?null:Math.round(trial.cutUs/periodUs*CUT_RATE)
  process.stdout.write(JSON.stringify({...item,threshold,n,periodUs,alarmTick,cutTick,
    observationTicks:prepared.motion.positions.length,
    outcome:trial.outcome,openHitUs:prepared.motion.open.hitUs,samples})+'\n')
}

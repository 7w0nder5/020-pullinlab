import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {parseArgs} from 'node:util'
import {DEFAULTS} from '../src/lab.mjs'
import {FRONTS} from '../src/paired.mjs'
import {NOISE_RULES} from '../src/noise.mjs'
import {CUT_OUTCOMES,CUT_DELAYS,cutoffStudy,prepareCutoff,cutoffCsv} from '../src/cutoff.mjs'

const {values:v}=parseArgs({options:{
  check:{type:'boolean'},refine:{type:'boolean'},rule:{type:'string'},delay:{type:'string'},
  example:{type:'string'},csv:{type:'boolean'}
}})
const archive=()=>JSON.parse(readFileSync(new URL('../validation/cutoff.json',import.meta.url)))
if(v.example!==undefined){
  const rule=Number(v.rule),delay=Number(v.delay)
  if(v.check||v.refine||String(rule)!==v.rule||!Number.isInteger(rule)||rule<0||rule>=NOISE_RULES.length||
    String(delay)!==v.delay||!CUT_DELAYS.includes(delay)||!CUT_OUTCOMES.includes(v.example))
    throw Error('Use --rule 0..3 --delay TICKS --example OUTCOME [--csv]')
  const row=archive().rows[rule][CUT_DELAYS.indexOf(delay)]
  const source=row.examples[v.example]
  if(!source)throw Error('No such outcome for this rule and delay')
  const {dampingMilli,voltagePct,drive,phase}=source
  const config={...DEFAULTS,voltagePct,dampingMilli,holdSamples:row.n}
  const {motion,replay}=prepareCutoff(config,drive)
  const trial=replay(phase,{rule,delay})
  assert.equal(trial.outcome,v.example)
  if(v.csv)process.stdout.write(cutoffCsv(motion,trial))
  else console.log(JSON.stringify({config,drive,phase,front:FRONTS[3],threshold:row.threshold,delay,
    openStopUs:motion.open.hitUs,trial},null,2))
}else if(v.csv||v.rule!==undefined||v.delay!==undefined)throw Error('Choose an example to replay')
else if(v.check||v.refine){
  const original=archive()
  if(v.check)assert.deepEqual(cutoffStudy(),original)
  if(v.refine){
    assert.deepEqual(cutoffStudy('holdout',2048),original)
    console.log('2048-step results match all outcome counts and first examples')
  }
  console.table(original.rows[0].map(({examples,...totals})=>totals))
}else process.stdout.write(JSON.stringify(cutoffStudy())+'\n')

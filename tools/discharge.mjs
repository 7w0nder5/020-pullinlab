import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {parseArgs} from 'node:util'
import assert from 'node:assert/strict'
import {DEFAULTS} from '../src/lab.mjs'
import {prepareCutoff} from '../src/cutoff.mjs'
import {discharge,dischargeCsv,dischargeSettings,dischargeStudy,RC_TICKS,SHUNT_PCT} from '../src/discharge.mjs'

const {values:v}=parseArgs({options:{
  check:{type:'boolean'},refine:{type:'boolean'},example:{type:'string'},
  rc:{type:'string'},shunt:{type:'string'},csv:{type:'boolean'}
}})
const archive=()=>JSON.parse(readFileSync(new URL('../validation/discharge.json',import.meta.url)))
if(v.example!==undefined){
  const rcTicks=Number(v.rc),shuntPct=Number(v.shunt)
  if(v.check||v.refine||!['stillAvoided','lost','recovered','bothHit','clearHit','clearSafe'].includes(v.example)||
     String(rcTicks)!==v.rc||String(shuntPct)!==v.shunt)
    throw Error('Use --example OUTCOME --rc TICKS --shunt PERCENT [--csv]')
  const settings=dischargeSettings({rcTicks,shuntPct})
  const {rows,rule,delay}=archive()
  const source=rows[SHUNT_PCT.indexOf(shuntPct)][RC_TICKS.indexOf(rcTicks)].examples[v.example]
  if(!source)throw Error('No such example for these settings')
  const {dampingMilli,voltagePct,phase,drive}=source
  const {motion,replay}=prepareCutoff({...DEFAULTS,dampingMilli,voltagePct,holdSamples:1},drive)
  const trial=replay(phase,{rule,delay})
  const {points,...summary}=discharge(motion,trial,settings)
  if(v.csv)process.stdout.write(dischargeCsv(motion,trial,settings))
  else console.log(JSON.stringify({source,rule,delay,settings,openStopUs:motion.open.hitUs,trial,
    ...summary,first:points[0],last:points.at(-1)},null,2))
}else if(v.csv||v.rc!==undefined||v.shunt!==undefined)throw Error('Choose an example to replay')
else if(v.check||v.refine){
  const study=archive()
  const run=resolution=>{
    const flags=[]
    const recomputed=dischargeStudy(resolution,hit=>flags.push(Number(hit)))
    assert.deepEqual(recomputed,study)
    assert.equal(flags.length,study.cuts*RC_TICKS.length*SHUNT_PCT.length)
    const digest=createHash('sha256').update(Buffer.from(flags)).digest('hex')
    console.log(resolution,flags.length,digest)
    return digest
  }
  const normal=run(1024)
  if(v.refine)assert.equal(run(2048),normal)
  console.table(study.rows.flat().map(({examples,...row})=>row))
}else process.stdout.write(JSON.stringify(dischargeStudy())+'\n')


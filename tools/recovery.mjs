import {parseArgs} from 'node:util'
import {readFileSync} from 'node:fs'
import {supplyCase} from '../src/supply.mjs'
import {recoveryTimeline,recoverySchedule,recoveryCsv,recoveryPolicyCsv} from '../src/recovery.mjs'

function main(){
  const {values:v}=parseArgs({options:{case:{type:'string'},config:{type:'string'},
    cuts:{type:'boolean'},policies:{type:'boolean'}}})
  if((v.case===undefined)===(v.config===undefined)||v.cuts&&v.policies)
    throw Error('Usage: node tools/recovery.mjs (--case residual|safe|returnFlow|slow | --config FILE) [--cuts|--policies]')
  const input=v.config===undefined?supplyCase(v.case):JSON.parse(readFileSync(v.config,'utf8').replace(/^\uFEFF/,''))
  if(!input||typeof input!=='object'||Object.keys(input).length!==3||
    !['config','drive','supply'].every(k=>Object.hasOwn(input,k)))throw Error('Expected config, drive and supply')
  const {config,drive,supply}=input
  const line=recoveryTimeline(config,drive,supply)
  if(v.cuts)process.stdout.write(recoveryCsv(line))
  else if(v.policies)process.stdout.write(recoveryPolicyCsv(line))
  else{
    const {sourceTicks,drainTicks,shuntPct}=line.run.settings
    const rules=recoverySchedule(line).map(({rows,...s})=>({...s,
      limitingPhases:rows.filter(r=>r.prefix===s.prefix).map(r=>r.phase),
      phases:rows.map(r=>[r.tripTick,r.prefix,r.lastClear])}))
    console.log(JSON.stringify({config,drive,sourceTicks,drainTicks,shuntPct,
      counts:line.counts,intervals:line.intervals,openHitUs:line.run.hitUs,
      columns:['tripTick','prefix','lastClear'],rules},null,2))
  }
}
try{main()}catch(error){console.error(error.message);process.exitCode=2}

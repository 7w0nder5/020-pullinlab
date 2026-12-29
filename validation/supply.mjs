import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {gunzipSync} from 'node:zlib'
import {simulateSupply} from '../src/supply.mjs'

const read=path=>readFileSync(new URL(path,import.meta.url))
const digest=data=>createHash('sha256').update(data).digest('hex')
const components=['u','v','terminal','charge','sensed','work','driveHeat','drainHeat','loss']
function vector(r,p){
  const {vpi,c0fF}=r.device
  return [p.u,p.v,p.terminalV/vpi,p.chargeFc/(vpi*c0fF),p.sensed,p.work,p.driveHeat,p.drainHeat,p.loss]
}
export function verifySupply(resolution=1024){
  const reference=JSON.parse(gunzipSync(read('supply-reference.gz')))
  assert.equal(reference.source,digest(read('supply.py')),'Stale terminal-voltage solver')
  assert.equal(reference.rows.length,369)
  const worst={},examples={},classes={quiet:0,pending:0,miss:0,late:0,averted:0,unchangedStop:0,switchedClear:0,induced:0}
  const covered={sourceTicks:new Set(),drainTicks:new Set(),shuntPct:new Set(),phase:new Set(),rule:new Set(),delay:new Set()}
  let clocks=0,probes=0,cuts=0,margin=Infinity
  for(const [i,row] of reference.rows.entries()){
    const {config,drive,settings}=row
    for(const key of Object.keys(covered))covered[key].add(settings[key])
    for(const mode of ['sustain','protect']){
      const ref=row[mode]
      const r=simulateSupply(config,drive,settings,mode,{resolution})
      const tag=i+' '+mode
      function record(key,error){
        assert.ok(Number.isFinite(error),key+' '+tag)
        if(!Object.hasOwn(worst,key)||error>worst[key]){
          worst[key]=error
          examples[key]=tag
        }
      }
      function compare(actual,expected){
        const values=vector(r,actual)
        assert.equal(expected.length,values.length)
        for(const [j,v] of values.entries())record(components[j],Math.abs(v-expected[j]))
        probes++
      }
      assert.equal(r.tripTick,ref.tripTick,tag+' alarm')
      assert.equal(r.cutTick,ref.cutTick,tag+' switch')
      assert.equal(r.hitUs===null,ref.hitUs===null,tag+' stop')
      assert.deepEqual(r.samples.map(v=>v.code),ref.codes,tag+' ADC')
      clocks+=r.samples.length
      margin=Math.min(margin,r.margin)
      for(const [j,...state] of ref.probes){
        assert.equal(r.points[j].tick,j)
        compare(r.points[j],state)
      }
      compare(r.endState,ref.end)
      if(r.hitUs!==null)record('stopPeriods',Math.abs(r.hitUs-ref.hitUs)/r.device.periodUs)
      record('peak',Math.abs(r.peak-ref.peak))
      record('energy',r.maxBalance)
      if(r.cutTick!==null)cuts++
    }
    const a=row.sustain,b=row.protect
    if(b.cutTick===null&&b.tripTick===null)classes[a.hitUs===null?'quiet':'miss']++
    else if(b.cutTick===null)classes[a.hitUs===null?'pending':'late']++
    else if(a.hitUs===null)classes[b.hitUs===null?'switchedClear':'induced']++
    else classes[b.hitUs===null?'averted':'unchangedStop']++
  }
  assert.deepEqual(Object.fromEntries(Object.entries(covered).map(([k,s])=>[k,s.size])),
    {sourceTicks:8,drainTicks:8,shuntPct:3,phase:32,rule:4,delay:10})
  for(const [key,v] of Object.entries(worst))assert.ok(v<5e-9,key+' error '+v+' in '+examples[key])
  assert.ok(worst.energy<5e-10)
  assert.equal(cuts,186)
  assert.equal(clocks,61194)
  assert.equal(probes,8310)
  return {resolution,cases:reference.rows.length,clocks,probes,cuts,classes,margin,worst,examples}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2)
  if(args.length>1||args.length===1&&args[0]!=='--refine')throw Error('Use --refine to check all three step sizes')
  for(const resolution of args.length?[1024,2048,4096]:[1024])console.log(JSON.stringify(verifySupply(resolution)))
}

import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {gzipSync,gunzipSync} from 'node:zlib'
import {parseArgs} from 'node:util'
import {readProofBundle,proofStimuli,checkProof} from '../tools/proof-files.mjs'
import {parseWitness,witnessPredict,WITNESS_EDITS} from '../src/witness.mjs'
const {values}=parseArgs({options:{write:{type:'boolean'},offline:{type:'boolean'}}})
if(values.write&&values.offline)throw Error('Cannot archive without an RTL run')
const file=name=>new URL('../'+name,import.meta.url)
const read=name=>readFileSync(file(name))
const digest=b=>createHash('sha256').update(b).digest('hex')
const {report,evidence}=readProofBundle()
checkProof(report,evidence)
const stimuli=proofStimuli(evidence)
const inputs=['rtl/threshold_trip.sv','rtl/cutoff_controller.sv','proof/cutoff_controller_mutant.sv',
  'validation/witness_edits.sv','validation/witness_edits.py','validation/witness-edits.mjs',
  'src/witness.mjs','validation/proof.json','validation/proof.gz']
const sourcesSha256=Object.fromEntries(inputs.map(name=>[name,digest(read(name))]))
const traces=[]
const binary='validation/witness-rtl.gz'
const archived=values.offline?gunzipSync(read(binary),{maxOutputLength:12000000}):null
const blocks=[]
let at=0
for(const [trace,text] of Object.entries(stimuli)){
  const source=parseWitness(text,trace)
  const edits=[null]
  for(let edge=2;edge<=source.length;edge++)for(const action of WITNESS_EDITS)edits.push({edge,action})
  const size=6*source.length*edits.length
  const raw=archived?archived.subarray(at,at+size).toString('utf8'):
    read('out/witness/'+trace+'.hex').toString('utf8').replaceAll('\r\n','\n')
  if(values.write)blocks.push(raw)
  at+=size
  let offset=0,ticks=0,mutantDifferences=0,distinguishingRuns=0
  for(const edit of edits){
    const path=witnessPredict(source,edit)
    let hit=false
    for(const r of path){
      const word=(r.run_length<<13)|(r.alarm<<12)|(r.first_trip<<11)|(r.first_index<<3)|
        (r.overflow<<2)|(r.cut_active<<1)|r.mutated
      if(raw.slice(offset,offset+6)!==word.toString(16).padStart(5,'0')+'\n')
        throw Error(JSON.stringify({trace,edit,edge:r.edge,expected:word,actual:raw.slice(offset,offset+5)}))
      if(r.cut_active!==r.mutated){hit=true;mutantDifferences++}
      offset+=6
      ticks++
    }
    if(hit)distinguishingRuns++
  }
  assert.equal(offset,raw.length)
  traces.push({trace,runs:edits.length,ticks,mutantDifferences,distinguishingRuns,sha256:digest(raw)})
}
const totals=Object.fromEntries(['runs','ticks','mutantDifferences','distinguishingRuns'].map(k=>[k,traces.reduce((s,t)=>s+t[k],0)]))
const results={sourcesSha256,actions:WITNESS_EDITS,traces,totals,mismatches:0}
const target='validation/witness-edits.json'
if(archived)assert.equal(at,archived.length)
if(values.write){
  writeFileSync(file(binary),gzipSync(blocks.join(''),{level:9}))
  writeFileSync(file(target),JSON.stringify({compiler:read('out/witness/compiler.txt').toString(),...results},null,2)+'\n')
}
else{
  const {compiler,...previous}=JSON.parse(read(target))
  assert.deepEqual(results,previous)
}
console.log(totals)


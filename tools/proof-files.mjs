import {readFileSync,writeFileSync} from 'node:fs'
import {gzipSync,gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {parseArgs} from 'node:util'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
import {WITNESS_INPUTS,WITNESS_OUTPUTS,WITNESS_LENGTHS,witnessStudy} from '../src/witness.mjs'
const root=new URL('../',import.meta.url)
const bytes=path=>readFileSync(new URL(path,root))
const digest=blob=>createHash('sha256').update(blob).digest('hex')
const labels=Object.keys(WITNESS_LENGTHS)
const proofFiles=['prove.log','replay_compile.log','mutation_compile.log','mutation.log','witness.stim',
  ...labels.flatMap(s=>['cover_'+s+'.vcd','cover_'+s+'.stim','cover_'+s+'.log','replay_'+s+'.log'])]

// Read only the Yosys SAT witness dialect. Never infer cycles from a
// physical time unit. A final time marker with no value dump is not a row.
export function scanProofVcd(text){
  const names=new Map(),values=new Map(),frames=[]
  let time=null,changed=false
  function flush(){
    if(changed)frames.push({time,fields:new Map(values)})
    changed=false
  }
  for(const raw of text.split(/\r?\n/)){
    const line=raw.trim()
    if(line.startsWith('$var ')){
      const m=/^\$var wire (\d+) (\S+) \\(\S+) \$end$/.exec(line)
      if(!m||names.has(m[2]))throw Error('Invalid witness signal '+line)
      names.set(m[2],{bits:Number(m[1]),name:m[3]})
    }else if(line.startsWith('#')){
      flush()
      const value=Number(line.slice(1))
      if(!Number.isInteger(value)||value<0||(time!==null&&value<=time))throw Error('Invalid witness time')
      time=value
    }else if(time!==null&&line!==''&&line!=='$end'){
      const m=/^(?:b([01]+) |([01]))(\S+)$/.exec(line)
      if(!m||!names.has(m[3]))throw Error('Invalid witness value '+line)
      const {name,bits}=names.get(m[3])
      const digits=m[1]??m[2]
      if(digits.length!==bits)throw Error('Invalid witness width '+name)
      values.set(name,Number.parseInt(digits,2))
      changed=true
    }
  }
  flush()
  return frames
}

export function readProofBundle(){
  const report=JSON.parse(bytes('validation/proof.json'))
  const raw=gunzipSync(bytes('validation/proof.gz'),{maxOutputLength:16*1024*1024})
  assert.equal(digest(raw),report.evidenceSha256)
  const evidence=JSON.parse(raw)
  assert.deepEqual(Object.keys(evidence),proofFiles)
  return {report,evidence}
}
export function proofStimuli(evidence){
  return Object.fromEntries(labels.map(label=>[label,evidence['cover_'+label+'.stim']]))
}
export function checkProof(report,evidence){
  assert.equal(report.schema,'pullinlab-full-parameter-proof-v1')
  assert.equal(report.protectedSourcesUnchanged,true)
  assert.equal(report.formal.proofSuccesses,4)
  assert.deepEqual(report.formal.parameterBounds,{threshold:[0,8191],holdMinusOne:[0,15],delayTicks:[0,511]})
  assert.equal(report.formal.absoluteDeadlineCounterBits,10)
  assert.equal(report.formal.maximumDeadlineDistance,511)
  assert.equal(evidence['prove.log'].split('SAT proof finished - no model found: SUCCESS!').length-1,4)
  assert.deepEqual(report.covers.map(c=>c.label),labels)
  const targets=new Set()
  const data=proofStimuli(evidence)
  let rows=0
  for(const [i,c] of report.covers.entries()){
    const label=c.label
    const vcd=evidence['cover_'+label+'.vcd']
    assert.equal(digest(vcd),c.vcdSha256)
    assert.equal(digest(data[label]),c.stimulusSha256)
    assert.ok(evidence['cover_'+label+'.log'].includes('SAT solving finished - model found:'))
    const frames=scanProofVcd(vcd)
    assert.equal(frames.length,c.formalDepth)
    assert.equal(frames.at(-1).time,c.finalVcdTime)
    assert.equal(frames.length-1,c.stimulusRows)
    const replay=report.rtlReplay.results[i]
    assert.equal(replay.label,label)
    assert.equal(replay.rows,c.stimulusRows)
    assert.equal(replay.mismatches,0)
    assert.ok(evidence['replay_'+label+'.log'].startsWith('rows='+replay.rows+' mismatches=0'))
    const result=witnessStudy(data,{trace:label,edge:1,edit:null})
    for(const [j,row] of result.baseline.entries()){
      const before=frames[j].fields,after=frames[j+1].fields
      for(const key of WITNESS_INPUTS)assert.equal(before.get(key),row[key],key)
      for(const key of WITNESS_OUTPUTS)assert.equal(after.get('observe_'+key),row[key],key)
      assert.equal(after.get('consistent'),1)
      assert.equal(after.get('properties_ok'),1)
      rows++
    }
    for(const k of c.targets){
      assert.ok(frames.slice(1).some(f=>f.fields.get(k)===1),k)
      targets.add(k)
    }
  }
  assert.equal(targets.size,11)
  assert.equal(report.rtlReplay.mismatches,0)
  assert.equal(report.mutation.detected,true)
  assert.equal(report.mutation.witnessEdge,4)
  assert.equal(report.mutation.goodCut,1)
  assert.equal(report.mutation.mutatedCut,0)
  assert.ok(evidence['mutation.log'].includes('mutation_detected edge=4 good_cut=1 bad_cut=0'))
  assert.deepEqual(witnessStudy(data,{trace:'delay1',edge:4,edit:null}).fault,[4])
  assert.equal(rows,1042)
  return {fullProofs:4,transitionClasses:targets.size,witnessEdges:rows}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const {values}=parseArgs({options:{archive:{type:'boolean'}}})
  if(values.archive){
    const report=JSON.parse(bytes('out/proof/result.json'))
    const evidence=Object.fromEntries(proofFiles.map(name=>{
      const blob=bytes('out/proof/'+name)
      const text=blob.toString('utf8')
      assert.deepEqual(Buffer.from(text),blob)
      return [name,text]
    }))
    checkProof(report,evidence)
    const raw=Buffer.from(JSON.stringify(evidence))
    report.evidenceSha256=digest(raw)
    writeFileSync(new URL('validation/proof.gz',root),gzipSync(raw,{level:9}))
    writeFileSync(new URL('validation/proof.json',root),JSON.stringify(report,null,2)+'\n')
  }
  const {report,evidence}=readProofBundle()
  console.log(checkProof(report,evidence))
}

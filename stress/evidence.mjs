import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {stressBlock,stressSelections,STRESS_COVERAGE,STRESS_PROFILES} from '../src/stress.mjs'
import {WITNESS_INPUTS,WITNESS_OUTPUTS} from '../src/witness.mjs'

const digest=b=>createHash('sha256').update(b).digest('hex')
const bytes=name=>readFileSync(new URL('../'+name,import.meta.url))
const logs={control:['dd7bb5930901b2db0d1b822ae8e3c56e4a9863d5c5c4391fd1301fdea016e763',300,2],main:['0ff77048359c8de4554249bffc2f40a204aaefd966986949d4688672d7ad905d',540,6]}
const hex=x=>x.toString(16).padStart(16,'0')
export function stressArchive(profile){
  const [sha]=logs[profile]
  const raw=gunzipSync(bytes('stress/'+profile+'.gz'))
  assert.equal(digest(raw),sha,'archived run')
  return JSON.parse(raw)
}

export function stressScenarios(counts){
  const total=new Array(16).fill(0)
  // Thread t starts at t and visits t+n*threads. Any 16 consecutive
  // blocks on one thread repeat the same residue pattern.
  for(const [t,n] of counts.entries()){
    assert.ok(Number.isSafeInteger(n)&&n>0)
    for(let j=0;j<16;j++)total[(t+j*counts.length)%16]+=Math.floor(n/16)+Number(j<n%16)
  }
  return total
}

function verifyCounts(stats,counts){
  const blocks=counts.reduce((a,b)=>a+b,0)
  assert.equal(stats.blocks,blocks)
  assert.equal(stats.cycles,blocks*2048)
  assert.match(stats.inputDigest,/^[0-9a-f]{16}$/)
  assert.match(stats.outputDigest,/^[0-9a-f]{16}$/)
  const c=stats.coverage,s=stressScenarios(counts)
  assert.deepEqual(Object.keys(c),STRESS_COVERAGE)
  for(const v of Object.values(c))assert.ok(Number.isSafeInteger(v)&&v>0&&v<=stats.cycles)
  assert.equal(c.reset_arm_valid,blocks+s[6])
  assert.equal(c.arm_valid,blocks+s[7]+s[9])
  assert.equal(c.valid_256,s[3])
  assert.equal(c.valid_257,s[3])
  assert.equal(c.reset_while_pending,s[6])
  assert.ok(c.arm_while_pending>=s[7]&&c.arm_while_pending<=s[7]+s[9])
  assert.equal(c.cross_frame,blocks+s[6]+s[7]+s[9])
  assert.ok(c.threshold_equal>=s[0]+s[1]+s[2]+s[4]+s[6]+s[7]+s[8])
  assert.ok(c.threshold_below>=255*s[4]+s[8]&&c.threshold_above>=s[8])
  assert.ok(c.delay_0>=blocks+s[0]+s[7]+s[9])
  assert.ok(c.delay_1>=s[1]&&c.delay_511>=s[2]+s[6]+s[7])
  assert.ok(c.hold_16>=s[5]+s[7]&&c.first_index_255>=s[4])
  assert.ok(c.alarm>=c.cut_active&&c.alarm>=c.first_trip&&c.first_trip>=c.first_index_255)
}

function checkpointStats(checkpoint,last){
  const {threads,profile,sourceSha256}=last
  const lines=checkpoint.trimEnd().split(/\r?\n/)
  assert.equal(lines.length,6+threads)
  assert.deepEqual(lines.slice(0,5),['schema 1','profile '+profile,'source_sha '+sourceSha256,
    'threads '+threads,'block_cycles 2048'])
  assert.ok(lines[5].startsWith('active_seconds '))
  assert.ok(Math.abs(Number(lines[5].slice(15))-last.activeWallSeconds)<1e-6)
  const combined=Object.fromEntries(STRESS_COVERAGE.map(k=>[k,0]))
  let input=0n,output=0n
  for(let t=0;t<threads;t++){
    const [key,index,next,n,cycles,a,b,...cov]=lines[t+6].split(' ')
    assert.equal(key,'thread')
    assert.equal(index,String(t))
    assert.equal(next,String(STRESS_PROFILES[profile].start+BigInt(t)+BigInt(n)*BigInt(threads)))
    assert.equal(n,String(last.threadBlocks[t]))
    assert.equal(cycles,String(Number(n)*2048))
    input^=BigInt(a);output^=BigInt(b)
    assert.equal(cov.length,STRESS_COVERAGE.length)
    cov.forEach((x,j)=>{combined[STRESS_COVERAGE[j]]+=Number(x)})
  }
  assert.deepEqual(combined,last.stats.coverage)
  assert.equal(hex(input),last.stats.inputDigest)
  assert.equal(hex(output),last.stats.outputDigest)
}

export function inspectStress(profile,evidence=stressArchive(profile)){
  const {build,raw,checkpoint,mutation,selftest}=evidence
  assert.equal(build.source,'endurance/controller_endurance.cpp')
  assert.equal(digest(bytes(build.source)),build.sourceSha256)
  const log=raw.trimEnd().split(/\r?\n/).map(x=>JSON.parse(x))
  const [,minutes,threads]=logs[profile]
  assert.equal(log.length,minutes)
  let restarts=0,cpu=0,gapSeconds=0
  for(const [i,r] of log.entries()){
    assert.equal(r.schema,1)
    assert.equal(r.event,i+1===minutes?'complete':'minute')
    assert.equal(r.profile,profile)
    assert.equal(r.sourceSha256,build.sourceSha256)
    assert.equal(r.compilerSummary,build.compilerVersion)
    assert.equal(r.threads,threads)
    assert.equal(r.threadBlocks.length,threads)
    assert.ok(r.activeWallSeconds>=(i+1)*60&&r.activeWallSeconds<(i+1)*60+1)
    assert.ok(r.processCpuSeconds>0&&Number.isFinite(Date.parse(r.utc)))
    verifyCounts(r.stats,r.threadBlocks)
    if(i===0)continue
    const prev=log[i-1],wall=(Date.parse(r.utc)-Date.parse(prev.utc))/1000
    const resumed=r.processCpuSeconds<prev.processCpuSeconds
    if(resumed){
      assert.equal(i,10)
      restarts++
      cpu+=prev.processCpuSeconds
      gapSeconds+=wall-60
    }else assert.ok(wall>=59&&wall<=61)
    for(let t=0;t<threads;t++)assert.ok(r.threadBlocks[t]>prev.threadBlocks[t])
    for(const key of STRESS_COVERAGE)assert.ok(r.stats.coverage[key]>=prev.stats.coverage[key])
  }
  assert.equal(restarts,1)
  assert.equal(gapSeconds,361)
  const last=log.at(-1)
  cpu+=last.processCpuSeconds
  checkpointStats(checkpoint,last)
  const test=JSON.parse(selftest)
  assert.ok(test.result==='pass'&&test.softwareModels&&test.mutationDetected&&test.blockCycles===2048)
  const m=JSON.parse(mutation,(k,v,ctx)=>typeof v==='number'&&!Number.isSafeInteger(v)?ctx.source:v)
  assert.equal(m.sourceSha256,build.sourceSha256)
  assert.equal(m.profile,'selftest')
  const block=stressBlock('selftest',0)
  assert.equal(m.block,block.block)
  assert.equal(m.globalCounterRangeStart,block.origin)
  assert.equal(m.globalCounterRangeEndExclusive,String(BigInt(block.origin)+2048n))
  assert.equal(m.physicalTickInBlock,2)
  assert.equal(m.globalCounter,String(BigInt(block.origin)+2n))
  for(const k of WITNESS_INPUTS)assert.equal(m.input[k],block.rows[2][k])
  for(const k of WITNESS_OUTPUTS)assert.equal(m.reference[k],block.rows[2][k])
  assert.equal(m.implementation.first_trip,0)
  assert.equal(m.reference.first_trip,1)
  const selections=stressSelections(log)
  assert.equal(selections.length,16+minutes*threads)
  return {log,last,cpu,restarts,gapSeconds,selections,scenarios:stressScenarios(last.threadBlocks)}
}

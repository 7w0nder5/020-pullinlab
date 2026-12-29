import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {stressBlock,STRESS_COVERAGE} from '../src/stress.mjs'
import {stressArchive,inspectStress} from '../stress/evidence.mjs'
import {stressVectors} from '../stress/vectors.mjs'

const digest=b=>createHash('sha256').update(b).digest('hex')
const read=name=>readFileSync(new URL('../'+name,import.meta.url))
const reports={control:'001898e712dc65a8cd2ddaa55709ac8f8c85f7af1602e525434593ae4620cee2',main:'734b9ccb474cee54437f6722c5befa12e804d529a8ecb3b7da305f238b0e9701'}

function verifySelftest(evidence){
  const saved=JSON.parse(evidence.selftest).stats
  const coverage=Object.fromEntries(STRESS_COVERAGE.map(k=>[k,0]))
  let x=0n,y=0n
  for(let i=0;i<128;i++){
    const {stats}=stressBlock('selftest',i)
    x^=BigInt('0x'+stats.inputDigest)
    y^=BigInt('0x'+stats.outputDigest)
    for(const k of STRESS_COVERAGE)coverage[k]+=stats.coverage[k]
  }
  assert.deepEqual(saved,{blocks:128,cycles:262144,inputDigest:x.toString(16).padStart(16,'0'),
    outputDigest:y.toString(16).padStart(16,'0'),coverage})
}
export function verifyStress(profile='control'){
  const raw=read('stress/'+profile+'.json')
  assert.equal(digest(raw),reports[profile])
  const report=JSON.parse(raw)
  for(const [name,hash] of Object.entries(report.sources))assert.equal(digest(read(name)),hash,'Changed '+name)
  const archive=stressArchive(profile)
  assert.equal(report.program,archive.build.executableSha256)
  const {selections,last,cpu,gapSeconds}=inspectStress(profile,archive)
  verifySelftest(archive)
  const {cases,...vectors}=stressVectors(profile)
  assert.deepEqual(vectors,report.vectors)
  assert.deepEqual(cases.map(c=>c.offset),selections)
  assert.deepEqual(report.rtl,report.generic)
  for(const [k,x] of Object.entries(report.rtl))assert.equal(vectors[k],x)
  const wire=gunzipSync(read('stress/'+profile+'-rtl.gz'))
  assert.equal(digest(wire),vectors.outputs)
  assert.equal(wire.length,vectors.ticks*3)
  return {profile,active:last.activeWallSeconds,cpu,gapSeconds,cycles:last.stats.cycles,
    blocks:last.stats.blocks,samples:selections.length,rtl:vectors.ticks}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(verifyStress(),verifyStress('main'))

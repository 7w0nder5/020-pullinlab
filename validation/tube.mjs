import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {tubeSummary} from '../src/tube.mjs'
import {burstCase,burstRun} from '../src/burst.mjs'
import {envelopeStudy,prepareEnvelope} from '../src/envelope.mjs'
import {certifyRamp} from './tube-kernel.mjs'

const bytes=name=>readFileSync(new URL(name,import.meta.url))
const hash=b=>createHash('sha256').update(b).digest('hex')

export function verifyTube(){
  const raw=bytes('tube.gz')
  assert.equal(hash(raw),'01d9951d56b223adf1f08be33315639b296dad1400dd801504dc43643406f34a')
  const data=JSON.parse(gunzipSync(raw))
  assert.equal(data.source,hash(bytes('tube-kernel.mjs')))
  assert.equal(data.schema,1)
  const envelope=prepareEnvelope()
  const checks={}
  for(const order of ['AB','BA']){
    const run=data.orders[order],summary=tubeSummary(run)
    assert.deepEqual([run.order,run.degree,run.refinement.degree,run.bits],[order,38,42,240])
    const prefix=certifyRamp(order,38,32)
    assert.deepEqual(run.steps.slice(0,32),prefix.steps)
    assert.deepEqual(run.readings.slice(0,2),prefix.readings)
    assert.deepEqual(summary.peak,order==='AB'?[408303536,408303537]:[408342849,408342850])
    assert.ok(summary.peak[1]<500000000)
    const {config,drive,meter,burst}=burstCase(order==='AB'?'ramp':'reverse')
    const result=burstRun(config,drive,meter,burst,{resolution:4096,trace:true})
    const track=envelopeStudy(envelope,result)
    let rawError=0,margin=1e9,positionError=0
    const counts={reject:0,cover:0,miss:0}
    for(const [i,[tick,width,code,lo,hi]] of run.readings.entries()){
      const s=result.run.samples[i]
      assert.deepEqual([s.tick,s.trackTicks,s.code],[tick,width,code])
      rawError=Math.max(rawError,s.raw-hi/1e9,lo/1e9-s.raw)
      margin=Math.min(margin,lo-(code-.5)*1e9,(code+.5)*1e9-hi)
    }
    for(const [i,s] of run.steps.entries()){
      const u=result.run.points[i+1].u
      positionError=Math.max(positionError,u-s[10]/1e12,s[9]/1e12-u)
    }
    // Endpoints are stored in trillionths of the gap. Compare cross
    // products with the closed hardware and smoothing intervals exactly.
    for(const {tick,decision:r,index} of result.frames){
      const [x,y]=run.steps[tick-1].slice(9)
      assert.ok(track.rows[index].smooth.ranges.some(([a,b])=>a*1e6<=x&&y<=b*1e6))
      const low=BigInt(x)*65536n,high=BigInt(y)*65536n
      const a=BigInt(r.lo)*1000000000000n,b=BigInt(r.hi)*1000000000000n
      if(r.status)counts.reject++
      else if(a<=low&&high<=b)counts.cover++
      else if(high<a||low>b)counts.miss++
      else throw Error('Static boundary overlaps a certified endpoint')
    }
    assert.deepEqual(counts,result.counts)
    assert.ok(margin>600000&&rawError<2e-8&&positionError<5e-11)
    checks[order]={ticks:run.steps.length,samples:run.readings.length,interior:run.details.length,counts,rawError,margin,positionError}
  }
  return checks
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(verifyTube())


import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {METER_DEFAULT} from '../src/meter.mjs'
import {burstRun,BURST_DEFAULT,BURST_STATES} from '../src/burst.mjs'

const input=name=>readFileSync(new URL(name,import.meta.url))
const digest=data=>createHash('sha256').update(data).digest('hex')
export function verifyBurst(resolution=2048){
  const bytes=input('burst-reference.gz')
  assert.equal(digest(bytes),'ea8eed2d3169b9143e8d79b5bd6a277fa4abb4cd7dc86e66bc2d8a53d7c2c0c7')
  const data=JSON.parse(gunzipSync(bytes)),stream=input('../decoder/expected.bin')
  assert.equal(digest(input('burst.py')),data.source)
  assert.equal(digest(stream),data.stream)
  const lookup=new Map()
  for(let i=8;i<stream.length;i+=8)
    lookup.set(stream.readUInt32BE(i),[stream.readUInt16BE(i+4),stream.readUInt16BE(i+6)])
  assert.equal(lookup.size,3636)
  const worst={},counts={reject:0,cover:0,miss:0}
  let samples=0,frames=0,partial=0,charging=0,margin=Infinity,distance=Infinity
  function compare(key,a,b=0){
    const error=Math.abs(a-b)
    assert.ok(Number.isFinite(error),key)
    worst[key]=Math.max(error,worst[key]??0)
  }
  for(const [trial,target] of data.rows.entries()){
    const {config,drive,areaPct,biasPct,phase,order}=target
    const result=burstRun(config,drive,{...METER_DEFAULT,areaPct,biasPct},{...BURST_DEFAULT,phase,order},{resolution})
    const {run}=result,end=run.endState,bias=biasPct/100
    compare('endPeriods',end.tick/512,target.tick/512)
    assert.equal(end.charging,target.active)
    compare('position',end.u,target.final[0])
    compare('velocity',end.v,target.final[1]*512/(2*Math.PI))
    compare('voltage',end.terminalV/(run.device.vpi*bias),target.final[2])
    compare('source',end.supplied,target.final[3])
    compare('balance',run.maxBalance)
    assert.equal(run.samples.length,target.samples.length)
    if(result.orphan)partial++
    if(end.charging)charging++
    for(const [j,s] of run.samples.entries()){
      const [tick,length,code,fixed,u,v,z,raw,stationary]=target.samples[j]
      assert.deepEqual([s.tick,s.trackTicks,s.code,s.stationary],[tick,length,code,fixed],trial+' sample '+j)
      compare('position',s.u,u)
      compare('velocity',s.v,v)
      compare('voltage',s.beforeV/(run.device.vpi*bias),z)
      compare('code',s.raw,raw)
      compare('code',s.fixed,stationary)
      for(const a of [raw,stationary])margin=Math.min(margin,Math.abs(a-Math.floor(a)-.5))
      samples++
    }
    assert.equal(result.frames.length,Math.floor(target.samples.length/2))
    assert.deepEqual(BURST_STATES.map(k=>result.all[k]),target.counts)
    for(const frame of result.frames){
      const j=frame.index*2,u=target.samples[j+1][4]
      const [a,b]=target.samples.slice(j,j+2).sort((x,y)=>x[1]-y[1])
      for(const [n,r] of frame.offsets.entries()){
        const x=a[2]+Math.floor(n/3)-1,y=b[2]+n%3-1
        const band=lookup.get(65536*x+y)
        assert.equal(r.first,x)
        assert.equal(r.second,y)
        if(!band)assert.equal(r.state,'reject')
        else{
          const lo=band[0]/65536,hi=band[1]/65536
          distance=Math.min(distance,Math.abs(u-lo),Math.abs(u-hi))
          assert.equal(r.lo,band[0])
          assert.equal(r.hi,band[1])
          assert.equal(r.state,u>=lo&&u<=hi?'cover':'miss')
          compare('error',r.error,u<lo?u-lo:u>hi?u-hi:0)
        }
        counts[r.state]++
      }
      frames++
    }
  }
  assert.equal(data.rows.length,130)
  assert.equal(samples,21114)
  assert.deepEqual(counts,{reject:20940,cover:51733,miss:22061})
  assert.deepEqual([frames,partial,charging],[10526,62,95])
  assert.ok(margin>7e-5&&distance>2e-10)
  const limits={endPeriods:2e-11,position:6e-11,velocity:1.5e-9,voltage:3e-10,
    source:1.3e-9,balance:2e-8,code:2.5e-7,error:4e-11}
  for(const [key,limit] of Object.entries(limits))
    assert.ok(worst[key]<limit*(2048/resolution)**4,key+' '+worst[key])
  return {resolution,runs:data.rows.length,samples,frames,partial,charging,counts,margin,distance,worst}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2)
  if(args.length>1||args.length===1&&args[0]!=='--refine')throw Error('Use --refine to check three time steps')
  for(const resolution of args.length?[1024,2048,4096]:[1024])console.log(JSON.stringify(verifyBurst(resolution)))
}


import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {prepareEnvelope,envelopeTrack,ENVELOPE_PASSES} from '../src/envelope.mjs'

const bytes=name=>readFileSync(new URL(name,import.meta.url))
const digest=b=>createHash('sha256').update(b).digest('hex')

function replay(engine,records){
  const hash=createHash('sha256'),nonempty=[0,0,0],components=[0,0,0]
  let total=0
  for(const {order,samples} of records){
    const codes=[]
    for(let i=0;i+1<samples.length;i+=2){
      const [x,y]=samples.slice(i,i+2).sort((a,b)=>a[1]-b[1])
      assert.equal(x[1],1)
      assert.equal(y[1],29)
      codes.push([x[2],y[2]])
    }
    for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++){
      const observed=codes.map(([x,y])=>({first:x+a,second:y+b}))
      for(const row of envelopeTrack(engine,observed,order)){
        total++
        for(const [i,key] of ENVELOPE_PASSES.entries()){
          const ranges=row[key]
          if(ranges.length)nonempty[i]++
          components[i]+=ranges.length
          const buffer=Buffer.alloc(4+8*ranges.length)
          buffer.writeUInt32LE(ranges.length)
          let last=-1
          for(const [j,[lo,hi]] of ranges.entries()){
            assert.ok(last<lo&&lo<=hi&&hi<=800000&&lo%25===0&&hi%25===0)
            buffer.writeUInt32LE(lo,4+8*j)
            buffer.writeUInt32LE(hi,8+8*j)
            last=hi
          }
          hash.update(buffer)
        }
      }
    }
  }
  return {total,nonempty,components,sha256:hash.digest('hex')}
}

export function verifyEnvelope(){
  const raw=bytes('envelope.json'),base=bytes('burst-reference.gz')
  assert.equal(digest(raw),'456abbff5a73e07592e015b1d171b6bdfadd11e1c7abf3552619c86f4211ce46')
  const report=JSON.parse(raw),records=JSON.parse(gunzipSync(base)).rows
  assert.equal(report.records,digest(base))
  assert.equal(report.source,digest(bytes('envelope.py')))
  assert.equal(report.kernelChecks,96003)
  const hash=createHash('sha256')
  let entries=0,tracks=0
  for(const {speed,cell,substeps,tracker} of report.results){
    const engine=prepareEnvelope({speed,cell,substeps})
    for(const pulse of [engine.short,engine.long])for(const v of [pulse.minimum,pulse.maximum]){
      const b=Buffer.alloc(v.length*2)
      for(let j=0;j<v.length;j++)b.writeUInt16LE(v[j],2*j)
      hash.update(b)
      entries+=v.length
    }
    if(tracker){
      const stats=replay(engine,records)
      assert.deepEqual(stats,tracker)
      assert.equal(stats.total,94734)
      tracks+=stats.total
    }
  }
  assert.equal(entries,report.entries)
  assert.equal(hash.digest('hex'),report.tableSha256)
  assert.equal(tracks,378936)
  return {kernelChecks:report.kernelChecks,entries,tracks,sets:tracks*3}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))
  console.log(verifyEnvelope())


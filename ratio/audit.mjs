import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {ratioFiles} from './generate.mjs'
import {ratioVectors} from './vectors.mjs'
import {ratioCoverage} from './columns.mjs'

const digest=b=>createHash('sha256').update(b).digest('hex')
const bytes=name=>readFileSync(new URL('../'+name,import.meta.url))
export function ratioTransitions(frame){
  assert.equal(frame.length,4112)
  const out=[]
  let state=1,t=9
  for(let i=0;i<frame.length;i++){
    if(i!==0&&i%16===0)t+=18
    for(let b=-1;b<9;b++){
      const bit=b<0?0:b===8?1:(frame[i]>>b)&1
      if(bit!==state)out.push(t)
      state=bit
      t+=12
    }
  }
  assert.equal(t,498057)
  return out
}

export function verifyRatio(){
  const report=bytes('ratio/hardware.json')
  assert.equal(digest(report),'1c74cedfaa667bf1556812025c64dcc4c587e1a10e27d37b056b2580966bbbd6')
  const data=JSON.parse(report)
  for(const [name,value] of Object.entries(data.sources))assert.equal(digest(bytes(name)),value,name)
  const {out,frames,report:pages}=ratioFiles()
  for(const [name,value] of Object.entries(out))assert(bytes('ratio/'+name).equals(value),name)
  assert.equal(pages.reduced,93287)
  assert.equal(pages.pages.length,94)
  assert.equal(pages.pages[57].passes,13545002373091)
  assert.deepEqual(data.reference,ratioVectors())
  assert.deepEqual(data.rtl,{cycles:636553,outputs:37162,passes:5829,faults:26697})
  assert.deepEqual(data.generic,data.rtl)
  assert.deepEqual(data.board,{ticks:510000,bytes:4112,edges:21172,trailing:11943})
  assert.deepEqual(data.boardNetlist,data.board)
  assert.equal(data.synthesis.proofs,16)
  assert.equal(data.synthesis.cells.SB_RAM40_4K,28)
  assert.deepEqual(data.routes.map(r=>r.seed),[1,2,3])
  for(const r of data.routes){
    assert.equal(r.constraintMHz,12)
    assert(r.achievedMHz>=12)
    assert.equal(r.bitstreamBytes,104090)
    assert.deepEqual(r.utilization.ICESTORM_RAM,{used:28,available:30})
    assert.deepEqual(r.utilization.ICESTORM_LC,{used:676,available:5280})
    assert.deepEqual(r.utilization.ICESTORM_DSP,{used:0,available:8})
    assert.match(r.bitstreamSha256,/^[0-9a-f]{64}$/)
  }
  const edges=ratioTransitions(out['expected.bin'])
  const raw=Buffer.alloc(edges.length*4)
  edges.forEach((v,i)=>raw.writeUInt32LE(v,4*i))
  assert(raw.equals(gunzipSync(bytes('ratio/edges.gz'))))
  assert.equal(digest(raw),data.edgesSha256)
  const coverage=ratioCoverage()
  assert.deepEqual(coverage,{distinct:18473,four:154049,plain:[0,1,2,6,9,24,25,33],
    aliases:812,total:1662976,malformed:195574,equal:4,lower:849442,higher:617956,affected:2048,
    example:{request:{profile:0,mv:14592,ticks:4830,tail:0,rc:4594},bits:[0,1,3,37],swap:1776,
      before:[6794,6703],after:[4830,4594]}})
  assert.deepEqual(frames[14].request,coverage.example.request)
  assert.deepEqual(frames[15].request,coverage.example.request)
  assert.equal(frames[14].output.status,2)
  assert.equal(frames[15].output.status,1)
  return {...data.rtl,edges:edges.length,fmax:data.routes.map(r=>r.achievedMHz),
    rows:pages.valid,reduced:pages.reduced,aliases:coverage.aliases,looser:coverage.higher}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(verifyRatio())

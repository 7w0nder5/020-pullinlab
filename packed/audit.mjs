import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {packedFiles} from './generate.mjs'
import {readPacked,packedEdges} from './read.mjs'
import {vectors} from './vectors.mjs'

const digest=b=>createHash('sha256').update(b).digest('hex')
const bytes=name=>readFileSync(new URL('../'+name,import.meta.url))

// Predict pin transitions from the 8N1 wire format including variable
// query latency between packets. No device or serial port is accessed.
export function packedTransitions(frame){
  assert.equal(frame.length,8208)
  const out=[]
  let state=1,t=9
  for(let i=0;i<frame.length;i++){
    if(i!==0&&i%16===0)t+=2+frame.readUInt16BE(i+12)
    for(let b=-1;b<9;b++){
      const bit=b<0?0:b===8?1:(frame[i]>>b)&1
      if(bit!==state)out.push(t)
      state=bit
      t+=12
    }
  }
  assert.equal(t,1010000-21439)
  return out
}
export function verifyPacked(){
  const report=bytes('packed/hardware.json')
  assert.equal(digest(report),'6e6dc411c63d3d37797764120e7849d7c9f67908b270d91fc14908c1e8eecb40')
  const data=JSON.parse(report)
  for(const [name,value] of Object.entries(data.sources))assert.equal(digest(bytes(name)),value,name)
  const archive=packedFiles()
  const {out,summary,tables}=archive
  for(const [name,value] of Object.entries(out))assert.ok(bytes('packed/'+name).equals(value),name)
  assert.deepEqual(readPacked(),archive.data)
  assert.equal(summary.checked,65544)
  const values=Buffer.alloc(summary.checked*2)
  tables.flat().forEach((v,i)=>values.writeUInt16BE(v,i*2))
  const use=new Array(archive.data.words.length).fill(0)
  for(const b of archive.data.blocks)for(let j=0;j<b.depth*4;j++)use[b.offset+j]++
  assert(use.every(n=>n>0))
  const storageBits=36*archive.data.blocks.length+16*use.length
  assert.deepEqual(JSON.parse(bytes('packed/decimal.json')),{checked:summary.checked,sha256:digest(values),
    shared:use.filter(n=>n>1).length,maxReads:Math.max(...use),storageBits})
  assert.deepEqual(data.reference,vectors(false,archive))
  assert.deepEqual(data.rtl,{cycles:1082341,outputs:205409})
  assert.deepEqual(data.generic,data.rtl)
  assert.deepEqual(data.board,{ticks:1010000,bytes:8208,edges:32322,trailing:21439})
  assert.deepEqual(data.boardNetlist,data.board)
  assert.equal(data.synthesis.proofs,7)
  assert.equal(data.synthesis.cells.SB_RAM40_4K,29)
  assert.deepEqual(data.routes.map(r=>r.seed),[1,2,3])
  for(const r of data.routes){
    assert.equal(r.constraintMHz,12)
    assert(r.achievedMHz>=12)
    assert.equal(r.bitstreamBytes,104090)
    assert.deepEqual(r.utilization.ICESTORM_RAM,{used:29,available:30})
    assert.deepEqual(r.utilization.ICESTORM_LC,{used:724,available:5280})
    assert.match(r.bitstreamSha256,/^[0-9a-f]{64}$/)
  }
  const edges=packedEdges()
  assert.deepEqual(edges,packedTransitions(out['expected.bin']))
  const raw=Buffer.alloc(edges.length*4)
  edges.forEach((v,i)=>raw.writeUInt32LE(v,4*i))
  assert.equal(digest(raw),data.edgesSha256)
  return {...data.rtl,addresses:summary.checked,storageBits,edges:edges.length,fmax:data.routes.map(r=>r.achievedMHz)}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(verifyPacked())

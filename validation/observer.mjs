import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {observerFiles} from '../observer/generate.mjs'
import {vectors} from '../observer/vectors.mjs'
import {prepareObserver,observerHole} from '../src/observer.mjs'

const digest=b=>createHash('sha256').update(b).digest('hex')
const bytes=name=>readFileSync(new URL('../'+name,import.meta.url))

// Decode the saved wire trace without consulting the ROM or expected
// payload. Check every tick of idle, start, data and stop, not just centers.
export function observerWire(edges){
  if(edges.length%4)throw Error('Broken edge list')
  const stream=Buffer.alloc(12816)
  let state=1,next=0
  for(let tick=0;tick<1550000;tick++){
    if(next<edges.length&&tick===edges.readUInt32LE(next)){
      state^=1
      next+=4
    }
    const block=Math.floor((tick-9)/1923),offset=tick-9-block*1923
    if(block<0||block>800||offset>=1920){
      if(!state)throw Error('Observer idle at tick '+tick)
      continue
    }
    const index=16*block+Math.floor(offset/120)
    const bit=Math.floor(offset/12)%10
    if(!bit||bit===9){
      if(state!==(bit===9?1:0))throw Error('Observer framing at tick '+tick)
    }else if(offset%12===0)stream[index]|=state<<(bit-1)
    else if(((stream[index]>>(bit-1))&1)!==state)throw Error('Observer transition inside bit at tick '+tick)
  }
  assert.equal(next,edges.length)
  return stream
}

export function observerBranches(engine){
  let cases=0,decisions=0,errors=0
  for(const code of [1811,1812]){
    const splits=[engine.long.support(code)]
    for(let k=625;k<=1025;k++){
      const bands=engine.decode(k,code,'AB').pair
      if(bands.length===2)splits.push(bands)
    }
    const begin=code===1811?630:637,end=code===1811?662:656
    for(const ranges of splits){
      const [[a,b],[c,d]]=ranges
      const before=[[Math.max(a-1000,0),b+1000],[c-1000,Math.min(d+1000,800000)]]
      const {falseCodes}=observerHole(engine,{before,mask:[],long:false,width:0,ranges:[]})
      assert.deepEqual(falseCodes,Array.from({length:end-begin+1},(_,i)=>begin+i))
      cases++
      decisions+=401
      errors+=falseCodes.length
    }
  }
  assert.deepEqual([cases,decisions,errors],[35,14035,843])
  return {cases,decisions,errors}
}
export function verifyObserver(){
  const report=bytes('validation/observer.json')
  assert.equal(digest(report),'a81059efff8145cf02d3cf69ea05cd12f30ba08765d07b0fd0cc2e79173948c6')
  const data=JSON.parse(report)
  for(const [name,value] of Object.entries(data.sources))assert.equal(digest(bytes(name)),value,'Stale observer source '+name)
  const {out,summary}=observerFiles()
  for(const [name,value] of Object.entries(out))assert.ok(bytes('observer/'+name).equals(value),name)
  assert.deepEqual(data.reference,vectors())
  for(const [k,x] of Object.entries(data.rtl))assert.equal(data.reference[k],x)
  assert.deepEqual(data.generic,data.rtl)
  assert.deepEqual(data.board,{ticks:1550000,bytes:12816,edges:46992,trailing:9671})
  assert.deepEqual(data.boardNetlist,data.board)
  assert.equal(data.synthesis.proofs,5)
  assert.equal(data.synthesis.cells.SB_RAM40_4K,15)
  assert.deepEqual(data.routes.map(r=>r.seed),[1,2,3])
  for(const r of data.routes){
    assert.equal(r.constraintMHz,12)
    assert.ok(r.achievedMHz>=12)
    assert.equal(r.bitstreamBytes,104090)
    assert.deepEqual(r.utilization.ICESTORM_RAM,{used:15,available:30})
    assert.deepEqual(r.utilization.ICESTORM_LC,{used:724,available:5280})
    assert.match(r.bitstreamSha256,/^[0-9a-f]{64}$/)
  }
  const edges=gunzipSync(bytes('validation/observer-edges.gz'))
  assert.equal(digest(edges),data.edgesSha256)
  assert.equal(edges.length,data.board.edges*4)
  const stream=observerWire(edges)
  assert.ok(stream.equals(out['expected.bin']))
  const {rows,engine}=prepareObserver(stream)
  assert.deepEqual(summary.counts,[0,1,2,3].map(k=>rows.filter(r=>r.status===k).length))
  return {...data.rtl,edges:data.board.edges,branches:observerBranches(engine),
    fmax:data.routes.map(r=>r.achievedMHz)}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(verifyObserver())

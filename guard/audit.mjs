import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {guardFiles} from './generate.mjs'
import {vectors} from './vectors.mjs'
import {prepareGuard} from '../src/guard.mjs'

const digest=b=>createHash('sha256').update(b).digest('hex')
const bytes=name=>readFileSync(new URL('../'+name,import.meta.url))

// Decode the saved wire trace without consulting the ROM or expected
// payload. Check every tick of idle, start, data and stop, not just centers.
export function guardWire(edges){
  if(edges.length%4)throw Error('Broken edge list')
  const stream=Buffer.alloc(8208)
  let state=1,next=0
  for(let tick=0;tick<990000;tick++){
    if(next<edges.length&&tick===edges.readUInt32LE(next)){
      state^=1
      next+=4
    }
    const block=Math.floor((tick-9)/1923),offset=tick-9-block*1923
    if(block<0||block>512||offset>=1920){
      if(!state)throw Error('Guard idle at tick '+tick)
      continue
    }
    const index=16*block+Math.floor(offset/120)
    const bit=Math.floor(offset/12)%10
    if(!bit||bit===9){
      if(state!==(bit===9?1:0))throw Error('Guard framing at tick '+tick)
    }else if(offset%12===0)stream[index]|=state<<(bit-1)
    else if(((stream[index]>>(bit-1))&1)!==state)throw Error('Guard transition inside bit at tick '+tick)
  }
  assert.equal(next,edges.length)
  return stream
}

export function verifyGuard(){
  const report=bytes('validation/guard.json')
  assert.equal(digest(report),'f332d64ce746c98995e4bb01ce0697bdba159609717a3b998ba816f2b27b5f4c')
  const data=JSON.parse(report)
  for(const [name,value] of Object.entries(data.sources))assert.equal(digest(bytes(name)),value,'Stale guard source '+name)
  const {out,summary}=guardFiles()
  for(const [name,value] of Object.entries(out))assert.ok(bytes('guard/'+name).equals(value),name)
  assert.deepEqual(data.reference,vectors())
  for(const [k,x] of Object.entries(data.rtl))assert.equal(data.reference[k],x)
  assert.deepEqual(data.generic,data.rtl)
  assert.deepEqual(data.board,{ticks:990000,bytes:8208,edges:32176,trailing:3495})
  assert.deepEqual(data.boardNetlist,data.board)
  assert.equal(data.synthesis.proofs,8)
  assert.equal(data.synthesis.cells.SB_RAM40_4K,25)
  assert.deepEqual(data.routes.map(r=>r.seed),[1,2,3])
  for(const r of data.routes){
    assert.equal(r.constraintMHz,12)
    assert.ok(r.achievedMHz>=12)
    assert.equal(r.bitstreamBytes,104090)
    assert.deepEqual(r.utilization.ICESTORM_RAM,{used:25,available:30})
    assert.deepEqual(r.utilization.ICESTORM_LC,{used:470,available:5280})
    assert.match(r.bitstreamSha256,/^[0-9a-f]{64}$/)
  }
  const edges=gunzipSync(bytes('validation/guard-edges.gz'))
  assert.equal(digest(edges),data.edgesSha256)
  assert.equal(edges.length,data.board.edges*4)
  const stream=guardWire(edges)
  assert.ok(stream.equals(out['expected.bin']))
  const families=JSON.parse(gunzipSync(bytes('robust/fits.gz'))).families
  const {rows}=prepareGuard(families,stream)
  assert.deepEqual(summary.counts,[0,1,2,3,4,5].map(k=>rows.filter(r=>r.decoded.status===k).length))
  assert.deepEqual(rows.filter(r=>r.overclaim).map(r=>r.settings.frame),[5])
  assert.deepEqual([data.reference.singles,data.reference.doubles,data.reference.substitutions],[44082,661230,15642])
  return {...data.rtl,edges:data.board.edges,overclaims:summary.overclaims,
    fmax:data.routes.map(r=>r.achievedMHz)}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(verifyGuard())

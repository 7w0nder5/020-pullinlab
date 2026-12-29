import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {gateFiles} from './generate.mjs'
import {gateVectors} from './vectors.mjs'
import {gateHistogram,gateTotals} from './rounding.mjs'
import {voltageTables} from '../packed/generate.mjs'

const digest=b=>createHash('sha256').update(b).digest('hex')
const bytes=name=>readFileSync(new URL('../'+name,import.meta.url))
export function gateTransitions(frame){
  assert.equal(frame.length,4112)
  const out=[]
  let state=1,t=9
  for(let i=0;i<frame.length;i++){
    if(i!==0&&i%16===0)t+=2+frame.readUInt16BE(i+14)
    for(let b=-1;b<9;b++){
      const bit=b<0?0:b===8?1:(frame[i]>>b)&1
      if(bit!==state)out.push(t)
      state=bit
      t+=12
    }
  }
  assert.equal(t,679046)
  return out
}

export function gateStatistics(){
  const raw=bytes('gate/rounding.gz')
  assert.equal(digest(raw),'688f4804caedb379b9c6b57f5c4bc9805a715b77cdba54d01ec97b2a1f80f534')
  const {source,...grid}=JSON.parse(gunzipSync(raw))
  assert.equal(source,digest(bytes('gate/rounding.py')))
  const totals=gateTotals(grid,voltageTables())
  return {grid,totals}
}
export function verifyGate(){
  const report=bytes('gate/hardware.json')
  assert.equal(digest(report),'af818e4a33397b82d1a648f9ff2a261411cd60a2445ee159f5c707329a08f987')
  const data=JSON.parse(report)
  for(const [name,value] of Object.entries(data.sources))assert.equal(digest(bytes(name)),value,name)
  const {out}=gateFiles()
  for(const [name,value] of Object.entries(out))assert(bytes('gate/'+name).equals(value),name)
  assert.deepEqual(data.reference,gateVectors())
  assert.deepEqual(data.rtl,{cycles:1924204,outputs:33192,high:749109})
  assert.deepEqual(data.generic,data.rtl)
  assert.deepEqual(data.board,{ticks:800000,bytes:4112,edges:16234,trailing:120954})
  assert.deepEqual(data.boardNetlist,data.board)
  assert.equal(data.synthesis.proofs,13)
  assert.equal(data.synthesis.cells.SB_RAM40_4K,29)
  assert.deepEqual(data.routes.map(r=>r.seed),[1,2,3])
  for(const r of data.routes){
    assert.equal(r.constraintMHz,12)
    assert(r.achievedMHz>=12)
    assert.equal(r.bitstreamBytes,104090)
    assert.deepEqual(r.utilization.ICESTORM_RAM,{used:29,available:30})
    assert.deepEqual(r.utilization.ICESTORM_LC,{used:1093,available:5280})
    assert.match(r.bitstreamSha256,/^[0-9a-f]{64}$/)
  }
  const edges=gateTransitions(out['expected.bin'])
  const raw=Buffer.alloc(edges.length*4)
  edges.forEach((v,i)=>raw.writeUInt32LE(v,4*i))
  assert(raw.equals(gunzipSync(bytes('gate/edges.gz'))))
  assert.equal(digest(raw),data.edgesSha256)
  const {grid,totals}=gateStatistics()
  assert.deepEqual(grid,gateHistogram())
  for(const key of ['checked','floor','noTail']){
    assert(grid[key].every(n=>Number.isSafeInteger(n)&&n>=0))
    assert.equal(grid[key].reduce((s,n)=>s+n,0),grid.triples)
  }
  const sums=['checked','floor','noTail'].map(k=>totals.reduce((n,r)=>n+r[k],0))
  assert.deepEqual(sums,[1346860398713252,330091105232,2302845932892])
  assert.equal(grid.floor[0],696200)
  for(const v of voltageTables())assert(v[0]===24000&&v[1]===24000)
  const lost=grid.floor[0]*8*24000
  assert.equal(lost,133670400000)
  assert.equal(sums[1]-lost,196420705232)
  return {...data.rtl,edges:edges.length,fmax:data.routes.map(r=>r.achievedMHz),triples:grid.triples,sums,lost}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(verifyGate())

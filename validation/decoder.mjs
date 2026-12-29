import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {decoderFiles} from '../decoder/generate.mjs'
import {decoderTable} from '../src/decoder.mjs'
import {decoderReading,decoderSequence} from '../src/decoder-study.mjs'

const digest=b=>createHash('sha256').update(b).digest('hex')
const bytes=name=>readFileSync(new URL('../'+name,import.meta.url))
export function verifyDecoder(){
  const report=bytes('validation/decoder.json')
  assert.equal(digest(report),'38caa3f388666c4c4cac3362f0af2506097fc14f9695ef8919882e28e0523999')
  const data=JSON.parse(report)
  for(const [name,value] of Object.entries(data.sources))assert.equal(digest(bytes(name)),value,'Stale decoder source '+name)
  const {out,summary}=decoderFiles()
  for(const [name,value] of Object.entries(out))assert.ok(bytes('decoder/'+name).equals(value),name)
  assert.equal(data.reference.precision,55)
  assert.equal(data.reference.sha256,summary.files['expected.bin'])
  assert.deepEqual(data.rtl,{cycles:1763376,requests:341184,accepted:3636,shortRange:7792,longRange:7379,
    inconsistent:322377,tail:6,stalls:57428})
  assert.deepEqual(data.generic,data.rtl)
  assert.deepEqual(data.board,{ticks:5400000,bytes:29096,edges:152466,trailing:296986})
  assert.deepEqual(data.boardNetlist,data.board)
  assert.equal(data.synthesis.proofs,4)
  assert.equal(data.synthesis.cells.SB_RAM40_4K,17)
  assert.deepEqual(data.routes.map(r=>r.seed),[1,2,3])
  for(const r of data.routes){
    assert.equal(r.constraintMHz,12)
    assert.ok(r.achievedMHz>=12)
    assert.equal(r.bitstreamBytes,104090)
    assert.deepEqual(r.utilization.ICESTORM_RAM,{used:17,available:30})
  }
  const table=decoderTable()
  const stream=out['expected.bin'],sequence=decoderSequence(stream)
  const edges=gunzipSync(bytes('validation/decoder-edges.gz'))
  assert.equal(digest(edges),data.edgesSha256)
  assert.equal(edges.length,data.board.edges*4)
  // Compare the complete tick trace reconstructed from archived TX
  // transitions to the waveform timed from each row's request ordinal.
  const trace=new Uint8Array(data.board.ticks).fill(1)
  const word=(offset,tick)=>{
    for(const byte of stream.subarray(offset,offset+8)){
      trace.fill(0,tick,tick+12)
      tick+=12
      for(let bit=0;bit<8;bit++,tick+=12)if(!(byte>>bit&1))trace.fill(0,tick,tick+12)
      tick+=12
    }
  }
  word(0,9)
  for(const frame of sequence.rows){
    const {first,second,id,tick,offset}=frame
    const r=decoderReading(table,sequence,{first,second,stalls:id%16})
    assert.equal(r.frame,frame)
    assert.equal(r.steps.filter(s=>s.response&&!s.take).length,id%16)
    word(offset,tick)
  }
  const end=sequence.rows.at(-1).tick+960
  assert.equal(trace.length-end+1,data.board.trailing)
  let state=1,j=0
  for(let i=0;i<trace.length;i++){
    if(j<edges.length&&i===edges.readUInt32LE(j)){
      state^=1
      j+=4
    }
    if(trace[i]!==state)assert.fail('Decoder TX tick '+i)
  }
  assert.equal(j,edges.length)
  return {transactions:data.rtl.requests,pairs:summary.rectangle,accepted:summary.accepted,
    tail:summary.tailCount,roundedOnly:summary.falsePairs.length,ticks:trace.length,edges:j/4,
    fmax:data.routes.map(r=>r.achievedMHz)}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(verifyDecoder())

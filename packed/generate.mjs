import {readFileSync,writeFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {pulseLimit,pulseBudget,pulseStudy} from '../src/pulse.mjs'
import {PACKED_PROFILES,packedLookup,packedReplayItem,packedPacket} from './model.mjs'

const bytes=f=>readFileSync(new URL('../'+f,import.meta.url))
const sha=b=>createHash('sha256').update(b).digest('hex')
export function voltageTables(){
  const families=JSON.parse(gunzipSync(bytes('pulse/mechanical.gz')))
  const refit=JSON.parse(bytes('validation/refit.json'))
  return PACKED_PROFILES.map(profile=>{
    const {pct,shuntPct}=profile
    const {chosen:{joint:{energy}}}=pulseStudy(refit,families,{...profile,mv:0,width:0})
    return Array.from({length:8193},(_,w)=>Math.min(24000,pulseLimit(energy,pulseBudget(pct,shuntPct,w))??24000))
  })
}

// Merge equal streams, remove contained ones and join exact suffix/prefix
// overlaps, longest first. This is a deterministic packing heuristic.
export function overlapPack(streams){
  const strings=[...new Set(streams.filter(r=>r.length).map(r=>r.join(',')))]
  const pieces=strings.map(s=>s.split(',')).filter(r=>!strings.some(t=>
    t.length>r.length*5-1&&(','+t+',').includes(','+r.join(',')+',')))
  const kept=pieces.reduce((n,r)=>n+r.length,0)
  for(let k=23;k>0;k--){
    for(let i=0;i<pieces.length;i++){
      const r=pieces[i]
      if(r.length<=k)continue
      const other=pieces.findIndex((s,j)=>j!==i&&s.length>k&&s.slice(0,k).every((v,l)=>r[r.length-k+l]===v))
      if(other===-1)continue
      r.push(...pieces[other].slice(k))
      pieces[other]=[]
      i--
    }
  }
  const list=pieces.flat()
  const search=','+list.join(',')+','
  const offsets=streams.map(row=>{
    if(!row.length)return 0
    const i=search.indexOf(','+row.join(',')+',')
    assert(i>=0&&i%5===0)
    return i/5
  })
  return {words:list.map(s=>parseInt(s,16)),offsets,kept,unique:strings.length}
}
const hex=(n,k)=>n.toString(16).padStart(k,'0')
export function packTables(tables){
  const streams=[],blocks=[]
  for(const v of tables)for(let a=0;a<8192;a+=64){
    const d=Array.from({length:64},(_,i)=>v[a+i]-v[a+i+1])
    const bias=Math.min(...d)
    const depth=Math.ceil(Math.log2(Math.max(...d)-bias+1))
    assert(bias>=0&&bias<64&&depth<=6)
    const row=[]
    for(let bit=0;bit<depth;bit++)for(let lane=0;lane<4;lane++){
      let mask=0
      for(let i=0;i<16;i++)mask|=(((d[lane*16+i]-bias)>>bit)&1)<<i
      row.push(hex(mask,4))
    }
    streams.push(row)
    blocks.push({base:v[a],bias,depth})
  }
  const {words,offsets,kept,unique}=overlapPack(streams)
  assert(blocks.length===1024&&words.length<=4096)
  blocks.forEach((b,i)=>b.offset=offsets[i])
  const stats={raw:streams.flat().length,kept,unique,packed:words.length,
    depth:Array.from({length:7},(_,d)=>blocks.filter(x=>x.depth===d).length)}
  return {blocks,words,stats}
}
export function packedFiles(){
  const tables=voltageTables(),data=packTables(tables)
  const {blocks,words,stats}=data
  const memory=blocks.map(({base,bias,depth,offset})=>base*2097152+bias*32768+depth*4096+offset)
  const stream=[...words,...Array(4096-words.length).fill(0)]
  const replay=[]
  const wire=Buffer.alloc(8208)
  wire.write('PL20P001',0,'ascii')
  ;[512,8,8193,64].forEach((v,i)=>wire.writeUInt16BE(v,8+2*i))
  for(let j=0;j<512;j++){
    const {profile,width,mv}=packedReplayItem(data,j)
    replay.push(profile*536870912+width*32768+mv)
    packedPacket(data,j).forEach((v,i)=>wire.writeUInt16BE(v,16+16*j+2*i))
  }
  let checked=0
  for(const [p,v] of tables.entries())for(const [w,mv] of v.entries()){
    const a=packedLookup(data,p,w,mv)
    assert.equal(a.limit,mv)
    assert(a.proved&&!packedLookup(data,p,w,mv+1).proved)
    checked++
  }
  const image=(values,k)=>Buffer.from(values.map(v=>hex(v,k)).join('\n')+'\n')
  const out={'blocks.hex':image(memory,9),'stream.hex':image(stream,4),'replay.hex':image(replay,8),'expected.bin':wire}
  const summary={schema:1,profiles:PACKED_PROFILES,stats,checked,hashes:Object.fromEntries(
    Object.entries(out).map(([k,v])=>[k,sha(v)]))}
  out['generation.json']=Buffer.from(JSON.stringify(summary,null,2)+'\n')
  return {tables,out,data,summary}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const args=process.argv.slice(2)
  if(args.length!==1||!['--check','--write'].includes(args[0]))throw Error('Use --check or --write')
  const {out,summary}=packedFiles()
  for(const [k,v] of Object.entries(out)){
    if(args[0]==='--write')writeFileSync(new URL(k,import.meta.url),v)
    else assert(bytes('packed/'+k).equals(v),k)
  }
  console.log(summary)
}

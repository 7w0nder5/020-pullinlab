import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import {readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {guardBounds,guardAddress,guardEncode,guardLookup} from './model.mjs'

const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const hex=(words,n)=>Buffer.from(words.map(x=>x.toString(16).padStart(n,'0')).join('\n')+'\n')

export function archivedLimits(){
  const records=JSON.parse(gunzipSync(readFileSync(new URL('../robust/fits.gz',import.meta.url))))
  return guardBounds(records.families)
}
export function guardMasks(){
  const masks=[0]
  for(let i=0;i<31;i++)masks.push(1<<i)
  for(let i=0;i<31;i++)for(let j=i+1;j<31;j++)masks.push((1<<i)|(1<<j))
  return masks
}
export function guardReplay(bounds){
  const rows=[]
  const addr=guardAddress('stretch',240,67)
  const limit=bounds[addr]
  assert.equal(limit,9957)
  function row(request,mv,flips=0,source=request){rows.push({request,source,mv,flips})}
  row(addr,limit)
  row(addr,limit+1)
  row(addr,limit,4)
  row(addr,limit,5)
  row(addr,limit,0,addr+1)
  row(addr,limit+1,25) // Positions 1,4,5 flip bit 1 undetected by the five check columns.
  row(addr,limit,3|(1<<27))
  row(addr,limit,0,2047)
  row(1422,0)
  row(addr,12001)
  row(addr,limit,guardEncode(addr,limit)^guardEncode(addr,12001))
  row(0,0)
  row(1421,12000)
  row(addr,0,3)
  row(addr,limit,1<<30,addr-1)
  for(const [k,mask] of guardMasks().entries()){
    const index=(k*919+83)%1422
    row(index,bounds[index]+(k&1),mask)
  }
  assert.equal(rows.length,512)
  return rows
}

export function guardFiles(){
  const bounds=archivedLimits()
  const words=Array.from({length:2048},(_,i)=>i<1422?guardEncode(i,bounds[i]):guardEncode(2047,0))
  const rows=guardReplay(bounds),packed=[]
  const expected=Buffer.alloc((rows.length+1)*16)
  expected.write('PL20G001',0,'ascii')
  const put=(base,values)=>values.forEach((v,k)=>expected.writeUInt16BE(v,base+2*k))
  put(8,[rows.length,bounds.length,31,1])
  const counts=[0,0,0,0,0,0]
  let provedCount=0,overclaims=0
  for(const [id,{request,source,mv,flips}] of rows.entries()){
    packed.push((BigInt(request)<<56n)|(BigInt(source)<<45n)|(BigInt(mv)<<31n)|BigInt(flips))
    const {status,syndrome,odd,limit,proved}=guardLookup(bounds,request,source,mv,flips)
    counts[status]++
    if(proved)provedCount++
    if(proved&&(request>=1422||mv>bounds[request])){assert.equal(id,5);overclaims++}
    put((id+1)*16,[id,request,source,mv,flips>>>16,flips&65535,limit,
      (syndrome<<5)|(odd<<4)|(status<<1)|Number(proved)])
  }
  assert.equal(overclaims,1)
  const out={'bounds.hex':hex(words,8),'replay.hex':hex(packed,17),'expected.bin':expected}
  const summary={schema:1,header:'PL20G001',records:rows.length,counts,provedCount,overclaims,
    files:Object.fromEntries(Object.entries(out).map(([k,v])=>[k,hash(v)]))}
  out['generation.json']=Buffer.from(JSON.stringify(summary,null,2)+'\n')
  return {out,summary}
}


if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2)
  if(args.length!==1||!['--check','--write'].includes(args[0]))throw Error('Use --check or --write')
  const {out,summary}=guardFiles()
  for(const [name,bytes] of Object.entries(out)){
    const path=new URL(name,import.meta.url)
    if(args[0]==='--write')writeFileSync(path,bytes)
    else assert.ok(bytes.equals(readFileSync(path)),name+' changed')
  }
  console.log(JSON.stringify(summary))
}

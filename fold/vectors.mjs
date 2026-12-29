import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {archivedLimits,guardReplay} from '../guard/generate.mjs'
import {foldLookup} from './model.mjs'

export function vectors(save=false){
  const bounds=archivedLimits()
  const buffer=Buffer.alloc(14*1200000)
  let cycles=0,outputs=0,singles=0,doubles=0,substitutions=0,aborted=0
  function clock(request,source,mv,mask,status,limit,syndrome=0,odd=0,valid=true,reset=false){
    const proved=status<2&&mv<=limit
    const p=cycles*14
    buffer.writeUInt16BE((reset<<15)|(valid<<14)|request,p)
    buffer.writeUInt16BE(source,p+2)
    buffer.writeUInt16BE(mv,p+4)
    buffer.writeUInt32BE(mask,p+6)
    buffer.writeUInt16BE(limit,p+10)
    buffer.writeUInt16BE((syndrome<<5)|(odd<<4)|(status<<1)|Number(proved),p+12)
    cycles++
    if(valid&&!reset)outputs++
  }
  const idle=(reset=false)=>clock(0,0,0,0,0,0,0,0,false,reset)
  idle(true)
  // Derive the verdict from the injected positions, independently of the
  // ECC decoder. Rotate the comparator boundary and include zero on rejects.
  const column=k=>k===31?0:k
  for(const [request,v] of bounds.entries()){
    clock(request,request,v,0,0,v)
    clock(request,request,v+1,0,0,v)
    for(let i=1;i<=31;i++){
      const first=1<<(i-1)
      clock(request,request,v+((i+request)&1),first,1,v,column(i),1)
      singles++
      for(let j=i+1;j<=31;j++){
        clock(request,request,(i+j)&1?0:v,first|(1<<(j-1)),2,0,column(i)^column(j))
        doubles++
      }
    }
    for(let i=0;i<11;i++){
      const source=request^(1<<i)
      clock(request,source,0,0,3,0)
      substitutions++
    }
    clock(request,request,12001,0,4,0)
    if(request%19===0)idle()
    if(request%47===0){
      clock(request,request,0,0,0,v)
      idle(true)
      aborted++
      outputs--
    }
  }
  for(let address=1422;address<2048;address++)clock(address,address,0,0,4,0)
  // An ordered triple either has the missing column or is mapped
  // to a tag mismatch. Only zero-syndrome quadruples reach the tag.
  const targets=[0,1,78,79,710,711,790,935,936,1421]
  let triples=0,quads=0,tagRejects=0
  for(const request of targets){
    for(let i=1;i<=29;i++)for(let j=i+1;j<=30;j++)for(let k=j+1;k<=31;k++){
      const mask=(1<<(i-1))|(1<<(j-1))|(1<<(k-1))
      const loc=i^j^column(k)
      clock(request,request,0,mask,loc===31?2:3,0,loc,1)
      if(loc!==31)tagRejects++
      triples++
      for(let p=k+1;p<=31;p++){
        const s=loc^column(p)
        clock(request,request,bounds[request],mask|(1<<(p-1)),s?2:3,0,s)
        if(!s)tagRejects++
        quads++
      }
    }
  }
  // Repeat the identical serial stimuli, including the deliberately
  // substituted over-range payload in frame 10 of the original replay.
  for(const {request,source,mv,flips} of guardReplay(bounds)){
    const {status,limit,syndrome,odd}=foldLookup(bounds,request,source,mv,flips)
    clock(request,source,mv,flips,status,limit,syndrome,odd)
  }
  idle()
  idle()
  const bytes=buffer.subarray(0,cycles*14)
  assert.equal(bytes.length,cycles*14)
  if(save){
    mkdirSync(new URL('../out/fold/',import.meta.url),{recursive:true})
    writeFileSync(new URL('../out/fold/stim.bin',import.meta.url),bytes)
  }
  return {cycles,outputs,singles,doubles,substitutions,aborted,targets,triples,quads,tagRejects,sha256:createHash('sha256').update(bytes).digest('hex')}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(JSON.stringify(vectors(true)))

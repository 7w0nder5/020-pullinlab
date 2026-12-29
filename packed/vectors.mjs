import {createHash} from 'node:crypto'
import {mkdirSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {packedFiles} from './generate.mjs'

export function vectors(save=false,bundle=packedFiles()){
  const {tables}=bundle
  const buffer=Buffer.alloc(8*1600000)
  const times={}
  let cycles=0,outputs=0,invalid=0,ignored=0,aborted=0
  function tick(request,{valid=true,reset=false,ready=false,response=false,bad=false,proved=false,limit=0,latency=0}={}){
    const p=cycles++*8
    buffer.writeUInt32BE(request,p)
    buffer[p+4]=(reset<<7)|(valid<<6)|(ready<<5)|(response<<4)|(bad<<3)|(proved<<2)
    buffer[p+5]=latency
    buffer.writeUInt16BE(limit,p+6)
    if(response){outputs++;if(bad)invalid++}
  }
  // Use the uncompressed mathematical tables to derive both limit and
  // number of planes. Do not consult descriptors or masked prefix counts.
  function query(profile,width,mv,cancel=0){
    const request=profile*536870912+width*32768+mv
    const bad=width>8192||mv>24000
    const v=tables[profile]
    const limit=bad?0:v[width]
    let delay=1
    if(!bad&&width){
      const i=Math.floor((width-1)/64)*64
      let lo=Infinity,hi=0
      for(let k=i;k<i+64;k++){
        lo=Math.min(lo,v[k]-v[k+1])
        hi=Math.max(hi,v[k]-v[k+1])
      }
      if(hi!==lo)delay=2+4*Math.ceil(Math.log2(hi-lo+1))
    }
    tick(request)
    for(let j=1;j<=delay;j++){
      if(cancel===j){
        tick(0xffffffff,{reset:true})
        aborted++
        return
      }
      const valid=cycles%3!==0
      if(valid)ignored++
      const noise=(0xffffffff-request+Math.imul(j,1234567))>>>0
      if(j===delay){
        tick(noise,{valid,ready:true,response:true,bad,proved:!bad&&mv<=limit,limit,latency:delay})
        times[delay]=(times[delay]??0)+1
      }else tick(noise,{valid})
    }
  }
  tick(0xffffffff,{reset:true})
  for(const [id,row] of tables.entries()){
    for(const [w,limit] of row.entries()){
      query(id,w,limit)
      query(id,w,limit+1)
      if(w%127===0)tick(0,{valid:false,ready:true})
    }
    for(let w=8193;w<=16383;w++)query(id,w,0)
  }
  for(let mv=24001;mv<=32767;mv++)query(mv%8,mv%8193,mv)
  const deep=bundle.data.blocks.findIndex(b=>b.depth===6)
  assert(deep>=0)
  for(let j=1;j<=26;j++){
    query(deep>>7,64*(deep%128)+64,0,j)
    query(0,1024,14761)
  }
  tick(0,{valid:false,ready:true})
  const bytes=buffer.subarray(0,cycles*8)
  assert.equal(bytes.length,cycles*8)
  if(save){
    mkdirSync(new URL('../out/packed/',import.meta.url),{recursive:true})
    writeFileSync(new URL('../out/packed/stim.bin',import.meta.url),bytes)
  }
  return {cycles,outputs,invalid,ignored,aborted,times,sha256:createHash('sha256').update(bytes).digest('hex')}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(vectors(true)))

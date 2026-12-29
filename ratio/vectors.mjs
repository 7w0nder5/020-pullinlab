import {mkdirSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {ratioReference,ratioPage,ratioFrames,ratioMasks} from './generate.mjs'
import {ratioDecision,RATIO_PAGE} from './model.mjs'

export function ratioVectors(save=false){
  const rows=ratioReference(),{words}=ratioPage(RATIO_PAGE,rows)
  const raw=Buffer.alloc(26*800000)
  let cycles=0,outputs=0,requests=0,aborted=0,edges=0
  const counts=[0,0,0,0,0,0]
  const idle={profile:7,ticks:8191,tail:63,rc:0,mv:32767}
  function record({profile,ticks,tail,rc,mv},swap,fault,flags,ready,status,syndrome,left,right){
    const off=26*cycles++
    raw.writeUInt32BE(profile*536870912+ticks*65536+tail*1024+(rc>>4),off)
    raw.writeUInt32BE((rc&15)*268435456+mv*8192+swap*4+flags,off+4)
    raw.writeUIntBE(Number(fault),off+8,6)
    raw[off+14]=ready*128+(status?64:0)+status*8
    raw.writeUIntBE(syndrome,off+15,3)
    raw.writeUInt32BE(left,off+18)
    raw.writeUInt32BE(right,off+22)
    if(status){outputs++;counts[status]++}
  }
  function reset(){record(idle,2047,0n,3,0,0,0,0,0)}
  function send(req,swap=0,fault=0n,stop=0){
    requests++
    const {profile,mv,rc,ticks,tail}=req
    const word=words[((profile<<8)|(mv&255))^swap]^fault
    const {decoded:{a,b,syndrome},status}=ratioDecision(req,word)
    if(ticks&&rc&&(mv>>8)===RATIO_PAGE){
      if(swap===1776&&fault===ratioMasks[3]){
        assert.equal(syndrome,0)
        assert.equal(status,1)
        assert.equal(mv,14592)
        assert((ticks+tail)*6703>rc*6794)
      }else if(fault||swap)assert.equal(status,4)
      else{
        const [p,q]=rows[profile*24000+mv-1]
        const n=ticks+tail
        assert.equal(status,n>8*rc?5:n*q<=rc*p?1:2)
      }
    }else assert.equal(status,3)
    record(req,swap,fault,1,0,0,0,0,0)
    for(let t=1;t<=16;t++){
      if(stop===t){aborted++;reset();return}
      const bits=Math.min(14,t-1),n=ticks+tail
      // Compute both products directly from the captured prefix.
      const L=(n>>(14-bits))*b,R=(rc>>(14-bits))*a
      record(idle,2047,281474976710655n,1,+(t===16),t===16?status:0,syndrome,L,R)
    }
    if((requests&7)===0)record(idle,0,0n,0,1,0,syndrome,(ticks+tail)*b,rc*a)
  }
  reset()
  for(const {request,swap,mask} of ratioFrames(words))send(request,swap,ratioMasks[mask])
  for(let i=0;i<2048;i++){
    const profile=i>>8,mv=RATIO_PAGE*256+(i&255)
    const [p,q]=rows[profile*24000+mv-1]
    const rc=Math.min(16383,Math.floor(8253*q/p))
    const n=Math.floor(p*rc/q)
    assert(n>=1&&n<8254)
    for(const total of [n,n+1]){
      const tail=Math.min(63,total-1)
      send({profile,mv,ticks:total-tail,tail,rc})
      edges++
    }
    send({profile,mv,ticks:8191,tail:63,rc:16383})
    send({profile,mv,ticks:8191,tail:63,rc:1})
    send({profile,mv,ticks:1+(i*3733)%8191,tail:i%64,rc:1+(i*7919)%16383})
  }
  const first=ratioFrames(words)[0].request
  for(let i=0;i<48;i++){
    send(first,0,1n<<BigInt(i))
    for(let j=i+1;j<48;j++){
      const two=(1n<<BigInt(i))|(1n<<BigInt(j))
      send(first,0,two)
      for(let k=j+1;k<48;k++)send(first,0,two|(1n<<BigInt(k)))
    }
  }
  for(let k=1;k<=2047;k++){
    send(first,k)
    let bits=0n
    for(let i=0;i<3;i++){
      bits|=1n<<BigInt((k+i*13)%48)
      send(first,k,bits)
    }
  }
  for(let t=1;t<=16;t++)send(first,0,0n,t)
  for(const patch of [{rc:0},{ticks:0},{mv:0},{mv:32767},{mv:14591},{mv:14848}])send({...first,...patch})
  reset()
  const buf=raw.subarray(0,cycles*26)
  assert.equal(outputs+aborted,requests)
  if(save){
    mkdirSync(new URL('../out/ratio/',import.meta.url),{recursive:true})
    writeFileSync(new URL('../out/ratio/stim.bin',import.meta.url),buf)
  }
  return {cycles,outputs,passes:counts[1],faults:counts[4],counts,requests,aborted,edges,
    sha256:createHash('sha256').update(buf).digest('hex')}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(ratioVectors(true)))

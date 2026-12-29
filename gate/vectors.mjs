import {mkdirSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {packedFiles} from '../packed/generate.mjs'
import {gateFrames,gatePlan} from './model.mjs'

export function gateVectors(save=false){
  const {tables,data}=packedFiles()
  const buffer=Buffer.alloc(16*3000000)
  let cycles=0,outputs=0,resets=0,high=0,completed=0,interrupted=0,stale=0,requests=0
  const counts=[0,0,0,0,0,0],widths=new Set()
  const zero={width:0,limit:0,delivered:0,age:0}
  let last=zero
  function tick(r,flags,ready,drive,status,values){
    const {profile,ticks,tail,rc,mv}=r
    const p=cycles++*16
    buffer.writeUInt32BE(profile*536870912+ticks*65536+tail*1024+(rc>>4),p)
    buffer.writeUInt32BE((rc&15)*268435456+mv*8192+flags,p+4)
    buffer[p+8]=ready*128+drive*64+(status>0)*32+status*4
    // Width and limit have three spare high bits for the delivery count.
    // The last three bytes carry its low ten bits and the full age.
    buffer.writeUInt16BE(values.width,p+9)
    buffer.writeUInt16BE(values.limit,p+11)
    buffer.writeUIntBE((values.delivered%1024)*16384+values.age,p+13,3)
    buffer[p+9]|=(values.delivered>>11)<<6
    buffer[p+11]|=((values.delivered>>10)&1)<<7
    high+=drive
    if(status>0){outputs++;counts[status]++}
    last=values
  }
  const noise={profile:7,ticks:8191,tail:63,rc:0,mv:32767}
  function reset(){
    tick(noise,14,0,0,0,zero)
    resets++
  }
  // Independent expected times come from uncompressed limit tables and
  // integer ratio comparisons, without simulating the divider feedback.
  function query(r,resetAt=0){
    const {profile,ticks,tail,rc,mv,cancel}=r
    const row=tables[profile]
    let a=0,b=8193
    while(b-a>1){
      const mid=(a+b)>>1
      if(mid*rc>=(ticks+tail)*1024)b=mid
      else a=mid
    }
    const width=!rc||b>8192?16383:!ticks&&!tail?0:b
    const bad=ticks===0||mv===0||mv>24000||width>8192
    const bound=bad?0:row[width]
    let decision=25
    if(!bad){
      const start=64*Math.floor((width-1)/64)
      let lo=Infinity,hi=0
      for(let k=start;k<start+64;k++){
        const d=row[k]-row[k+1]
        lo=Math.min(lo,d);hi=Math.max(hi,d)
      }
      const depth=Math.ceil(Math.log2(1+hi-lo))
      decision=26+(depth?2+depth*4:1)
      widths.add(width)
    }
    const allow=!bad&&mv<=bound
    const end=decision+(allow?ticks:0)
    const abort=cancel!==0&&(cancel<end||!allow&&cancel===end)
    const stop=abort?cancel:end
    const status=abort?4:bad?3:allow?1:2
    const oracle=gatePlan(data,r)
    assert.deepEqual([oracle.status,oracle.end,oracle.decision,oracle.wire],[status,stop,decision,width])
    tick(noise,6,0,0,0,last)
    tick(noise,4,0,0,0,last)
    tick(noise,2,1,0,0,last)
    tick(r,6,0,0,0,zero)
    requests++
    let delivered=0
    for(let t=1;t<=stop;t++){
      if(resetAt===t){reset();interrupted++;return}
      const cancelHere=cancel===t
      const drive=Number(allow&&t>=decision&&t<stop)
      delivered+=drive
      const fields={width:t<25||t===25&&cancelHere?0:width,
        limit:t<decision||t===decision&&cancelHere?0:bound,delivered,age:t}
      const competing=Number((cycles&3)!==1)
      stale+=competing
      tick(noise,competing*4+2*((cycles>>1)&1)+Number(cancelHere),0,drive,t===stop?status:0,fields)
    }
    if(status===1){assert.equal(delivered,ticks);completed++}
    assert.deepEqual([last.width,last.limit,last.delivered],[oracle.widthOut,oracle.limit,oracle.high])
  }
  reset()
  for(const {request} of gateFrames(data))query(request)
  for(let width=1;width<=8192;width++){
    const profile=width%8
    const mv=tables[profile][width]
    const r={profile,ticks:Math.min(width,8191),tail:width===8192?1:0,rc:1024,mv,cancel:55}
    query(r)
    query({...r,mv:mv+1,cancel:0})
  }
  for(let rc=0;rc<=16383;rc++){
    query({profile:rc%8,ticks:1+(rc*71)%8191,tail:(rc*11)%64,rc,mv:1+(rc*937)%24000,cancel:59})
  }
  const r={profile:0,ticks:593,tail:0,rc:1024,mv:23967,cancel:0}
  for(let t=1;t<=55;t++){
    query({...r,cancel:t})
    query({...r,mv:23968,cancel:t})
    query({...r,rc:0,cancel:t})
    query(r,t)
  }
  for(const cancel of [644,645,646])query({...r,cancel})
  query({...r,cancel:0},645)
  tick(noise,6,0,0,0,last)
  reset()
  assert.equal(widths.size,8192)
  const raw=buffer.subarray(0,cycles*16)
  assert.equal(raw.length,cycles*16)
  if(save){
    mkdirSync(new URL('../out/gate/',import.meta.url),{recursive:true})
    writeFileSync(new URL('../out/gate/stim.bin',import.meta.url),raw)
  }
  return {cycles,outputs,requests,high,completed,counts,interrupted,resets,stale,
    widths:widths.size,sha256:createHash('sha256').update(raw).digest('hex')}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(gateVectors(true)))

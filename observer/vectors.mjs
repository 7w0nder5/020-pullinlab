import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {openSync,writeSync,readFileSync,closeSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import {prepareEnvelope,envelopeTrack} from '../src/envelope.mjs'
import {emptyState,endpoints,nextObservation,observerStimuli} from './generate.mjs'

export function vectors(path){
  const engine=prepareEnvelope(),hash=createHash('sha256')
  const fd=path?openSync(path,'w'):null
  const buffer=Buffer.alloc(12*4096)
  let cursor=0
  function flush(){
    const bytes=buffer.subarray(0,cursor)
    hash.update(bytes)
    if(fd!==null)for(let n=0;n<cursor;)n+=writeSync(fd,bytes,n,cursor-n)
    cursor=0
  }
  const stats={cycles:0,requests:0,resets:0,cancelled:0,bubbles:0,outputs:0,pairs:0,
    statuses:[0,0,0,0],divided:0,singleton:0,rectangles:{AB:0,BA:0},traces:0,frames:0}
  let head=emptyState(),pending=null,output={...emptyState(),long:false,pair:false}
  function cycle(code=0,start=false,reverse=false,valid=true,reset=false){
    stats.cycles++
    let response=false
    if(reset){
      stats.resets++
      if(pending)stats.cancelled++
      head=emptyState()
      pending=null
      output={...head,long:false,pair:false}
    }else{
      if(pending){
        output=pending
        response=true
        stats.outputs++
        stats.statuses[output.status]++
        if(output.pair)stats.pairs++
        if(output.ranges.length===2)stats.divided++
        if(output.ranges.some(([lo,hi])=>lo===hi))stats.singleton++
      }
      pending=null
      if(valid){
        head=nextObservation(engine,head,{start,reverse,code})
        pending=head
        stats.requests++
      }else stats.bubbles++
    }
    const flags=(response<<5)|(output.long<<4)|(output.pair<<3)|((output.ranges.length===2)<<2)|output.status
    buffer[cursor]=(reset<<3)|(valid<<2)|(start<<1)|reverse
    buffer.writeUInt16BE(code,cursor+1)
    buffer[cursor+3]=flags
    const bounds=endpoints(output)
    for(let j=0;j<4;j++)buffer.writeUInt16BE(bounds[j],cursor+4+j*2)
    cursor+=12
    if(cursor===buffer.length)flush()
    return head
  }
  cycle(8191,true,true,true,true)
  cycle(625)
  cycle(1811)
  for(const input of observerStimuli())cycle(input.code,input.start,input.reverse)
  for(const reverse of [false,true]){
    const order=reverse?'BA':'AB'
    for(let a=625;a<=1025;a++)for(let b=1023;b<=1856;b++){
      cycle(reverse?b:a,true,reverse)
      const state=cycle(reverse?a:b,false,!reverse)
      const expected=engine.decode(a,b,order).pair
      assert.deepEqual(state.ranges,expected)
      if(expected.length)stats.rectangles[order]++
    }
    for(let code=0;code<8192;code++){
      cycle(code,true,reverse)
      cycle(8191-code,true,!reverse,false)
    }
  }
  const {rows}=JSON.parse(gunzipSync(readFileSync(new URL('../validation/burst-reference.gz',import.meta.url))))
  for(const {samples,order} of rows)for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++){
    const frames=[]
    const reverse=order==='BA'
    for(let j=0;j+1<samples.length;j+=2){
      frames.push({first:samples[j+Number(reverse)][2]+a,second:samples[j+Number(!reverse)][2]+b})
    }
    const track=envelopeTrack(engine,frames,order)
    for(const [j,[,width,code]] of samples.entries()){
      if((stats.cycles%11)===0)cycle(1812,true,!reverse,false)
      const state=cycle(code+(width===1?a:b),j===0,reverse)
      assert.equal(state.long,width===29)
      if(state.pair){
        assert.deepEqual(state.ranges,track[j>>1].forward)
        stats.frames++
      }
    }
    stats.traces++
  }
  // Cancel a pending response on both parity positions and start again
  // immediately, also exercising changes of order during half a frame.
  for(let j=0;j<256;j++){
    cycle(1812,true,true)
    if(j&1)cycle(638)
    cycle(j,true,!!(j&2),!!(j&4),true)
    cycle(1812,j%3===0,true)
    cycle(640,true,false)
    cycle(1812)
    cycle(642)
    cycle(1811)
  }
  cycle(0,false,false,false)
  cycle(8191,true,true,false)
  flush()
  if(fd!==null)closeSync(fd)
  assert.equal(stats.outputs,stats.requests-stats.cancelled)
  assert.equal(stats.frames,94734)
  assert.equal(stats.traces,1170)
  return {...stats,sha256:hash.digest('hex')}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  if(process.argv.length!==2)throw Error('Use node observer/vectors.mjs')
  console.log(JSON.stringify(vectors(new URL('../out/observer/stim.bin',import.meta.url))))
}

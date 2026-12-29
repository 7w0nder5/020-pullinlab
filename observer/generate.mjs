import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import {readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {prepareEnvelope,ENVELOPE_DEFAULT,envelopeTrack} from '../src/envelope.mjs'

const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const hex=(words,n)=>Buffer.from(words.map(x=>x.toString(16).padStart(n,'0')).join('\n')+'\n')
const step=100

function lookup(pulse,base,last,depth){
  assert.equal(Math.min(...pulse.minimum)-1,base)
  assert.equal(Math.max(...pulse.maximum)+1,last)
  const words=new Array(depth).fill(0)
  for(let k=base;k<=last;k++){
    const segments=pulse.support(k)
    assert.ok(segments.length===1||segments.length===2)
    for(const [a,b] of segments)assert.ok(a%step===0&&b%step===0&&a<=b&&a>=0&&b<=800000)
    const [[lo,hi]]=segments
    words[k-base]=(lo/step)*8192+hi/step
    if(pulse.width===29&&(k===1811||k===1812)){
      assert.equal(segments.length,2)
      assert.deepEqual(segments[1],[k===1811?799800:795900,800000])
    }else assert.equal(segments.length,1)
  }
  return hex(words,7)
}

function checkBranches(engine){
  let checks=0,splitPairs=0
  for(let first=625;first<=1025;first++){
    const [[a,b]]=engine.short.support(first)
    for(const second of [1811,1812]){
      const [[,end],[start]]=engine.long.support(second)
      // The previous estimate is a subset of these two bands. Dilation
      // by ten units on either side cannot hit both in the next A band.
      assert.ok(start-end>2000)
      assert.ok(a>end+1000||b<start-1000)
      checks++
      if(engine.decode(first,second,'AB').pair.length===2)splitPairs++
    }
  }
  return {checks,splitPairs}
}

export function observerStimuli(){
  const data=JSON.parse(gunzipSync(readFileSync(new URL('../validation/tube.gz',import.meta.url))))
  const rows=[]
  function group(reverse,values){
    for(const [j,code] of values.entries())rows.push({start:j===0,reverse:reverse&&j===0,code})
  }
  for(const order of ['AB','BA'])group(order==='BA',data.orders[order].readings.map(r=>r[2]))
  group(false,[645,1811,625,1812,626,1811,1024,1028,1024,1024])
  group(true,[1812,625,1811,626,1023,1025])
  group(false,[640,1812,644,1811])
  group(false,[624,1023,625,1812])
  group(true,[1857,625])
  group(false,[1024,1856])
  group(false,[1024])
  group(true,[1024,1024])
  group(false,[8191])
  assert.equal(rows.length,800)
  return rows
}

// Direct propagation of unions. The software reference never assumes
// that a particular update uses one or two hardware lanes.
export function nextObservation(engine,prior,input){
  const {start,reverse,code}=input
  const long=start?reverse:!prior.long
  const pair=!start&&!prior.pair
  const observed=(long?engine.long:engine.short).support(code)
  const travel=long?15000:1000
  const history=start?[[0,800000]]:prior.ranges
  const ranges=[]
  for(const [a,b] of observed)for(const [x,y] of history){
    const lo=Math.max(a,x-travel),hi=Math.min(b,y+travel)
    if(lo>hi)continue
    if(ranges.length&&lo<=ranges.at(-1)[1])ranges.at(-1)[1]=Math.max(hi,ranges.at(-1)[1])
    else ranges.push([lo,hi])
  }
  assert.ok(ranges.length<=(long?2:1))
  const status=!history.length?3:!observed.length?1:!ranges.length?2:0
  return {long,pair,status,ranges}
}

export const emptyState=()=>({long:true,pair:true,status:3,ranges:[]})
export function endpoints(state){
  return [...state.ranges.flat().map(x=>x/step),0,0,0,0].slice(0,4)
}
export function observerFiles(){
  assert.deepEqual(ENVELOPE_DEFAULT,{speed:500,cell:100,substeps:2})
  const engine=prepareEnvelope()
  const branches=checkBranches(engine)
  assert.deepEqual(branches,{checks:802,splitPairs:33})
  const rows=observerStimuli()
  const replay=new Array(1024).fill(0)
  const expected=Buffer.alloc(16+16*rows.length)
  function record(offset,fields){
    for(const [i,value] of fields.entries())expected.writeUInt16BE(value,offset+i*2)
  }
  expected.write('PL20O001',0,'ascii')
  record(8,[rows.length,500,100,2])
  let state=emptyState(),split=0,starts=0,pairs=0,group=[]
  const counts=[0,0,0,0]
  function compare(){
    if(!group.length)return
    const reverse=group[0].input.reverse
    const batch=[]
    for(let j=0;j+1<group.length;j+=2){
      const a=group[j].input.code,b=group[j+1].input.code
      batch.push(reverse?{first:b,second:a}:{first:a,second:b})
    }
    for(const [i,row] of envelopeTrack(engine,batch,reverse?'BA':'AB').entries()){
      const item=group[2*i+1].state
      assert.equal(item.pair,true)
      assert.deepEqual(item.ranges,row.forward)
      pairs++
    }
    group=[]
  }
  for(const [id,input] of rows.entries()){
    const {start,reverse,code}=input
    if(start){compare();starts++}
    replay[id]=(start<<15)|(reverse<<14)|code
    state=nextObservation(engine,state,input)
    group.push({input,state})
    const [a,b,c,d]=endpoints(state)
    const divided=state.ranges.length===2
    if(divided)split++
    counts[state.status]++
    const flags=(start<<7)|(reverse<<6)|(state.long<<5)|(state.pair<<4)|(divided<<3)|state.status
    record(16+16*id,[id,code,flags,a,b,c,d,b-a+d-c])
    if(id<768)assert.equal(state.status,0)
  }
  compare()
  const out={
    'short.hex':lookup(engine.short,625,1025,512),
    'long.hex':lookup(engine.long,1023,1856,1024),
    'replay.hex':hex(replay,4),'expected.bin':expected
  }
  const summary={schema:1,settings:engine.settings,branches,records:rows.length,starts,pairs,counts,split,
    header:expected.toString('ascii',0,8),files:Object.fromEntries(Object.entries(out).map(([k,v])=>[k,hash(v)]))}
  out['generation.json']=Buffer.from(JSON.stringify(summary,null,2)+'\n')
  return {out,summary}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2)
  if(args.length!==1||!['--check','--write'].includes(args[0]))throw Error('Use --check or --write')
  const {out,summary}=observerFiles()
  for(const [name,bytes] of Object.entries(out)){
    const path=new URL(name,import.meta.url)
    if(args[0]==='--write')writeFileSync(path,bytes)
    else assert.ok(bytes.equals(readFileSync(path)),name+' changed')
  }
  console.log(JSON.stringify(summary))
}

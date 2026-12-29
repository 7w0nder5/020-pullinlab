import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {ratioCheckBits,ratioCut,ratioEncode,ratioDecision,ratioDecode,RATIO_COUNT,RATIO_PAGE,RATIO_LATENCY} from './model.mjs'

const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
export function ratioReference(){
  const raw=readFileSync(new URL('../duration/reference.gz',import.meta.url))
  assert.equal(digest(raw),'5723a12a893082e4b576e769327ef179dd7cb482c7aa85e1670f9281ce7ea1f4')
  return JSON.parse(gunzipSync(raw)).rows
}
export function ratioPage(page,rows){
  if(!Number.isInteger(page)||page<0||page>=RATIO_COUNT)throw Error('Invalid page')
  let reduced=0,maxA=0,maxB=0,valid=0,passes=0
  const words=[]
  for(let i=0;i<2048;i++){
    const profile=i>>8,mv=(page<<8)|(i&255)
    if(mv===0||mv>24000){words.push(BigInt(ratioCheckBits(0,0,profile,mv))<<28n);continue}
    const [p,q,,,direct]=rows[profile*24000+mv-1]
    const [a,b,c,d]=ratioCut(p,q)
    assert(a*q<=b*p&&c*q>d*p)
    if(a*q!==b*p){
      assert(c*b-a*d===1&&(a+c>8254||b+d>16383))
      reduced++
    }
    maxA=Math.max(maxA,a)
    maxB=Math.max(maxB,b)
    valid++
    passes+=direct
    const word=ratioEncode(a,b,profile,mv)
    assert(ratioDecode(word,profile,mv).ok)
    words.push(word)
  }
  const rom=Buffer.from(words.map(w=>w.toString(16).padStart(12,'0')).join('\n')+'\n')
  return {rom,words,report:{page,valid,reduced,maxA,maxB,passes,sha256:digest(rom)}}
}
export function ratioAll(rows){
  const pages=[]
  for(let i=0;i<RATIO_COUNT;i++)pages.push(ratioPage(i,rows).report)
  const sum=k=>pages.reduce((n,r)=>n+r[k],0)
  assert.equal(sum('valid'),192000)
  assert.equal(sum('passes'),1347025603148256)
  return {valid:sum('valid'),reduced:sum('reduced'),passes:sum('passes'),pages}
}
export const ratioMasks=[0n,1n,(1n<<14n)|1n,0x00200000000bn]
export function ratioFrames(words){
  const examples=[
    [0,14762,1024,0,1025],[0,14663,128,0,127],[0,14761,1024,0,1024],
    [0,14761,1024,1,1024],[0,14762,1024,0,1025,1],[0,14762,1024,0,1025,0,1],
    [0,14762,1024,0,1025,0,2],[0,14762,1024,0,1025,0,3],
    [0,14762,1024,0,1025,1,1],[7,14847,8191,63,1],[7,14848,128,0,128],
    [7,14592,0,1,1024],[7,14592,1,0,0],[7,14592,1,0,1025],
    [0,14592,4830,0,4594],[0,14592,4830,0,4594,1776,3]]
  const frames=[]
  for(let i=0;i<256;i++){
    const [profile,mv,ticks,tail,rc,swap=0,mask=0]=examples[i]??[
      i%8,14592+(53*i)%256,1+(3617*i)%8191,(7*i)%64,1+(9901*i)%16383,
      i%17===0?i:0,i%13===0?1+i%3:0]
    const request={profile,mv,ticks,tail,rc}
    const word=words[((profile<<8)|(mv&255))^swap]^ratioMasks[mask]
    const output=ratioDecision(request,word)
    frames.push({request,mask,swap,output})
  }
  return frames
}
export function ratioFiles(){
  const rows=ratioReference(),report=ratioAll(rows)
  const {words,rom}=ratioPage(RATIO_PAGE,rows)
  const frames=ratioFrames(words),replay=[]
  const expected=Buffer.alloc(4112)
  expected.write('PL20R001',0,'ascii')
  ;[256,RATIO_PAGE,RATIO_LATENCY,14].forEach((x,j)=>expected.writeUInt16BE(x,8+2*j))
  for(const [i,{request,mask,swap,output}] of frames.entries()){
    const {profile,mv,ticks,tail,rc}=request
    let bits=BigInt(profile)
    for(const [n,width] of [[ticks,13],[tail,6],[rc,14],[mv,15],[swap,11],[mask,2]])
      bits=(bits<<BigInt(width))|BigInt(n)
    replay.push(bits.toString(16).padStart(16,'0'))
    const k=16*(i+1)
    ;[(i<<8)|(output.status<<4)|profile,mv,ticks+tail,rc].forEach((x,j)=>expected.writeUInt16BE(x,k+2*j))
    expected.writeUInt32BE(output.left,k+8)
    expected.writeUInt32BE(output.right,k+12)
  }
  return {frames,report,words,out:{'ratios.hex':rom,'expected.bin':expected,
    'replay.hex':Buffer.from(replay.join('\n')+'\n'),'pages.json':Buffer.from(JSON.stringify(report,null,2)+'\n')}}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const args=process.argv.slice(2)
  if(args.length===2&&args[0]==='--page'&&/^(0|[1-9][0-9]?)$/.test(args[1])){
    process.stdout.write(ratioPage(Number(args[1]),ratioReference()).rom)
  }else{
    if(args.length!==1||!['--write','--check'].includes(args[0]))throw Error('Use --write, --check or --page NUMBER')
    const {out,report}=ratioFiles()
    for(const [k,v] of Object.entries(out)){
      const path=new URL(k,import.meta.url)
      if(args[0]==='--write')writeFileSync(path,v)
      else assert(readFileSync(path).equals(v),k)
    }
    console.log({...report,pages:report.pages.length,target:report.pages[RATIO_PAGE]})
  }
}

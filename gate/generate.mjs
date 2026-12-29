import {readPacked} from '../packed/read.mjs'
import {gateFrames} from './model.mjs'
import {readFileSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'

export function gateRecord({request:r,plan:p},i){
  return [(i<<8)|(p.status<<4)|r.profile,r.ticks,r.mv,r.rc,p.widthOut,p.limit,p.high,p.end]
}
export function gateFiles(){
  const rows=gateFrames(readPacked())
  const inputs=[]
  const expected=Buffer.alloc(4112)
  expected.write('PL20T001',0,'ascii')
  ;[256,24,8192,63].forEach((v,i)=>expected.writeUInt16BE(v,8+2*i))
  for(const [i,row] of rows.entries()){
    const {profile,ticks,tail,rc,mv,cancel}=row.request
    let word=BigInt(profile)
    for(const [n,bits] of [[ticks,13],[tail,6],[rc,14],[mv,15],[cancel,13]])word=(word<<BigInt(bits))|BigInt(n)
    inputs.push(word.toString(16).padStart(16,'0'))
    gateRecord(row,i).forEach((v,j)=>expected.writeUInt16BE(v,16*(i+1)+2*j))
  }
  return {rows,out:{'replay.hex':Buffer.from(inputs.join('\n')+'\n'),'expected.bin':expected}}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const args=process.argv.slice(2)
  if(args.length!==1||!['--check','--write'].includes(args[0]))throw Error('Use --check or --write')
  const {rows,out}=gateFiles()
  for(const [k,v] of Object.entries(out)){
    const path=new URL(k,import.meta.url)
    if(args[0]==='--write')writeFileSync(path,v)
    else assert(readFileSync(path).equals(v),k)
  }
  console.log({frames:rows.length,lastTick:9+1920+rows.reduce((n,r)=>n+1922+r.plan.end,0)})
}

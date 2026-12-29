import {createHash} from 'node:crypto'
import {openSync,writeSync,closeSync,mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {stressBlock,stressPacked} from '../src/stress.mjs'
import {inspectStress} from './evidence.mjs'

export function stressVectors(profile,write=false){
  const {selections}=inspectStress(profile)
  const stim=createHash('sha256'),result=createHash('sha256')
  const buffer=Buffer.alloc(2048*8),answers=Buffer.alloc(2048*3)
  const cases=[]
  let alarms=0,trips=0,cuts=0
  const out=new URL('../out/stress/'+profile+'/',import.meta.url)
  if(write)mkdirSync(out,{recursive:true})
  const fd=write?openSync(new URL('stim.bin',out),'w'):null
  try{
    for(const offset of selections){
      const {block,stats,rows}=stressBlock(profile,offset)
      for(let j=0;j<2048;j++){
        const [a,b]=stressPacked(rows[j])
        buffer.writeBigUInt64BE(a|(b<<42n),j*8)
        answers.writeUIntLE(Number(b),j*3,3)
      }
      stim.update(buffer)
      result.update(answers)
      if(write)for(let n=0;n<buffer.length;)n+=writeSync(fd,buffer,n,buffer.length-n)
      cases.push({offset,block,stats})
      alarms+=stats.coverage.alarm
      trips+=stats.coverage.first_trip
      cuts+=stats.coverage.cut_active
    }
  }finally{
    if(write)closeSync(fd)
  }
  return {profile,blocks:cases.length,ticks:2048*cases.length,alarms,trips,cuts,
    inputs:stim.digest('hex'),outputs:result.digest('hex'),cases}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2)
  if(args.length!==1||!['control','main'].includes(args[0]))throw Error('Select control or main')
  console.log(JSON.stringify(stressVectors(args[0],true)))
}

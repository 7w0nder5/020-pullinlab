import {readFileSync} from 'node:fs'
import {pairedStudy,pairedAudit,pairedCsv} from '../src/paired.mjs'

const read=name=>JSON.parse(readFileSync(new URL('../validation/'+name+'.json',import.meta.url),'utf8'))
const args=process.argv.slice(2)
const data=pairedStudy(read('study'))
if(!args.length) process.stdout.write(JSON.stringify(data)+'\n')
else if(args.length===1 && args[0]==='--check') {
  if(JSON.stringify(data)!==JSON.stringify(read('paired'))) throw Error('Paired study differs from validation/paired.json')
  console.table(Array.from({length:16},(_,i)=>{
    const {n,stats}=pairedAudit(data,i+1)
    const {newMiss,suppressed,sharedHits,meanDelayUs}=stats[3]
    return {n,newMiss,suppressed,sharedHits,meanDelayUs}
  }))
} else if(args.length===2 && args[0]==='--csv' && /^(?:[1-9]|1[0-6])$/.test(args[1]))
  process.stdout.write(pairedCsv(data,Number(args[1])))
else throw Error('Usage: node tools/paired.mjs [--check | --csv N]')

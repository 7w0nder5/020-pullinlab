import {burstOptions} from './burst-options.mjs'
import {burstCompare,burstCsv} from '../src/burst.mjs'

try{
  const {device,drive,meter,burst,resolution,values:v}=burstOptions({all:{type:'boolean'}})
  if(v.all&&!v.csv)throw Error('Use --all with --csv')
  const comparison=burstCompare(device,drive,meter,burst,{resolution})
  if(v.csv)process.stdout.write(burstCsv(comparison,Boolean(v.all)))
  else console.log(JSON.stringify(comparison,(k,x)=>k==='samples'||k==='frames'?x.length:
    k==='points'||k==='offsets'?undefined:x,2))
}catch(error){console.error(error.message);process.exitCode=2}


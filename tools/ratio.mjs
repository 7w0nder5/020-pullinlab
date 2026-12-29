import {parseArgs} from 'node:util'
import {readFileSync} from 'node:fs'
import {gateEnergy} from '../gate/read.mjs'
import {ratioStudy,ratioFrame,ratioCsv,RATIO_EXAMPLES} from '../src/ratio.mjs'
try{
  const fields=['profile','mv','ticks','tail','rc','page','loaded','swap','cursor']
  const options=Object.fromEntries(['case','frame','bits',...fields].map(k=>[k,{type:'string'}]))
  const {values:v}=parseArgs({options:{...options,csv:{type:'boolean'}}})
  const integer=s=>{
    if(!/^(0|[1-9]\d*)$/.test(s))throw Error('Expected an unsigned integer')
    return Number(s)
  }
  const key=v.case??'first'
  if(!Object.hasOwn(RATIO_EXAMPLES,key))throw Error('Unknown ratio example')
  let s={...RATIO_EXAMPLES[key]}
  if(v.frame!==undefined){
    if(Object.keys(v).some(k=>!['frame','cursor','csv'].includes(k)))throw Error('Conflicting frame fields')
    const replay=readFileSync(new URL('../ratio/replay.hex',import.meta.url),'utf8').trim().split(/\r?\n/)
    s=ratioFrame(replay,integer(v.frame))
  }
  if(v.bits!==undefined)s.bits=v.bits===''?[]:v.bits.split(',').map(integer)
  for(const k of fields)if(v[k]!==undefined)s[k]=integer(v[k])
  const view=ratioStudy({energy:gateEnergy()},s)
  if(v.csv)process.stdout.write(ratioCsv(view))
  else console.log(JSON.stringify(view,null,2))
}catch(error){console.error(error.message);process.exitCode=2}

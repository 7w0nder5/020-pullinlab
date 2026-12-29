import {parseArgs} from 'node:util'
import {gateEnergy} from '../gate/read.mjs'
import {readPacked} from '../packed/read.mjs'
import {GATE_EXAMPLES,gateStudy,gateFrame,gateCsv,gateSweepCsv} from '../src/gate.mjs'
try{
  const fields=['profile','ticks','tail','rc','mv','cancel','cursor']
  const options=Object.fromEntries(['case','frame',...fields].map(k=>[k,{type:'string'}]))
  const {values}=parseArgs({options:{...options,csv:{type:'boolean'},sweep:{type:'boolean'}}})
  const data={...readPacked(),energy:gateEnergy()}
  const number=k=>{
    if(!/^(0|[1-9]\d*)$/.test(values[k]))throw Error('Expected decimal integer for '+k)
    return Number(values[k])
  }
  if(values.sweep&&!values.csv)throw Error('Use --csv --sweep')
  let setup
  if(values.frame!==undefined){
    if(['case',...fields].some(k=>values[k]!==undefined))throw Error('Frame supplies the entire input')
    setup=gateFrame(data,number('frame'))
  }else{
    const name=values.case??'round'
    if(!Object.hasOwn(GATE_EXAMPLES,name))throw Error('Unknown gate example')
    setup={...GATE_EXAMPLES[name]}
    for(const k of fields)if(values[k]!==undefined)setup[k]=number(k)
  }
  const view=gateStudy(data,setup)
  const {settings,profile,plan,at,comparison,direct}=view
  if(values.csv)process.stdout.write(values.sweep?gateSweepCsv(data,view):gateCsv(view))
  else console.log(JSON.stringify({settings,profile,plan,at,comparison,direct},null,2))
}catch(error){console.error(error.message);process.exitCode=2}

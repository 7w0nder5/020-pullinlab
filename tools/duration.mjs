import {parseArgs} from 'node:util'
import {gateEnergy} from '../gate/read.mjs'
import {DURATION_EXAMPLES,durationStudy,durationRecord,durationCsv} from '../src/duration.mjs'
try{
  const numbers=['profile','mv','rank']
  const options=Object.fromEntries(['case','group',...numbers].map(k=>[k,{type:'string'}]))
  const {values}=parseArgs({options:{...options,csv:{type:'boolean'},record:{type:'boolean'}}})
  const name=values.case??'first'
  if(!Object.hasOwn(DURATION_EXAMPLES,name))throw Error('Unknown duration example')
  if(values.csv&&values.record)throw Error('Choose --csv or --record')
  const setup={...DURATION_EXAMPLES[name]}
  if(values.group!==undefined)setup.group=values.group
  for(const k of numbers)if(values[k]!==undefined){
    if(!/^(0|[1-9]\d*)$/.test(values[k]))throw Error('Expected decimal integer for '+k)
    setup[k]=Number(values[k])
  }
  const v=durationStudy({energy:gateEnergy()},setup)
  if(values.csv)process.stdout.write(durationCsv(v))
  else if(values.record)process.stdout.write(durationRecord(v))
  else console.log(JSON.stringify(v,null,2))
}catch(error){console.error(error.message);process.exitCode=2}

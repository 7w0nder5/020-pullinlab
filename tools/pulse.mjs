import {readFileSync} from 'node:fs'
import {parseArgs} from 'node:util'
import {gunzipSync} from 'node:zlib'
import {PULSE_EXAMPLES,pulseStudy,pulseCsv,pulseTimingCsv,pulseRecord} from '../src/pulse.mjs'

try{
  const {values}=parseArgs({options:{
    case:{type:'string'},model:{type:'string'},lengthUm:{type:'string'},mv:{type:'string'},
    pct:{type:'string'},shuntPct:{type:'string'},width:{type:'string'},
    record:{type:'boolean'},csv:{type:'boolean'},timing:{type:'boolean'}
  }})
  const key=values.case??'edge'
  if(!Object.hasOwn(PULSE_EXAMPLES,key))throw Error('Unknown pulse example')
  if(values.timing&&!values.csv||values.record&&values.csv)throw Error('Use --record or --csv [--timing]')
  const setup={...PULSE_EXAMPLES[key]}
  if(values.model!==undefined)setup.model=values.model
  for(const name of ['lengthUm','mv','pct','shuntPct','width'])if(values[name]!==undefined){
    if(!/^(0|[1-9]\d*)$/.test(values[name]))throw Error('Expected decimal integer for '+name)
    setup[name]=Number(values[name])
  }
  const read=name=>readFileSync(new URL('../'+name,import.meta.url))
  const refit=JSON.parse(read('validation/refit.json')),families=JSON.parse(gunzipSync(read('pulse/mechanical.gz')))
  const study=pulseStudy(refit,families,setup)
  if(values.csv)process.stdout.write(values.timing?pulseTimingCsv(study):pulseCsv(study))
  else if(values.record)process.stdout.write(pulseRecord(study))
  else{
    const {settings,chosen:{base,joint,budget:{low,charge,c0,ca,factor}},last,baseLast,forever,tight}=study
    console.log(JSON.stringify({settings,low,charge,c0,ca,factor,base,joint,last,baseLast,forever,tight},null,2))
  }
}catch(error){console.error(error.message);process.exitCode=2}

import {parseArgs} from 'node:util'
import {readFileSync} from 'node:fs'
import {DEFAULTS} from '../src/lab.mjs'
import {METER_DEFAULT,meterStudy,meterSweepCsv,meterBinsCsv} from '../src/meter.mjs'

try{
  const fields=Object.keys(METER_DEFAULT)
  const {values}=parseArgs({options:{
    ...Object.fromEntries(fields.map(k=>[k,{type:'string'}])),
    device:{type:'string'},csv:{type:'boolean'},bins:{type:'boolean'}
  }})
  const settings={...METER_DEFAULT}
  for(const key of fields)if(values[key]!==undefined){
    if(!/^(0|[1-9]\d*)(\.\d+)?$/.test(values[key]))throw Error('Expected a decimal number for '+key)
    settings[key]=Number(values[key])
  }
  const config=values.device===undefined?DEFAULTS:JSON.parse(readFileSync(values.device,'utf8'))
  const report=meterStudy(config,settings)
  if(values.bins&&!values.csv)throw Error('Use --bins with --csv')
  if(values.csv)process.stdout.write(values.bins?meterBinsCsv(settings):meterSweepCsv(config,settings))
  else console.log(JSON.stringify({config,...report},null,2))
}catch(error){console.error(error.message);process.exitCode=2}


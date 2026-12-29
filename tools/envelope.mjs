import {burstOptions} from './burst-options.mjs'
import {burstRun} from '../src/burst.mjs'
import {ENVELOPE_DEFAULT,prepareEnvelope,envelopeStudy,envelopeCsv} from '../src/envelope.mjs'

try{
  const fields=Object.keys(ENVELOPE_DEFAULT)
  const args=burstOptions(Object.fromEntries(fields.map(k=>[k,{type:'string'}])))
  const {device,drive,meter,burst,resolution,integer,values}=args
  const settings=Object.fromEntries(fields.map(k=>[k,integer(k,ENVELOPE_DEFAULT[k])]))
  const prepared=prepareEnvelope(settings)
  const run=burstRun(device,drive,meter,burst,{resolution,trace:true})
  const study=envelopeStudy(prepared,run)
  if(values.csv)process.stdout.write(envelopeCsv(study,run))
  else console.log(JSON.stringify(study,(k,x)=>k==='rows'?x.length:x,2))
}catch(error){console.error(error.message);process.exitCode=2}


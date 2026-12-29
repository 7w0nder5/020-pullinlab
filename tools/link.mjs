import {parseArgs} from 'node:util'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {unpackTx} from '../src/uart.mjs'
import {linkReplay,linkProbe,linkCsv,linkSettings,LINK_DEFAULT} from '../src/link.mjs'

try{
  const {values}=parseArgs({options:{scenario:{type:'string',default:LINK_DEFAULT.scenario},
    pulse:{type:'string'},csv:{type:'boolean'}}})
  const {scenario,pulse,csv}=values
  if(csv&&pulse!==undefined||pulse!==undefined&&!/^(0|[1-9]\d*)$/.test(pulse))
    throw Error('Use --scenario NAME and either --pulse INDEX or --csv')
  linkSettings({scenario,pulse:Number(pulse??0)})
  const input=readFileSync(new URL('../validation/uart-edges.gz',import.meta.url))
  const trace=linkReplay(unpackTx(gunzipSync(input)),scenario)
  if(csv)process.stdout.write(linkCsv(trace))
  else{
    const {frames,errors,syncs,completions,received,rows}=trace
    const report={scenario,frames,errors,syncs,completions,received,pulses:rows.length,
      events:rows.flatMap((r,i)=>r.flags&&(r.code||r.flags!==4||r.latched===0)?
        [{pulse:i,tick:r.parserTick,received:r.received,code:r.code,flags:r.flags,fields:r.fields}]:[])}
    if(pulse!==undefined)report.probe=linkProbe(trace,Number(pulse))
    console.log(JSON.stringify(report,null,2))
  }
}catch(error){console.error(error.message);process.exitCode=2}

import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {parseArgs} from 'node:util'
import {UART_DEFAULT,UART_LENGTH,unpackTx,receiveTx,txProbe,txCsv,uartSettings} from '../src/uart.mjs'

const keys=Object.keys(UART_DEFAULT)
const args=process.argv.slice(2)
for(let i=0;i<args.length-1;i++)if(args[i]==='--errorPpm'&&/^-\d+$/.test(args[i+1]))
  args.splice(i,2,'--errorPpm='+args[i+1])
const {values}=parseArgs({args,options:{...Object.fromEntries(keys.map(key=>[key,{type:'string'}])),
  csv:{type:'boolean'},first:{type:'boolean'}}})
if([values.first,values.byte!==undefined,values.csv].filter(Boolean).length>1)
  throw Error('Choose --first, --byte or --csv')
const input={...UART_DEFAULT}
for(const key of keys)if(values[key]!==undefined){
  const n=Number(values[key])
  if(String(n)!==values[key]||!Number.isInteger(n))throw Error('Invalid '+key)
  input[key]=n
}
const settings=uartSettings(input)
const packed=readFileSync(new URL('../validation/uart-edges.gz',import.meta.url))
const capture=unpackTx(gunzipSync(packed,{maxOutputLength:20*UART_LENGTH}))
const run=receiveTx(capture,settings)
if(values.csv)process.stdout.write(txCsv(capture,run))
else{
  const {good,badData,badStop,missed,extra,first}=run
  const byte=values.first?first:settings.byte
  const detail=byte===null?null:txProbe(capture,run,byte)
  console.log(JSON.stringify({errorPpm:settings.errorPpm,phase:settings.phase,good,badData,badStop,missed,extra,first,detail},null,2))
}


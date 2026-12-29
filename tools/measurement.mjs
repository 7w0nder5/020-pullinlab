import {openSync,readSync,closeSync} from 'node:fs'
import {DEFAULTS,experiment} from '../src/lab.mjs'
import {MEASUREMENT_LIMIT,measurementTable,readMeasurement,compareMeasurement,measurementCsv,measurementNumber} from '../src/measurement.mjs'

// Bound input even when the file grows while being read.
function load(path){
  const fd=openSync(path,'r')
  try{
    const bytes=Buffer.alloc(MEASUREMENT_LIMIT+1)
    let size=0
    for(;;){
      const count=readSync(fd,bytes,size,bytes.length-size,null)
      if(!count)return new TextDecoder('utf8',{fatal:true}).decode(bytes.subarray(0,size))
      size+=count
      if(size>MEASUREMENT_LIMIT)throw Error('Input exceeds 2 MiB')
    }
  }finally{closeSync(fd)}
}

try{
  const [file,...args]=process.argv.slice(2)
  const usage='node tools/measurement.mjs trace.csv [--config device.json] [--mapping columns.json] [--max-gap-us value] [--csv]'
  if(!file||file.startsWith('-'))throw Error(usage)
  const options=new Map()
  while(args.length){
    const key=args.shift()
    if(!['--config','--mapping','--max-gap-us','--csv'].includes(key)||options.has(key))throw Error(usage)
    const value=key==='--csv'?true:args.shift()
    if(!value||value!==true&&value.startsWith('--'))throw Error(usage)
    options.set(key,value)
  }
  const table=measurementTable(load(file))
  const mapping=options.has('--mapping')?JSON.parse(load(options.get('--mapping'))):table.mapping
  if(!mapping)throw Error('Supply --mapping for non-standard headers')
  if(options.has('--max-gap-us'))mapping.maxGapUs=measurementNumber(options.get('--max-gap-us'))
  const device=options.has('--config')?JSON.parse(load(options.get('--config'))):DEFAULTS
  const input=readMeasurement(table,mapping)
  const comparison=compareMeasurement(input,experiment(device))
  process.stdout.write(options.has('--csv')?measurementCsv(comparison):JSON.stringify(comparison.metrics,null,2)+'\n')
}catch(error){
  console.error(error.message)
  process.exitCode=2
}

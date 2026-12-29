import {parseArgs} from 'node:util'
import {readFileSync} from 'node:fs'
import {loadingPair,loadingCase,loadingEnergyCsv,loadingSampleCsv} from '../src/loading.mjs'

try{
  const flags=['case','device','meter','drive','phase','reading','resolution']
  const {values}=parseArgs({options:{
    ...Object.fromEntries(flags.map(k=>[k,{type:'string'}])),
    csv:{type:'boolean'},energy:{type:'boolean'}
  }})
  const example=loadingCase(values.case??'step')
  const get=(key,fallback)=>values[key]===undefined?fallback:JSON.parse(readFileSync(values[key],'utf8'))
  const integer=(key,base)=>{
    if(values[key]===undefined)return base
    if(!/^(0|[1-9]\d*)$/.test(values[key]))throw Error('Expected an integer for '+key)
    return Number(values[key])
  }
  const timing={phase:integer('phase',example.loading.phase),reading:integer('reading',example.loading.reading)}
  const result=loadingPair(get('device',example.config),values.drive??example.drive,get('meter',example.meter),timing,
    {resolution:integer('resolution',2048),trace:Boolean(values.energy)})
  if(values.energy&&!values.csv)throw Error('Use --energy with --csv')
  if(values.csv)process.stdout.write(values.energy?loadingEnergyCsv(result):loadingSampleCsv(result))
  else console.log(JSON.stringify(result,(key,v)=>key==='samples'?v.length:key==='points'?undefined:v,2))
}catch(error){console.error(error.message);process.exitCode=2}

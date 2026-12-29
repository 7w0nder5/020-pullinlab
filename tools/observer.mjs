import {parseArgs} from 'node:util'
import {readFileSync} from 'node:fs'
import {OBSERVER_EXAMPLES,prepareObserver,observerStudy,observerCsv} from '../src/observer.mjs'

try{
  const {values:v}=parseArgs({options:{
    case:{type:'string'},id:{type:'string'},edit:{type:'string'},code:{type:'string'},
    reopen:{type:'boolean'},csv:{type:'boolean'}
  }})
  const key=v.case??'hole'
  if(!Object.hasOwn(OBSERVER_EXAMPLES,key))throw Error('Unknown observer example')
  const settings={...OBSERVER_EXAMPLES[key]}
  if((v.edit===undefined)!==(v.code===undefined)||v.reopen&&v.edit===undefined)
    throw Error('Use --edit with --code and optionally --reopen')
  if(v.edit!==undefined)settings.reopen=!!v.reopen
  for(const k of ['id','edit','code']){
    if(v[k]===undefined)continue
    if(!/^(0|[1-9]\d*)$/.test(v[k]))throw Error('Expected an integer for '+k)
    settings[k]=Number(v[k])
  }
  const bytes=readFileSync(new URL('../observer/expected.bin',import.meta.url))
  const result=observerStudy(prepareObserver(bytes),settings)
  if(v.csv)process.stdout.write(observerCsv(result))
  else{
    const {rows,...summary}=result
    console.log(JSON.stringify(summary,null,2))
  }
}catch(error){console.error(error.message);process.exitCode=2}

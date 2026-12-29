import {readFileSync} from 'node:fs'
import {parseArgs} from 'node:util'
import {gunzipSync} from 'node:zlib'
import {GUARD_EXAMPLES,prepareGuard,guardStudy,guardCsv,guardTriples,guardTripleCsv} from '../src/guard.mjs'

try{
  const {values}=parseArgs({options:{
    case:{type:'string'},frame:{type:'string'},request:{type:'string'},source:{type:'string'},
    flips:{type:'string'},mv:{type:'string'},csv:{type:'boolean'},triples:{type:'boolean'}
  }})
  const read=p=>readFileSync(new URL('../'+p,import.meta.url))
  const families=JSON.parse(gunzipSync(read('robust/fits.gz'))).families
  const {rows,bounds}=prepareGuard(families,read('guard/expected.bin'))
  const key=values.case??'single'
  if(!Object.hasOwn(GUARD_EXAMPLES,key))throw Error('Unknown fault example')
  if(values.case!==undefined&&values.frame!==undefined)throw Error('Choose a frame or an example')
  function integer(k,max){
    if(!/^(0|[1-9]\d*)$/.test(values[k])||Number(values[k])>max)throw Error('Invalid '+k)
    return Number(values[k])
  }
  const setup={...(values.frame===undefined?GUARD_EXAMPLES[key]:rows[integer('frame',511)].settings)}
  if(values.request!==undefined)setup.source=setup.request=integer('request',2047)
  for(const k of ['source','mv','flips'])if(values[k]!==undefined)setup[k]=integer(k,2147483647)
  const study=guardStudy(bounds,setup)
  if(values.triples){
    if(values.source!==undefined||values.flips!==undefined||setup.request!==setup.source)
      throw Error('Triples use the requested address and all masks of weight three')
    const {request,mv}=setup
    if(values.csv)process.stdout.write(guardTripleCsv(bounds,request,mv))
    else console.log(JSON.stringify(guardTriples(bounds,request,mv),null,2))
  }else if(values.csv){
    if(Object.keys(values).length!==1)throw Error('Use --csv alone for all transmitted frames')
    process.stdout.write(guardCsv(rows))
  }else console.log(JSON.stringify(study,null,2))
}catch(error){console.error(error.message);process.exitCode=2}

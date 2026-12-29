import {parseArgs} from 'node:util'
import {readPacked} from '../packed/read.mjs'
import {PACKED_EXAMPLES,packedStudy,packedFrame,packedCsv,packedBlockCsv} from '../src/packed.mjs'
try{
  const fields=['profile','width','mv','cursor']
  const options=Object.fromEntries(['case','frame',...fields].map(k=>[k,{type:'string'}]))
  const {values}=parseArgs({options:{...options,csv:{type:'boolean'},block:{type:'boolean'}}})
  const data=readPacked()
  const number=k=>{
    if(!/^(0|[1-9]\d*)$/.test(values[k]))throw Error('Expected decimal integer for '+k)
    return Number(values[k])
  }
  if(values.block&&!values.csv)throw Error('Use --csv --block')
  let setup
  if(values.frame!==undefined){
    if(['case',...fields].some(k=>values[k]!==undefined))throw Error('Frame supplies the entire input')
    setup=packedFrame(data,number('frame'))
  }else{
    const name=values.case??'edge'
    if(!Object.hasOwn(PACKED_EXAMPLES,name))throw Error('Unknown packed example')
    setup={...PACKED_EXAMPLES[name]}
    for(const k of fields)if(values[k]!==undefined)setup[k]=number(k)
  }
  const view=packedStudy(data,setup)
  const {settings,profile,query,at,reuse,packet}=view
  if(values.csv)process.stdout.write(values.block?packedBlockCsv(view):packedCsv(view))
  else console.log(JSON.stringify({settings,profile,query,at,reuse,packet},null,2))
}catch(error){console.error(error.message);process.exitCode=2}

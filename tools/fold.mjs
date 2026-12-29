import {readFileSync} from 'node:fs'
import {parseArgs} from 'node:util'
import {archivedLimits} from '../guard/generate.mjs'
import {FOLD_EXAMPLES,foldStudy,foldSupportCsv} from '../src/fold.mjs'

try{
  const {values}=parseArgs({options:{
    case:{type:'string'},request:{type:'string'},source:{type:'string'},mv:{type:'string'},
    taps:{type:'string'},flips:{type:'string'},csv:{type:'boolean'},all:{type:'boolean'}
  }})
  if(values.all){
    if(!values.csv||Object.keys(values).length!==2)throw Error('Use --csv --all alone for the archived table')
    process.stdout.write(readFileSync(new URL('../fold/counts.csv',import.meta.url)))
  }else{
    const key=values.case??'triple'
    if(!Object.hasOwn(FOLD_EXAMPLES,key))throw Error('Unknown wiring example')
    const setup={...FOLD_EXAMPLES[key]}
    for(const k of ['request','source','mv','flips','taps'])if(values[k]!==undefined){
      if(!/^(0|[1-9]\d*)$/.test(values[k]))throw Error('Expected an unsigned integer for '+k)
      setup[k]=Number(values[k])
      if(k==='request')setup.source=setup.request
    }
    const view=foldStudy(archivedLimits(),setup)
    if(values.csv)process.stdout.write(foldSupportCsv(view))
    else console.log(JSON.stringify(view,(key,v)=>key==='supports'?v.length:v,2))
  }
}catch(error){console.error(error.message);process.exitCode=2}

import {readFileSync} from 'node:fs'
import {parseArgs} from 'node:util'
import {gunzipSync} from 'node:zlib'
import {ROBUST_EXAMPLES,robustStudy,robustCsv,robustFitCsv} from '../src/robust.mjs'

try{
  const {values}=parseArgs({options:{
    case:{type:'string'},model:{type:'string'},lengthUm:{type:'string'},mv:{type:'string'},
    pct:{type:'string'},fit:{type:'string'},csv:{type:'boolean'},materials:{type:'boolean'}
  }})
  const key=values.case??'paired'
  if(!Object.hasOwn(ROBUST_EXAMPLES,key))throw Error('Unknown materials example')
  if(values.materials&&!values.csv)throw Error('Use --materials with --csv')
  const setup={...ROBUST_EXAMPLES[key]}
  if(values.model!==undefined)setup.model=values.model
  for(const name of ['lengthUm','mv','pct','fit'])if(values[name]!==undefined){
    if(!/^(0|[1-9]\d*)$/.test(values[name]))throw Error('Expected decimal integer for '+name)
    setup[name]=Number(values[name])
  }
  const read=name=>readFileSync(new URL('../'+name,import.meta.url))
  const refit=JSON.parse(read('validation/refit.json')),records=JSON.parse(gunzipSync(read('robust/fits.gz')))
  const study=robustStudy(refit,records.families,setup)
  if(values.csv)process.stdout.write(values.materials?robustFitCsv(study):robustCsv(study))
  else{
    const {settings,selected:{ref,limit,result},family:{peaks,hull,lowE,lowS},tight,test}=study
    console.log(JSON.stringify({settings,fit:ref,limit,proved:result.proved,margins:result.margins,
      hull,lowE,lowS,comparison:test.point,paired:test.paired,corner:test.corner,tight,
      peak:{pct:peaks.paired.pct,limit:peaks.paired.paired}},null,2))
  }
}catch(error){console.error(error.message);process.exitCode=2}

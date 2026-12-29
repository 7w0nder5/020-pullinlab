import {parseArgs} from 'node:util'
import {readFileSync} from 'node:fs'
import {tubeInputs} from './tube-files.mjs'
import {DIAGNOSIS_EXAMPLES,prepareDiagnosis,diagnosisStudy,diagnosisCsv,diagnosisMapCsv,diagnosisSettings} from '../src/diagnosis.mjs'

try{
  const {values:v}=parseArgs({options:{
    case:{type:'string'},order:{type:'string'},id:{type:'string'},code:{type:'string'},bit:{type:'string'},
    map:{type:'boolean'},csv:{type:'boolean'}
  }})
  const key=v.case??'late'
  if(!Object.hasOwn(DIAGNOSIS_EXAMPLES,key))throw Error('Unknown diagnosis example')
  if(v.bit!==undefined&&v.code!==undefined)throw Error('Choose either --bit or --code')
  if(v.map&&(!v.csv||v.bit!==undefined||v.id!==undefined||v.code!==undefined||v.case!==undefined))
    throw Error('Use --map with --csv and optional --order')
  const setup={...DIAGNOSIS_EXAMPLES[key]}
  if(v.order!==undefined)setup.order=v.order
  for(const name of ['id','code','bit']){
    if(v[name]===undefined)continue
    if(!/^(0|[1-9]\d*)$/.test(v[name]))throw Error('Expected integer for '+name)
    if(name!=='bit')setup[name]=Number(v[name])
  }
  const data=prepareDiagnosis(tubeInputs().orders)
  const settings=diagnosisSettings(setup)
  if(v.bit!==undefined){
    const bit=Number(v.bit)
    if(bit>12)throw Error('Expected bit 0 to 12')
    settings.code=data[settings.order][settings.id].code^(1<<bit)
  }
  if(v.map){
    const bytes=readFileSync(new URL('../diagnosis/map.bin',import.meta.url))
    const start=settings.order==='AB'?0:4992
    process.stdout.write(diagnosisMapCsv(data,settings.order,bytes.subarray(start,start+4992)))
  }else{
    const result=diagnosisStudy(data,settings)
    if(v.csv)process.stdout.write(diagnosisCsv(result))
    else{
      const {repairs,bitRepairs,...summary}=result
      console.log(JSON.stringify({...summary,locations:repairs.length,ways:bitRepairs.length,
        repairs:repairs.slice(0,8),bitRepairs:bitRepairs.slice(0,8)},null,2))
    }
  }
}catch(error){console.error(error.message);process.exitCode=2}

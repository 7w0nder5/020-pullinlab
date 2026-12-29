import {parseArgs} from 'node:util'
import {prepareSensitivity,sensitivitySettings,sensitivityCsv,DEFAULT_SENSITIVITY} from '../src/sensitivity.mjs'

const keys=Object.keys(DEFAULT_SENSITIVITY)
const {values}=parseArgs({options:{
  ...Object.fromEntries(keys.map(key=>[key,{type:'string'}])),
  csv:{type:'boolean'},all:{type:'boolean'}
}})
if(values.csv&&values.all)throw Error('Choose CSV or full JSON')
const input={...DEFAULT_SENSITIVITY}
for(const key of keys){
  if(values[key]===undefined)continue
  const n=Number(values[key])
  if(String(n)!==values[key]||!Number.isInteger(n))throw Error('Invalid '+key)
  input[key]=n
}
const settings=sensitivitySettings(input)
const result=prepareSensitivity(settings.id).inspect(settings)
if(values.csv)process.stdout.write(sensitivityCsv(result))
else{
  if(!values.all){
    result.samples=result.rows.length
    delete result.rows
  }
  console.log(JSON.stringify(result,null,2))
}


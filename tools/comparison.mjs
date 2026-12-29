import {parseArgs} from 'node:util'
import {comparisonSettings,prepareComparison,comparisonCsv,DEFAULT_COMPARISON} from '../src/comparison.mjs'

const keys=Object.keys(DEFAULT_COMPARISON)
const {values}=parseArgs({options:{
  ...Object.fromEntries(keys.map(k=>[k,{type:'string'}])),
  csv:{type:'boolean'},samples:{type:'boolean'}
}})
if(values.csv && values.samples)throw Error('Choose CSV or detailed JSON')
const input={...DEFAULT_COMPARISON}
for(const key of keys){
  if(values[key]===undefined)continue
  const n=Number(values[key])
  if(String(n)!==values[key] || !Number.isInteger(n))throw Error('Invalid '+key)
  input[key]=n
}
const settings=comparisonSettings(input)
const result=prepareComparison(settings.id).compare(settings)
if(values.csv)process.stdout.write(comparisonCsv(result))
else{
  if(!values.samples){
    delete result.samples
    delete result.left.streak
    delete result.right.streak
  }
  console.log(JSON.stringify(result,null,2))
}


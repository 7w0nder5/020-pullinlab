import {readFileSync} from 'node:fs'
import {parseArgs} from 'node:util'
import {gunzipSync} from 'node:zlib'
import {DEFAULT_ATLAS,readAtlas,compareAtlas,atlasCsv,ATLAS_MAX_BYTES} from '../src/atlas.mjs'

const keys=Object.keys(DEFAULT_ATLAS)
const {values}=parseArgs({options:{
  ...Object.fromEntries(keys.map(key=>[key,{type:'string'}])),
  csv:{type:'boolean'},all:{type:'boolean'}
}})
if(values.csv&&values.all)throw Error('Choose CSV or JSON')
const input={...DEFAULT_ATLAS}
for(const key of keys)if(values[key]!==undefined){
  const n=Number(values[key])
  if(String(n)!==values[key]||!Number.isInteger(n))throw Error('Invalid '+key)
  input[key]=n
}
const compressed=readFileSync(new URL('../validation/atlas.gz',import.meta.url))
const result=compareAtlas(readAtlas(gunzipSync(compressed,{maxOutputLength:ATLAS_MAX_BYTES})),input)
if(values.csv)process.stdout.write(atlasCsv(result))
else console.log(JSON.stringify(values.all?result:{settings:result.settings,selected:result.selected},null,2))


import {parseArgs} from 'node:util'
import {readFileSync} from 'node:fs'
import {burstCase} from '../src/burst.mjs'

export function burstOptions(extra={}){
  const flags=['case','device','drive','phase','index','order','shortError','longError','areaPct','biasPct','resolution']
  const {values:v}=parseArgs({options:{
    ...Object.fromEntries(flags.map(k=>[k,{type:'string'}])),
    csv:{type:'boolean'},...extra
  }})
  const {config,drive,meter,burst}=burstCase(v.case??'ramp')
  function integer(key,base){
    if(v[key]===undefined)return base
    if(!/^(0|-?[1-9]\d*)$/.test(v[key]))throw Error('Expected an integer for '+key)
    return Number(v[key])
  }
  for(const key of ['phase','index','shortError','longError'])burst[key]=integer(key,burst[key])
  for(const key of ['areaPct','biasPct'])meter[key]=integer(key,meter[key])
  burst.order=v.order??burst.order
  const device=v.device===undefined?config:JSON.parse(readFileSync(v.device,'utf8'))
  return {device,drive:v.drive??drive,meter,burst,resolution:integer('resolution',2048),integer,values:v}
}


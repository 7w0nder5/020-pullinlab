import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {PACKED_PROFILES} from '../packed/model.mjs'
export function gateEnergy(){
  const families=JSON.parse(gunzipSync(readFileSync(new URL('../pulse/mechanical.gz',import.meta.url))))
  return PACKED_PROFILES.map(({model,lengthUm,pct})=>{
    const f=families.find(r=>r.model===model&&r.lengthUm===lengthUm)
    const row=f.rows[pct-1]
    if(row.length!==10)throw Error('Missing paired fit')
    return Math.min(...row.map(r=>r[2]))
  })
}

import {gunzipSync} from 'node:zlib'
import {readFileSync} from 'node:fs'
import {tubeSummary} from '../src/tube.mjs'

export function tubeInputs(){
  const data=JSON.parse(gunzipSync(readFileSync(new URL('../validation/tube.gz',import.meta.url))))
  const summary=Object.fromEntries(['AB','BA'].map(k=>[k,tubeSummary(data.orders[k])]))
  return {orders:data.orders,summary}
}


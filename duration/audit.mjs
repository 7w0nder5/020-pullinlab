import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {gateEnergy} from '../gate/read.mjs'
import {PACKED_PROFILES} from '../packed/model.mjs'
import {durationBracket,durationCounts} from '../src/duration.mjs'

const bytes=f=>readFileSync(new URL('../'+f,import.meta.url))
const sha=b=>createHash('sha256').update(b).digest('hex')

export function verifyDuration(){
  const raw=bytes('duration/reference.gz')
  assert.equal(sha(raw),'5723a12a893082e4b576e769327ef179dd7cb482c7aa85e1670f9281ce7ea1f4')
  const doc=JSON.parse(gunzipSync(raw))
  for(const [name,hash] of Object.entries(doc.sources))assert.equal(sha(bytes(name)),hash,name)
  assert.equal(doc.schema,1)
  assert.equal(doc.rows.length,192000)
  assert.deepEqual(doc.profiles,PACKED_PROFILES.map(r=>[r.model,r.lengthUm,r.pct,r.shuntPct]))
  const energy=gateEnergy(),totals={direct:0,ceiling:0,floorExcess:0,outside:0}
  let minDen=Infinity,maxRecovered=0,maxExtra=0,all=0
  for(const [i,row] of doc.rows.entries()){
    const profile=Math.floor(i/24000),mv=i%24000+1
    const [a,b,c,d]=durationBracket(energy[profile],profile,mv)
    const {direct,ceiling,recovered,floorExcess,outside}=durationCounts(a,b)
    assert.deepEqual([a,b,c,d,direct,ceiling,floorExcess,outside],row,'duration row '+i)
    if(d)minDen=Math.min(minDen,b+d)
    else all++
    maxRecovered=Math.max(maxRecovered,recovered)
    maxExtra=Math.max(maxExtra,floorExcess)
    totals.direct+=direct
    totals.ceiling+=ceiling
    totals.floorExcess+=floorExcess
    totals.outside+=outside
  }
  assert.deepEqual(totals,doc.totals)
  assert.equal(totals.ceiling,1346860398713252)
  assert.equal(totals.direct-totals.ceiling+totals.floorExcess+totals.outside,330091105232)
  assert.deepEqual([minDen,maxRecovered,maxExtra],[16384,8386348,8381913])
  return {rows:doc.rows.length,all,totals,minDen,maxRecovered,maxExtra}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(verifyDuration())

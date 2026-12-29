import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {gzipSync,gunzipSync} from 'node:zlib'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {certifyRamp} from './tube-kernel.mjs'

const archive=new URL('./tube.gz',import.meta.url)
const digest=data=>createHash('sha256').update(data).digest('hex')
const fingerprint=()=>digest(readFileSync(new URL('./tube-kernel.mjs',import.meta.url)))
const overlap=(x,y,i)=>x[i]<=y[i+1]&&y[i]<=x[i+1]

export function calculateTubes(){
  const source=fingerprint(),orders={}
  for(const order of ['AB','BA']){
    const rows=certifyRamp(order)
    const finer=certifyRamp(order,42)
    assert.equal(rows.steps.length,6144)
    assert.equal(rows.readings.length,384)
    for(const [i,row] of rows.steps.entries()){
      const other=finer.steps[i]
      for(const k of [0,2,4,7,9])assert.ok(overlap(row,other,k),order+' tick '+i+' field '+k)
    }
    for(const [i,row] of rows.readings.entries()){
      const other=finer.readings[i]
      assert.deepEqual(row.slice(0,3),other.slice(0,3))
      assert.ok(overlap(row,other,3))
    }
    assert.deepEqual(rows.details.map(r=>r.tick),finer.details.map(r=>r.tick))
    for(const [i,item] of rows.details.entries())
      for(const [j,value] of item.samples.entries())assert.ok(overlap(value,finer.details[i].samples[j],0))
    orders[order]={...rows,refinement:{degree:finer.degree,widest:finer.widest,sha256:digest(JSON.stringify(finer))}}
    const maxima=[0,1,2,3].map(k=>Math.max(...rows.steps.map(r=>r[k])))
    console.log(order,rows.steps.length,rows.readings.length,maxima)
  }
  assert.equal(source,fingerprint())
  return {schema:1,source,orders}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2)
  if(args.length>1||args.length&&args[0]!=='--write')throw Error('Use --write to replace the archive')
  const data=calculateTubes()
  if(args.length)writeFileSync(archive,gzipSync(JSON.stringify(data),{level:9}))
  const bytes=readFileSync(archive)
  assert.deepEqual(JSON.parse(gunzipSync(bytes)),data)
  console.log('Verified',digest(bytes))
}


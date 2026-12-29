import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {robustFamily} from '../src/robust.mjs'
import {barrierCheck} from '../src/barrier.mjs'

const bytes=file=>readFileSync(new URL('../'+file,import.meta.url))
const hash=b=>createHash('sha256').update(b).digest('hex')
export function verifyRobust(){
  const raw=bytes('robust/fits.gz')
  assert.equal(hash(raw),'552b6a09242e9c238e99f64e11e5c0faf59e20c89129134948bbbb742c3877d5')
  const {schema,sources,families}=JSON.parse(gunzipSync(raw))
  assert.equal(schema,1)
  assert.equal(families.length,18)
  for(const [path,digest] of Object.entries(sources))assert.equal(hash(bytes(path)),digest,path)
  const refit=JSON.parse(bytes('validation/refit.json'))
  const widths=[],full=[],limiters=new Set()
  let pairs=0
  for(const model of ['stress','stretch'])for(let lengthUm=220;lengthUm<=300;lengthUm+=10){
    const f=robustFamily(refit,families,model,lengthUm)
    const row=f.peaks.paired
    widths.push(row.paired-f.peaks.corner.corner)
    full.push(f.peaks.full.full-row.paired)
    for(const r of f.points){
      assert(r.paired>=r.corner)
      assert(r.full>=r.paired)
      assert(r.limiting.some(i=>f.hull.includes(i)))
      for(const i of r.limiting)limiters.add(i)
      for(const [i,ref] of f.fits.entries()){
        const values=f.weights[i][r.pct-1],mv=r.limits[i]
        assert(barrierCheck(ref,r.pct,values,mv).proved)
        assert(!barrierCheck(ref,r.pct,values,mv+1).proved)
        pairs++
      }
    }
  }
  assert.equal(pairs,15642)
  return {pairs,limiters:[...limiters],pairedGain:[Math.min(...widths),Math.max(...widths)],
    singleLoss:[Math.min(...full),Math.max(...full)]}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(verifyRobust())

import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {ringBasis,ringRun} from '../src/ring.mjs'
import {flexInputs} from '../src/flex-study.mjs'

const bytes=file=>readFileSync(new URL('../'+file,import.meta.url))
const digest=data=>createHash('sha256').update(data).digest('hex')
const reference=id=>JSON.parse(bytes('validation/'+id+'-reference.json'))
function archive(){
  const raw=bytes('motion/motion.gz')
  assert.equal(digest(raw),'9b7748d1da5b4bf0d43af05bc590a7bd75eb6687f47662f31fa656da80b03eae')
  return JSON.parse(gunzipSync(raw))
}

export function ringCheckpoints(){
  return archive().families.flatMap(({model,lengthUm,cases})=>cases.map(
    ({count,voltagePermille,dampingMilli,hit})=>({model,lengthUm,count,voltagePermille,dampingMilli,hit})))
}

export function verifyRing(){
  const doc=archive()
  assert.equal(doc.schema,1)
  for(const [path,hash] of Object.entries(doc.sources))assert.equal(digest(bytes(path)),hash,path)
  const data=flexInputs(reference('beam'),reference('flex'))
  const keys=new Set()
  let samples=0,matched=0,hits=0
  const maxima=[{},{}]
  const tolerances={u:8e-5,velocity:8e-4,cap:1.2e-4,loss:1e-5,hit:2e-5}
  for(const {model,lengthUm,cases} of doc.families){
    const cache=new Map()
    for(const c of cases){
      const {voltagePermille,dampingMilli,count}=c
      keys.add([model,lengthUm,voltagePermille,dampingMilli,count].join('/'))
      assert(c.error<3e-10)
      assert.equal(c.readings.length,c.hit===null?129:Math.floor(c.hit*32)+1)
      samples+=c.readings.length
      if(count>6){
        assert([8,12,16].includes(count)&&model==='stretch'&&lengthUm===240)
        assert([924,925].includes(voltagePermille)&&dampingMilli===25&&c.hit>1&&c.hit<1.22)
        continue
      }
      if(!cache.has(count))cache.set(count,ringBasis(data,model,lengthUm,count,16))
      matched+=c.readings.length
      hits+=Number(c.hit!==null)
      for(const [i,steps] of [1024,2048].entries()){
        const out=ringRun(cache.get(count),voltagePermille,dampingMilli,steps)
        assert.equal(c.hit===null,out.hit===null)
        const metrics=maxima[i]
        metrics.balance=Math.max(metrics.balance??0,out.error)
        assert(metrics.balance<4e-12)
        function check(k,v){
          const value=Math.abs(v)
          assert(value<=tolerances[k]/(i===0?1:3.8),k+' error '+value)
          metrics[k]=Math.max(metrics[k]??0,value)
        }
        if(out.hit!==null)check('hit',out.hit-c.hit)
        for(const [j,values] of c.readings.entries()){
          const r=out.rows[j*steps/32]
          assert.equal(r.cycles,j/32)
          for(const [k,id] of ['u','velocity','cap','loss'].entries())check(id,r[id]-values[k])
        }
      }
    }
  }
  assert.equal(keys.size,160)
  assert.equal(samples,12026)
  for(const k of Object.keys(tolerances))assert(maxima[1][k]<maxima[0][k]/3.7)
  return {trajectories:keys.size,samples,matched,hits,maxima}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(verifyRing())

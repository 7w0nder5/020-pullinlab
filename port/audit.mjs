import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {ringBasis} from '../src/ring.mjs'
import {portRun,PORT_DRAINS} from '../src/port.mjs'
import {robustMaterials} from '../src/robust.mjs'

const bytes=file=>readFileSync(new URL('../'+file,import.meta.url))
const digest=data=>createHash('sha256').update(data).digest('hex')
const keys=['cycles','u','velocity','cap','term','charge','mech','field','work','drive','drain','loss','balance']
const limits=[3.1e-5,2.2e-4,.0021,1.4e-4,2e-5,2.6e-5,9e-5,2.2e-4,6e-5,3.5e-5,3.3e-4,2e-5,5e-11]

export function verifyPort(){
  const raw=bytes('port/reference.gz')
  assert.equal(digest(raw),'e1076104469c7de0c87539e16c757c38c2b787ea11522e33ddcedffd484477c6')
  const doc=JSON.parse(gunzipSync(raw))
  assert.equal(doc.schema,1)
  for(const [path,hash] of Object.entries(doc.sources))assert.equal(digest(bytes(path)),hash,path)
  const refit=JSON.parse(bytes('validation/refit.json'))
  const seen=new Set(),bases=new Map(),orders=new Map()
  const maxima=[{},{}]
  let grazing=0
  let samples=0,matched=0,hits=0,after=0,runs=0
  for(const c of doc.cases){
    const {settings:s}=c
    const {model,lengthUm,fit,count,drainDiv}=s
    seen.add(JSON.stringify(s))
    samples+=c.samples.length
    assert(c.error<4e-11)
    if(c.hit===null)assert(c.peak[1]<.8)
    else assert(Math.abs(c.final[1]-.8)<1e-10&&c.final[0]===c.hit&&c.peak[0]===c.hit)
    assert.equal(c.samples.length,c.hit===null?129:Math.floor(c.hit*32)+1)
    if(model==='stretch'&&lengthUm===300&&fit===1&&s.mv===18000&&s.width===1533){
      assert.equal(c.cut[0],1533/8192)
      assert.equal(c.hit!==null,drainDiv<=2)
      orders.set([count,drainDiv].join('/'),c)
    }
    if(s.mv===0||s.width===0){
      assert(c.cut)
      for(const p of [...c.samples,c.cut,c.final])assert.deepEqual([p[1],p[4],p[5],p[8]],[0,0,0,0])
    }
    if(count>6){
      assert([8,12].includes(count))
      continue
    }
    const key=[model,lengthUm,fit,count].join('/')
    if(!bases.has(key)){
      const ref=robustMaterials(refit,model,lengthUm).fits[fit]
      bases.set(key,ringBasis([ref],model,lengthUm,count,16))
    }
    runs++
    matched+=c.samples.length
    if(c.hit!==null){hits++;if(c.cut)after++}
    if(s.width===2192){
      grazing++
      assert([14430,14431,14432].includes(s.mv))
      const b=bases.get(key)
      const coarse=portRun(b,s)
      assert(coarse.nearStop)
      if(s.mv===14431)assert(coarse.hit===null&&c.hit!==null)
      const fine=portRun(b,s,8192,8)
      assert.equal(fine.hit===null,c.hit===null)
      if(c.hit!==null)assert(Math.abs(fine.hit-c.hit)<4.4e-6)
      assert(Math.abs(fine.peak.u-c.peak[1])<4e-8)
      for(const [j,values] of c.samples.entries()){
        const r=fine.rows[j*32]
        assert.equal(r.cycles,j/32)
        for(const [k,name] of keys.entries())assert(Math.abs(r[name]-values[k])<limits[k],name)
      }
      continue
    }
    for(const [i,steps] of [1024,2048].entries()){
      const out=portRun(bases.get(key),s,steps)
      const m=maxima[i]
      assert(out.error<1.5e-11)
      assert.equal(out.hit===null,c.hit===null)
      assert.equal(out.cut===null,c.cut===null)
      function compare(name,diff,tolerance){
        const error=Math.abs(diff)
        assert(error<=tolerance/(i&&name!=='balance'?3.5:1),name+' '+error+' '+key)
        m[name]=Math.max(m[name]??0,error)
      }
      function row(a,b){
        assert.equal(b.length,keys.length)
        for(const [j,name] of keys.entries())compare(name,a[name]-b[j],limits[j])
      }
      if(out.hit!==null)compare('hit',out.hit-c.hit,4.5e-6)
      if(out.cut){assert.equal(out.cut.cycles,c.cut[0]);row(out.cut,c.cut)}
      row(out.final,c.final)
      row(out.peak,c.peak)
      for(const [j,values] of c.samples.entries()){
        const r=out.rows[j*steps/32]
        assert.equal(r.cycles,j/32)
        row(r,values)
      }
    }
  }
  assert.deepEqual([seen.size,runs,samples,matched,hits,after],[131,119,12400,11314,38,18])
  assert.equal(grazing,3)
  assert.equal(orders.size,30)
  for(const div of PORT_DRAINS){
    const a=orders.get('8/'+div),b=orders.get('12/'+div)
    assert(Math.abs(a.peak[1]-b.peak[1])<4e-5)
    assert(Math.abs(a.peak[0]-b.peak[0])<4.1e-5)
  }
  for(const key of ['cycles','hit','u','velocity','cap','term','field','charge','work','drive','drain','loss'])
    assert(maxima[1][key]<maxima[0][key]/3.5,key)
  return {trajectories:seen.size,runs,samples,matched,hits,after,grazing,maxima}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(verifyPort())

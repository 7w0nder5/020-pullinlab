import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {spectrumFamily,spectrumShape,SPECTRUM_LEVELS} from '../src/spectrum.mjs'
import {flexInputs} from '../src/flex-study.mjs'

const bytes=file=>readFileSync(new URL('../'+file,import.meta.url))
const digest=data=>createHash('sha256').update(data).digest('hex')
const reference=id=>JSON.parse(bytes('validation/'+id+'-reference.json'))

export function verifySpectrum(){
  const archive=bytes('spectrum/reference.gz')
  assert.equal(digest(archive),'53cc4098b6f81c4dc07aa73163302911663afdc0408e15f73871fb20e02cc64e')
  const refs=JSON.parse(gunzipSync(archive))
  assert.equal(refs.schema,1)
  for(const [path,hash] of Object.entries(refs.sources))assert.equal(digest(bytes(path)),hash,path)
  const inputs=flexInputs(reference('beam'),reference('flex'))
  const maxima={}
  function bound(key,error,tol){
    const value=Math.abs(error)
    assert(value<=tol,key+' '+value+' exceeds '+tol)
    maxima[key]=Math.max(maxima[key]??0,value)
  }
  const families=new Set()
  let modes=0,samples=0
  for(const {model,lengthUm,records} of refs.families){
    const f=spectrumFamily(inputs,model,lengthUm)
    families.add(model+'-'+lengthUm)
    bound('exponent',f.points.at(-2).exponent-.25,2e-5)
    assert.deepEqual(records.map(r=>r.level),SPECTRUM_LEVELS)
    for(const [j,row] of records.entries()){
      const trial=f.points[j]
      const {point}=trial
      bound('midpoint',point.u-row.u,2e-10)
      bound('bias',point.voltage-row.volts,1e-9)
      bound('staticBvp',row.residual,2e-9)
      assert.equal(row.modes.length,4)
      for(const [i,r] of row.modes.entries()){
        const m=trial.modes[i]
        assert.equal(m.odd,i%2===1)
        bound('eigen',m.mu*204.8-r.eigen,7e-6)
        if(i===0&&row.level===100000){
          assert.equal(m.ratio,0)
          bound('neutral',r.eigen,3e-8)
        }else bound('frequency',m.ratio-Math.sqrt(r.eigen/records[0].modes[0].eigen),1e-9)
        bound('gain',m.gain-r.gain,7e-9)
        bound('ritz',m.residual,2e-12)
        bound('modeBvp',r.residual,5e-8)
        const profile=spectrumShape(point,m)
        assert.equal(r.samples.length,33)
        for(const [k,v] of r.samples.entries()){
          bound('shape',profile[k].shape-v,5e-8)
          samples++
        }
        modes++
      }
    }
  }
  assert.equal(families.size,18)
  assert.equal(modes,1800)
  assert.equal(samples,59400)
  return {families:families.size,modes,samples,maxima}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(verifySpectrum())

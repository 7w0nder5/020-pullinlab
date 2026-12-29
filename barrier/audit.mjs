import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {flexInputs} from '../src/flex-study.mjs'
import {barrierFamily,barrierStudy} from '../src/barrier.mjs'

const bytes=file=>readFileSync(new URL('../'+file,import.meta.url))
const hash=b=>createHash('sha256').update(b).digest('hex')
const reference=name=>JSON.parse(bytes('validation/'+name+'-reference.json'))
export function verifyBarrier(){
  const raw=bytes('barrier/bounds.json')
  assert.equal(hash(raw),'4cab01f54f60fd7c7b4dd6b005a39fe1b00c8b470a7a0bd40c0f59113cc1a30c')
  const {schema,sources,families}=JSON.parse(raw)
  assert.equal(schema,1)
  assert.equal(families.length,18)
  for(const [path,digest] of Object.entries(sources))assert.equal(hash(bytes(path)),digest,path)
  const inputs=flexInputs(reference('beam'),reference('flex'))
  const gains=[]
  for(const {model,lengthUm} of inputs){
    const f=barrierFamily(inputs,families,model,lengthUm)
    assert(f.curves[0].every((r,i)=>r.limit<=f.curves[1][i].limit))
    const {maxima}=barrierStudy(f,{model,lengthUm,pct:50,mv:0,ends:true})
    const [before,after]=maxima
    gains.push(after.limit-before.limit)
    for(const [i,{pct,limit}] of maxima.entries()){
      const s={model,lengthUm,pct,mv:limit,ends:!!i}
      assert(barrierStudy(f,s).result.proved)
      assert.equal(barrierStudy(f,{...s,mv:limit+1}).tight,null)
    }
  }
  assert.equal(gains.length,18)
  return {pairs:gains.length*79,checks:gains.length*79*4,minGainMv:Math.min(...gains),maxGainMv:Math.max(...gains)}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(verifyBarrier())

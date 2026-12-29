import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {loadingPair} from '../src/loading.mjs'

const input=name=>readFileSync(new URL(name,import.meta.url))
export function verifyLoading(resolution=2048){
  assert.equal(createHash('sha256').update(input('loading-reference.gz')).digest('hex'),
    'cfcaade0cb3fc5c892537eec839ca857c56de4c637f6407de13e0487d111d601')
  const data=JSON.parse(gunzipSync(input('loading-reference.gz')))
  assert.equal(createHash('sha256').update(input('loading.py')).digest('hex'),data.source)
  const worst={},examples={},kinds={neither:0,both:0,induced:0,avoided:0}
  let samples=0,different=0,partial=0,margin=Infinity
  for(const [index,item] of data.rows.entries()){
    const {config,drive,meter,phase}=item
    const pair=loadingPair(config,drive,meter,{phase,reading:null},{resolution,trace:false})
    kinds[pair.kind]++
    for(const mode of ['off','on']){
      const r=pair[mode],target=item[mode],label=index+'/'+mode
      function compare(key,actual,reference=0){
        const error=Math.abs(actual-reference)
        assert.ok(Number.isFinite(error),label+' '+key)
        if(!Object.hasOwn(worst,key)||worst[key]<error){
          worst[key]=error
          examples[key]=label
        }
      }
      assert.equal(r.hitUs===null,target.hitTick===null,label+' stop')
      if(r.hitUs!==null)compare('stopPeriods',r.hitUs/r.device.periodUs,target.hitTick/512)
      compare('peak',r.peak,target.peak)
      assert.equal(r.samples.length,target.samples.length,label+' length')
      samples+=r.samples.length
      different+=r.wrong
      for(const [i,s] of r.samples.entries()){
        const [tick,code,fixed,u,v,before,held]=target.samples[i]
        assert.equal(s.tick,tick,label+' tick')
        assert.equal(s.code,code,label+' code '+i)
        assert.equal(s.stationary,fixed,label+' fixed '+i)
        compare('travel',s.u,u)
        compare('speed',s.v,v)
        compare('sense',s.beforeV/r.device.vpi,before)
        compare('hold',s.heldV/r.device.vpi,held)
        for(const a of [s.raw,s.fixed])margin=Math.min(margin,Math.abs(a-Math.floor(a)-.5))
      }
      const end=r.endState
      assert.equal(end.charging,target.active,label+' active')
      if(end.charging)partial++
      const vector=[end.u,end.v,end.terminalV/r.device.vpi,end.driveWork,end.senseWork,end.loss,
        end.supplied,end.resistor,end.sharing,end.reset,end.electric,end.mechanical]
      assert.equal(vector.length,target.end.length)
      for(const [i,z] of vector.entries())compare(i<3?'finalState':'finalEnergy',z,target.end[i])
      compare('balance',r.maxBalance)
      compare('motionBalance',r.maxMotionBalance)
    }
  }
  assert.equal(data.rows.length,162)
  assert.deepEqual(kinds,{neither:31,both:40,induced:91,avoided:0})
  assert.deepEqual([samples,different,partial],[11579,4623,82])
  assert.ok(margin>1e-5)
  const factor=(2048/resolution)**4
  for(const [key,error] of Object.entries(worst)){
    const bound=['balance','finalEnergy'].includes(key)?2.5e-8:6e-9
    assert.ok(error<bound*factor,key+' '+error+' in '+examples[key])
  }
  return {resolution,pairs:data.rows.length,kinds,samples,different,partial,margin,worst,examples}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2)
  if(args.length>1||args.length===1&&args[0]!=='--refine')throw Error('Use --refine to check three time steps')
  for(const resolution of args.length?[1024,2048,4096]:[1024])console.log(JSON.stringify(verifyLoading(resolution)))
}

import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {prepareDual,DUAL_PLANS,DUAL_LIMITS,DUAL_DEFAULT} from '../src/dual.mjs'
import {METER_DEFAULT,METER_CHOICES} from '../src/meter.mjs'

const bytes=name=>readFileSync(new URL(name,import.meta.url))
const digest=data=>createHash('sha256').update(data).digest('hex')
export function verifyDual(){
  const raw=bytes('dual.gz')
  assert.equal(digest(raw),'924e1c52d85a0b3de86c2faf80a762150d8b94e681d2938fde81235d5d4e06aa')
  const data=JSON.parse(gunzipSync(raw))
  assert.deepEqual(Object.keys(data.sources),['dual.cpp','dual.py'])
  for(const [name,sha] of Object.entries(data.sources))assert.equal(digest(bytes(name)),sha)
  assert.deepEqual(data.options,['-std=c++17','-O3','-ffp-contract=off','-Wall','-Wextra','-Wpedantic'])
  assert.equal(data.cases.length,126)
  let cases=0,checked=0,observations=0,labels=0,regions=0,maxDiameterError=0,maxChargeError=0
  const wins=[0,0,0],ties=[0,0,0],losses=[0,0,0],repeated=[0,0,0]
  for(const senseTicks of METER_CHOICES.senseTicks)for(const holdRatio of METER_CHOICES.holdRatio)
    for(const parasiticPct of METER_CHOICES.parasiticPct){
      const {rc,h,p,rows}=data.cases[cases++]
      assert.deepEqual([rc,h,p],[senseTicks,holdRatio,parasiticPct])
      assert.equal(rows.length,768)
      const engine=prepareDual({...METER_DEFAULT,senseTicks,holdRatio,parasiticPct})
      const ref=[]
      for(const tolerance of DUAL_LIMITS){
        const ranking=engine.rank(32,tolerance)
        const diff=ranking.pair.diameter-ranking.single.diameter
        if(Math.abs(diff)<1e-12)ties[tolerance]++
        else if(diff<0)wins[tolerance]++
        else losses[tolerance]++
        for(const item of ranking.rows)ref[3*item.id+tolerance]=item
      }
      for(const {id,firstTicks,secondTicks} of DUAL_PLANS)for(const tolerance of DUAL_LIMITS){
        const k=3*id+tolerance
        const [a,b,e,c,n,l,d,q]=rows[k]
        const result=ref[k]
        assert.deepEqual([a,b,e,c],[firstTicks,secondTicks,tolerance,result.regions])
        assert.equal(n,c*(2*e+1)*(b?2*e+1:1))
        assert.ok(Number.isInteger(l)&&l>=1&&l<=n)
        if(e===0)regions+=c
        observations+=n
        labels+=l
        const error=Math.abs(result.diameter-d)
        const energy=Math.abs(result.charge-q)
        maxDiameterError=Math.max(maxDiameterError,error)
        maxChargeError=Math.max(maxChargeError,energy)
        if(error>1e-9||energy>1e-12)assert.fail(JSON.stringify({case:cases,id,e,a,b,d,q,result}))
        if(e>0)assert.ok(result.diameter>=ref[k-1].diameter)
        if(a===b){
          assert.equal(result.diameter,ref[3*(a-1)+e].diameter)
          repeated[e]++
        }
        const witness=engine.inspect({...DUAL_DEFAULT,firstTicks,secondTicks,tolerance,focus:'worst'})
        assert.equal(witness.diameter,result.diameter)
        checked++
      }
    }
  assert.deepEqual([cases,checked,regions,observations,labels],[126,96768,30435262,1008273396,266313935])
  assert.deepEqual([wins,ties,losses,repeated],[[115,110,102],[0,5,12],[11,11,12],[1890,1890,1890]])
  return {cases,checked,regions,observations,labels,wins,ties,losses,repeated,maxDiameterError,maxChargeError}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(verifyDual())

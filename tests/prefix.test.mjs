import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {STRESS_COVERAGE,stressBlock} from '../src/stress.mjs'
import {WITNESS_OUTPUTS} from '../src/witness.mjs'
import {enduranceInputs} from '../tools/endurance-files.mjs'
import {enduranceBlock} from '../src/endurance.mjs'
import {verifyPrefix} from '../validation/prefix.mjs'
import {PREFIX_LABELS,prefixOptions,prefixSolve,prefixTarget,prefixPlan,
  prefixCertificate,prefixStudy,prefixCsv} from '../src/prefix.mjs'

const groups=Array.from({length:16},(_,i)=>prefixOptions(i))
const profiles=['main','control']
const runs=Object.fromEntries(profiles.map(profile=>[profile,enduranceInputs(profile)]))
const get=(profile,offset)=>enduranceBlock(runs[profile],offset)
const cli=(...args)=>execFileSync(process.execPath,
  [fileURLToPath(new URL('../tools/prefix.mjs',import.meta.url)),...args],{encoding:'utf8'})
const modes=[[false,false,280,40],[false,true,565,46],[true,false,792,42],[true,true,807,48]]

test('all shortened CSV streams match the exact replayed binary and hardware reports',()=>{
  assert.deepEqual(verifyPrefix(),{costs:[280,565,792,807],edgesPerImplementation:4888,negativeChecksPerImplementation:8})
})

test('only new coverage can end an optimal prefix',()=>{
  assert.equal(PREFIX_LABELS.length,48)
  assert.equal(new Set(PREFIX_LABELS).size,48)
  assert.equal(groups.flat().length,162)
  for(const [i,options] of groups.entries()){
    let before=0n,length=0
    for(const r of options){
      assert.equal(r.offset,i)
      assert.ok(r.length>length)
      assert.equal(r.covered&before,before)
      assert.notEqual(r.covered,before)
      before=r.covered;length=r.length
    }
  }
  for(const offset of [16,1.5,-1,'1'])assert.throws(()=>prefixOptions(offset))
  assert.throws(()=>prefixStudy('false',true))
})

test('exact mask DP obtains the matching integer lower bound on all four objectives',()=>{
  for(const [wait,diff,cost,goals] of modes){
    const p=prefixStudy(wait,diff)
    assert.equal(p.cost,cost)
    assert.equal(p.goals,goals)
    assert.equal(p.ways,'1')
    assert.equal(p.certificate.lower,cost)
    assert.equal(p.certificate.checked,162)
    const all=p.choices.flatMap(r=>r.added)
    assert.equal(new Set(all).size,goals)
    assert.deepEqual(new Set(all),new Set(PREFIX_LABELS.filter((_,i)=>prefixTarget(wait,diff)&1n<<BigInt(i))))
    const reverse=prefixSolve(groups.toReversed(),prefixTarget(wait,diff))
    assert.equal(reverse.cost,cost)
    assert.equal(reverse.ways,1n)
    assert.deepEqual(reverse.selected.map(r=>r.offset).reverse(),p.choices.map(r=>r.offset))
  }
})

test('independent inequality check at every length, including all unchanged stretches',()=>{
  for(const [wait,diff,cost] of modes){
    const {prices}=prefixStudy(wait,diff).certificate
    assert.equal(Object.values(prices).reduce((sum,x)=>sum+x,0),cost)
    const weights=PREFIX_LABELS.map(k=>prices[k]??0)
    for(const group of groups){
      let p=0,total=0
      for(let length=1;length<=2048;length++){
        if(group[p]?.length===length){
          const mask=group[p++].covered
          total=weights.reduce((sum,price,j)=>sum+price*Number(mask>>BigInt(j)&1n),0)
        }
        assert.ok(total<=length)
      }
    }
  }
})

test('a trigger with a 511-tick configuration need not survive until the due edge',()=>{
  const base=prefixStudy()
  assert.deepEqual(base.choices.map(r=>[r.offset,r.length]),[[1,4],[3,260],[6,5],[7,5],[8,6]])
  for(const profile of profiles){
    const rows=base.choices.flatMap(r=>get(profile,r.offset).rows.slice(0,r.length))
    assert.ok(rows.some(r=>r.activeDelay===511&&r.first_trip))
    assert.ok(!rows.some(r=>r.activeDelay===511&&r.cut_active))
    const cut=get(profile,2)
    assert.equal(cut.values[2].first_trip,1)
    assert.equal(cut.values[512].cut_active,0)
    assert.equal(cut.values[513].cut_active,1)
    assert.equal(prefixStudy(true).choices.find(r=>r.offset===2).length,514)
  }
})

test('weight changes, duplicated offsets and shortened plans cannot silently certify',()=>{
  const p=prefixStudy(true,true),v=p.certificate.prices
  for(const patch of [{'main.cut_511':515},{'main.arm_while_pending':-1},{'main.delay_1':1.5},{bad:1}]){
    assert.throws(()=>prefixCertificate(groups,p,{...v,...patch}))
  }
  assert.throws(()=>prefixCertificate(groups,{...p,cost:806}))
  assert.throws(()=>prefixCertificate(groups,{...p,choices:p.choices.slice(1)}))
  assert.throws(()=>prefixCertificate(groups,{...p,choices:[...p.choices,p.choices[0]]}))
  assert.throws(()=>prefixCertificate(groups.slice(1),p))
  assert.throws(()=>prefixPlan(groups.slice(0,1),true,true))
  const before=prefixStudy()
  before.certificate.prices['main.delay_1']=999
  assert.equal(prefixStudy().certificate.prices['main.delay_1'],1)
})

test('mask solver counts equal-cost optima and enforces one option per group',()=>{
  const a={offset:0,length:4,covered:1n},b={offset:1,length:4,covered:1n},c={offset:2,length:2,covered:2n}
  assert.equal(prefixSolve([[a],[b],[c]],3n).ways,2n)
  assert.throws(()=>prefixSolve([[a,c]],3n))
  assert.throws(()=>prefixSolve([],1n))
  assert.throws(()=>prefixSolve([[a]],0n))
})

test('both runs hit every required label and all six differences occur in the exported traces',()=>{
  const p=prefixStudy(true,true)
  const text=prefixCsv(p,get)
  assert.equal(cli('--wait','--differences','--csv'),text)
  assert.deepEqual(JSON.parse(cli('--wait','--differences')),p)
  const [header,...lines]=text.trimEnd().split('\n')
  assert.equal(lines.length,1614)
  const keys=header.split(',')
  const diff=new Set()
  const accepted=[]
  for(const [i,s] of lines.entries()){
    const values=s.split(',')
    assert.equal(values.length,keys.length)
    const item=Object.fromEntries(keys.map((k,j)=>[k,values[j]]))
    const {profile,offset,tick}=item
    assert.equal(profile,profiles[Number(i>=807)])
    const blockIndex=runs[profile].selections.indexOf(Number(offset))
    const wire=runs[profile].wire.readUIntLE(3*(blockIndex*2048+Number(tick)),3)
    const [run,alarm,first,index,ovf,cut]=WITNESS_OUTPUTS.map(k=>Number(item[k]))
    assert.equal(run+alarm*32+first*64+index*128+ovf*32768+cut*65536,wire)
    if(i<807)accepted.push(item)
    else{
      const other=accepted[i-807]
      assert.equal(offset,other.offset)
      assert.equal(tick,other.tick)
      for(const key of WITNESS_OUTPUTS)if(item[key]!==other[key])diff.add(key)
    }
    if(tick==='0')assert.equal(item.reset,'1')
  }
  assert.equal(diff.size,6)
  assert.equal(STRESS_COVERAGE.length,20)
  assert.throws(()=>prefixCsv(p,(profile,offset)=>stressBlock(profile,offset)))
})

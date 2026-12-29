import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {DEFAULTS} from '../src/lab.mjs'
import {readout} from '../src/readout.mjs'
import {FRONTS,pairedAudit} from '../src/paired.mjs'
import {designIndex,designAt,designClocks,designCases,designCohort,
  designCsv,designReplay,designScore,selectDesign,THRESHOLDS,DESIGN_COUNT,LEAD_US} from '../src/design.mjs'

const saved=name=>JSON.parse(readFileSync(new URL('../validation/'+name+'.json',import.meta.url)))
const data=saved('design')
const stream=codes=>codes.map((code,us)=>({us,code}))

test('threshold, persistence and flat array indices are one-to-one',()=>{
  assert.equal(DESIGN_COUNT,528)
  for(let i=0;i<DESIGN_COUNT;i++){
    const {threshold,n}=designAt(i)
    assert.equal(designIndex(threshold,n),i)
  }
  for(const i of [-1,528,1.5,null,'0'])assert.throws(()=>designAt(i))
  for(const pair of [[1537,1],[1536,0],[1536,17],['1536',2]])assert.throws(()=>designIndex(...pair))
})

test('independent damping sets keep every waveform and all its phases together',()=>{
  const tune=[...designCases('tuning')],check=[...designCases('holdout')]
  assert.equal(tune.length,372)
  assert.equal(check.length,310)
  assert.equal(new Set([...tune,...check].map(t=>JSON.stringify(t))).size,682)
  const damping=new Set(tune.map(t=>t.dampingMilli))
  for(const t of check)assert.ok(!damping.has(t.dampingMilli))
  assert.throws(()=>[...designCases('test')])
})

test('window minima agree with a scalar run counter including equality, gaps and short frames',()=>{
  let seed=5659
  for(let length=0;length<=193;length+=length<20?1:17){
    const codes=Array.from({length},()=>{
      seed=(Math.imul(seed,1664525)+1013904223)>>>0
      return seed%3===0?THRESHOLDS[seed%33]:seed%2600
    })
    const first=designClocks(stream(codes))
    for(let i=0;i<DESIGN_COUNT;i++){
      const {threshold,n}=designAt(i)
      let streak=0
      const expected=codes.findIndex(code=>(streak=code>=threshold?streak+1:0)===n)
      assert.equal(first[i],expected)
    }
  }
  const exact=designClocks(stream(Array(16).fill(2176)))
  assert.equal(exact[designIndex(2176,16)],15)
})

test('bad ADC data and unsorted clocks fail before a result is returned',()=>{
  for(const codes of [[-1],[8192],[1.2],[NaN],['1440']])assert.throws(()=>designClocks(stream(codes)))
  assert.throws(()=>designClocks([{us:0,code:1},{us:0,code:2}]))
  assert.throws(()=>designClocks([{us:-0.1,code:1}]))
})

test('deadlines are inclusive and a late detection is distinct from a miss',()=>{
  const s=stream([1536,1536])
  assert.equal(designReplay(s,1.625,1536,2,.625).verdict,'onTime')
  assert.equal(designReplay(s,1.624,1536,2,.625).verdict,'late')
  assert.equal(designReplay(s,3,1536,3,.625).verdict,'miss')
  assert.equal(designReplay(s,null,1536,2).verdict,'falseAlarm')
  assert.equal(designReplay(s,null,1536,3).verdict,'quiet')
})

test('ADC rounding on the 98% step agrees with refined integration at 6.875 microseconds',()=>{
  const config={...DEFAULTS,dampingMilli:5,voltagePct:98}
  for(const steps of [512,1024,2048]){
    const sample=readout(config,'step',FRONTS[0],steps).phases[0].samples[11]
    assert.equal(sample.us,6.875)
    assert.equal(sample.code,steps===512?3194:3195)
  }
  assert.equal(data.resolution,1024)
})

test('archived tuning and held-out counts reproduce exactly from raw mechanical trajectories',()=>{
  for(const key of ['tuning','holdout'])assert.deepEqual(designCohort(key),data[key])
})

test('at the hardware default all 64 tuning settings agree with the paired study',()=>{
  const pairs=saved('paired')
  for(let n=1;n<=16;n++){
    const stats=pairedAudit(pairs,n).stats
    stats.forEach((s,i)=>{
      const r=designScore(data.tuning,i,0,designIndex(1536,n))
      assert.deepEqual([r.misses,r.falseAlarms,r.late],[s.misses,s.falseAlarms,0])
    })
  }
})

test('a stricter acquisition deadline never gains timely trips or changes missed detections',()=>{
  for(const split of [data.tuning,data.holdout])for(let p=0;p<4;p++){
    for(let i=0;i<DESIGN_COUNT;i++){
      let prev=split.hits
      for(const lead of LEAD_US){
        const s=designScore(split,p,lead,i)
        assert.equal(s.onTime+s.late+s.misses,split.hits)
        assert.ok(s.onTime<=prev && s.onTime>=0)
        assert.ok(s.falseAlarms>=0 && s.falseAlarms<=split.clears)
        prev=s.onTime
      }
    }
  }
})

test('more required samples and higher thresholds cannot gain detections',()=>{
  for(const split of [data.tuning,data.holdout])for(let p=0;p<4;p++)
    for(let i=0;i<DESIGN_COUNT;i++){
      const s=designScore(split,p,.625,i)
      const neighbors=[]
      if(s.n<16)neighbors.push(i+33)
      if(s.threshold<2176)neighbors.push(i+1)
      for(const j of neighbors){
        const t=designScore(split,p,.625,j)
        assert.ok(t.falseAlarms<=s.falseAlarms && t.misses>=s.misses && t.onTime<=s.onTime)
      }
    }
})

test('selection obeys an exact integer cap and orders ties without reading holdout data',()=>{
  for(const pct of [0,1,2,5,10,25,100])for(let p=0;p<4;p++)for(const lead of LEAD_US){
    const {selected:s,feasible}=selectDesign(data.tuning,p,lead,pct)
    let count=0
    for(let i=0;i<DESIGN_COUNT;i++){
      const t=designScore(data.tuning,p,lead,i)
      if(t.falseAlarms*100>data.tuning.clears*pct)continue
      count++
      assert.ok(s.onTime>=t.onTime)
      if(s.onTime===t.onTime){
        assert.ok(s.falseAlarms<=t.falseAlarms)
        if(s.falseAlarms===t.falseAlarms){
          assert.ok(s.misses<=t.misses)
          if(s.misses===t.misses)assert.ok(s.index<=t.index)
        }
      }
    }
    assert.equal(count,feasible)
  }
  for(const cap of [-1,101,'5',2.5])assert.throws(()=>selectDesign(data.tuning,3,.625,cap))
  assert.throws(()=>selectDesign(data.tuning,4,.625,5))
  assert.throws(()=>selectDesign(data.tuning,3,.7,5))
})

test('an infeasible cap is explicit and never returns an out-of-budget design',()=>{
  const empty=structuredClone(data.tuning)
  empty.profiles[0].falseAlarms.fill(1)
  assert.deepEqual(selectDesign(empty,0,0,0),{selected:null,feasible:0})
})

test('frozen setting distinguishes late results from missing calls on unseen damping levels',()=>{
  const {selected:s}=selectDesign(data.tuning,3,.625,5)
  assert.deepEqual([s.threshold,s.n,s.falseAlarms,s.onTime],[1504,1,265,4677])
  const t=designScore(data.holdout,3,.625,s.index)
  assert.deepEqual([t.falseAlarms,t.misses,t.late,t.onTime],[256,0,644,3868])
})

test('one held-out step accounts for all 32 false alarms at the zero training cap',()=>{
  const {selected:s}=selectDesign(data.tuning,3,.625,0)
  assert.deepEqual([s.threshold,s.n,s.falseAlarms],[1696,1,0])
  assert.equal(designScore(data.holdout,3,.625,s.index).falseAlarms,32)
  const result=readout({...DEFAULTS,dampingMilli:5,voltagePct:92},'step',FRONTS[3])
  assert.equal(result.hitUs,null)
  for(const p of result.phases)
    assert.equal(designReplay(p.samples,null,s.threshold,s.n).verdict,'falseAlarm')
  assert.equal(designReplay(result.phases[0].samples,null,s.threshold,s.n).alarmUs,9.375)
})

test('design CSV marks exactly one frozen rule in each cohort',()=>{
  const rows=designCsv(data,3,.625,5).trimEnd().split('\r\n').slice(1).map(r=>r.split(','))
  assert.equal(rows.length,1056)
  assert.deepEqual(rows.filter(r=>r[6]==='1').map(r=>r.slice(4,8)),[
    ['1504','1','1','tuning'],['1504','1','1','holdout']])
})

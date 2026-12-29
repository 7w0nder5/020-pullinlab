import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {NOISE_RULES,NOISE_AMPLITUDES,RETENTIONS,NOISE_LEAD,noiseStudy,tripDistribution,
  noiseEnvelope,noiseVerdict,noiseCsv} from '../src/noise.mjs'
import {designIndex,designScore} from '../src/design.mjs'
const read=name=>JSON.parse(readFileSync(new URL('../validation/'+name+'.json',import.meta.url)))
const grid=read('noise')
const raw=codes=>codes.map((code,us)=>({code,us}))
const close=(a,b,tol=2e-12)=>assert.ok(Math.abs(a-b)<=tol,a+' versus '+b)

// Enumerate the uncompressed paths, including a redraw that keeps the old value.
function exhaustive(codes,T,n,A,rho){
  const first=Array(codes.length).fill(0)
  let silent=0
  function step(i,remaining,run,last){
    if(i===codes.length){silent+=remaining;return}
    for(let e=-A;e<=A;e++){
      const p=i===0?1/(2*A+1):(1-rho)/(2*A+1)+(e===last?rho:0)
      const next=codes[i]+e>=T?run+1:0
      if(next===n)first[i]+=remaining*p
      else if(p)step(i+1,remaining*p,next,e)
    }
  }
  step(0,1,0,null)
  return {first,silent}
}

test('grouped error states agree with explicit enumeration of all integer paths',()=>{
  const codes=[1499,1500,1501,1498,1500,1502]
  for(const n of [1,2,3,4,6,16])for(const rho of [0,0.2,0.875,1]){
    const ref=exhaustive(codes,1500,n,2,rho)
    const trial=tripDistribution(raw(codes),1500,n,2,rho)
    trial.first.forEach((v,i)=>close(v,ref.first[i]))
    close(trial.silent,ref.silent)
  }
})

test('stationary single-clock crossing probability is independent of persistence of the offset',()=>{
  for(const rho of RETENTIONS){
    const r=tripDistribution(raw([1498]),1500,1,4,rho)
    close(r.first[0],3/9)
    close(r.silent,6/9)
  }
})

test('requiring one high and requiring a run reverse the effect of correlation',()=>{
  const s=raw([1499,1499])
  const p=(n,rho)=>1-tripDistribution(s,1500,n,1,rho).silent
  close(p(1,0),5/9)
  close(p(1,1),1/3)
  close(p(2,0),1/9)
  close(p(2,1),1/3)
})

test('empty, deterministic and too-short frames keep the correct no-trip mass',()=>{
  assert.equal(tripDistribution([],1500,1,2,0).silent,1)
  assert.equal(tripDistribution(raw([8191]),1500,2,2,1).silent,1)
  const dist=tripDistribution(raw([0,1499,1500,1501,0,1500]),1500,2,0,.875)
  assert.deepEqual([...dist.first],[0,0,0,1,0,0])
  assert.equal(dist.silent,0)
  assert.equal(dist.classes,1)
})

test('the earliest and guaranteed clocks bound every possible realization',()=>{
  for(const codes of [[1499,1500,1500,1501,1501],[0,0,0],[1499,1501,1499,1501]]){
    const alarms=[]
    for(let i=0;i<3**codes.length;i++){
      let run=0
      const j=codes.findIndex((code,k)=>(run=code+Math.floor(i/3**k)%3-1>=1500?run+1:0)===2)
      alarms.push(j<0?Infinity:j)
    }
    const range=noiseEnvelope(raw(codes),1500,2,1)
    assert.equal(range.earliest??Infinity,Math.min(...alarms))
    assert.equal(range.latest??Infinity,Math.max(...alarms))
  }
})

test('a mean trip time is conditional and a deadline equality is timely',()=>{
  const r=noiseVerdict(raw([1499,1499]),2,1500,1,1,0,2)
  close(r.onTime,1/3)
  close(r.late,2/9)
  close(r.miss,4/9)
  close(r.expectedTripUs,2/5)
  assert.equal(r.falseAlarm,0)
  assert.equal(noiseVerdict(raw([0]),null,1500,1,1,0,2).expectedTripUs,null)
})

test('the compressed state count is independent of unused integer offsets',()=>{
  const s=raw([1024,1500,1500,1540,8191])
  assert.equal(tripDistribution(s,1500,3,255,.9).classes,3)
  assert.equal(tripDistribution(s,1500,3,0,.9).classes,1)
})

test('long frames conserve first-trip mass even at extreme retention settings',()=>{
  const s=raw(Array.from({length:193},(_,i)=>1490+(i*23)%20))
  for(const n of [1,4,16])for(const r of [0,1e-6,0.999999,1]){
    const p=noiseVerdict(s,193,1500,n,64,r,2.5)
    close(p.onTime+p.late+p.miss,1)
    assert.ok(p.first.every(v=>v>=0 && v<=1+1e-12))
    close(p.trip+p.silent,1)
  }
})

test('invalid probability, amplitude, clock and cut-off values are rejected',()=>{
  const s=raw([1500,1501])
  for(const args of [[0,1,0,0],[8192,1,0,0],[1,0,0,0],[1,17,0,0],
    [1,1,-1,0],[1,1,1.5,0],[1,1,256,1],[1,1,1,-.1],[1,1,1,1.1],[1,1,1,NaN]])
    assert.throws(()=>tripDistribution(s,...args))
  assert.throws(()=>noiseVerdict(s,1,1500,1,1,1,.5))
  assert.throws(()=>noiseVerdict(s,null,1500,1,1,1,-1))
  assert.throws(()=>tripDistribution(raw([0,-1]),1500,1,1,0))
  assert.throws(()=>tripDistribution(s.reverse(),1500,1,1,0))
})

test('a zero-amplitude model reproduces all four unperturbed design rules',()=>{
  const held=read('design').holdout
  for(const r of grid.rows.filter(r=>r.amplitude===0)){
    const s=designScore(held,3,NOISE_LEAD,designIndex(r.threshold,r.n))
    assert.deepEqual([r.onTime,r.late,r.miss,r.falseAlarm,r.ambiguous],[s.onTime,s.late,s.misses,s.falseAlarms,0])
  }
})

test('aggregate probabilities conserve physical truth and share bounds across correlation settings',()=>{
  assert.equal(grid.rows.length,NOISE_RULES.length*NOISE_AMPLITUDES.length*RETENTIONS.length)
  for(let i=0;i<grid.rows.length;i++){
    const r=grid.rows[i]
    close(r.onTime+r.late+r.miss,grid.hits,1e-7)
    assert.ok(r.falseAlarm>=0 && r.falseAlarm<=grid.clears)
    assert.equal(r.ambiguous,grid.rows[i-i%3].ambiguous)
  }
})

test('archive is reproducible from mechanical inputs and the discrete noise process',()=>{
  assert.deepEqual(noiseStudy(),grid)
})

test('first-passage CSV retains clock zero, probability and terminal silence',()=>{
  const lines=noiseCsv(raw([1500,1499]),null,1500,1,1,2).trim().split('\r\n')
  assert.equal(lines.length,7)
  assert.equal(lines[1].split(',')[6],'0')
  assert.equal(lines[1].split(',')[4],'')
  for(const i of [2,4,6]){
    const row=lines[i].split(',')
    close(Number(row.at(-1))+Number(row.at(-2)),1)
  }
})

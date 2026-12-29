import {test} from 'node:test'
import assert from 'node:assert/strict'
import {prepareSensitivity,sensitivitySettings,singleClockTrips,sensitivityCsv,DEFAULT_SENSITIVITY} from '../src/sensitivity.mjs'
import {prepareCutoff} from '../src/cutoff.mjs'
import {discharge} from '../src/discharge.mjs'
import {populationCase} from '../src/population.mjs'
import {NOISE_RULES} from '../src/noise.mjs'

function direct(codes,threshold,n){
  let streak=0
  for(let i=0;i<codes.length;i++){
    streak=codes[i]>=threshold?streak+1:0
    if(streak===n)return i
  }
  return -1
}
const example=prepareSensitivity(23248)
const inspect=delta=>example.inspect({...DEFAULT_SENSITIVITY,...delta})

test('single-clock prefix and suffix method matches brute force for every binary trace up to length 11',()=>{
  let examined=0
  for(let len=0;len<=11;len++)for(let bits=0;bits<2**len;bits++){
    const codes=Array.from({length:len},(_,i)=>(bits>>>i)&1?1504:1503)
    for(let n=1;n<=16;n++){
      const {original,changes}=singleClockTrips(codes,1504,n)
      assert.equal(original,direct(codes,1504,n))
      for(const row of changes){
        const i=row.clock
        assert.equal(row.code,codes[i])
        assert.equal(Math.abs(row.delta),1)
        codes[i]=row.replacement
        assert.equal(row.trip,direct(codes,1504,n))
        codes[i]=row.code
        examined++
      }
    }
  }
  assert.equal(examined,655392)
})

test('two comparator classes cover every 13-bit replacement at every clock',()=>{
  const codes=[8191,20,1499,1520,0,1499,1500,8191,4095]
  for(const n of [1,2,4,16]){
    const {original,changes}=singleClockTrips(codes,1500,n)
    for(const row of changes){
      const i=row.clock
      for(let k=0;k<8192;k++){
        codes[i]=k
        const expected=(k>=1500)===(row.code>=1500)?original:row.trip
        assert.equal(direct(codes,1500,n),expected)
        if(expected!==original)assert.ok(Math.abs(k-row.code)>=Math.abs(row.delta))
      }
      codes[i]=row.code
    }
  }
})

test('a replacement joins two qualifying streaks and a removal splits them',()=>{
  const low=singleClockTrips([9,9,7,9,9,9,9],9,4)
  assert.equal(low.original,6)
  assert.equal(low.changes[2].trip,3)
  const high=singleClockTrips([9,9,10,9,9,9,9],9,4)
  assert.equal(high.changes[2].trip,6)
  assert.equal(high.changes[3].trip,-1)
  assert.equal(high.changes[4].trip,3)
})

test('changing the first trip sample still permits a later qualifying run',()=>{
  const run=singleClockTrips([1,1,1,0,1,1,1],1,3)
  assert.equal(run.changes[2].trip,6)
  assert.equal(run.changes[3].trip,2)
})

test('the largest 13-bit threshold and 16-sample limit handle exact equality',()=>{
  const run=singleClockTrips(Array(16).fill(8191),8191,16)
  assert.equal(run.original,15)
  assert.ok(run.changes.every(row=>row.trip===-1 && row.delta===-1))
})

test('invalid samples, thresholds, persistence or indices fail closed',()=>{
  for(const codes of [null,{},[8192],[-1],['999'],[1.25],new Array(2)])
    assert.throws(()=>singleClockTrips(codes,1504,4))
  for(const params of [[0,1],[8192,1],[1.5,2],[1504,0],[1,17],[1,1.2]])
    assert.throws(()=>singleClockTrips([],...params))
  for(const bad of [{phase:32},{clock:24},{clock:193},{clock:'0'},{clock:-1},{id:9},{delay:1},{rule:-1},{extra:1}])
    assert.throws(()=>inspect(bad))
  for(const bad of [null,undefined,[],{},23])assert.throws(()=>sensitivitySettings(bad))
})

test('adding just one code at clock 21 advances a trip and avoids a stop',()=>{
  const result=inspect({})
  const {selected,original}=result
  assert.deepEqual([result.rows.length,result.changedTrips,result.changedCuts,result.flips],[24,23,23,22])
  assert.equal(result.critical,selected)
  assert.equal(selected.clock,21)
  assert.equal(selected.code,1695)
  assert.equal(selected.replacement,1696)
  assert.equal(selected.kind,'stopRemoved')
  assert.equal(original.cutUs-selected.after.cutUs,.625)
  assert.equal(selected.after.hitUs,null)
  assert.ok(Math.abs(original.hitUs-15.6009108614)<1e-8)
})

test('stepping one phase forward reverses the effect of a single changed sample',()=>{
  const r=inspect({phase:15})
  assert.equal(r.flips,1)
  assert.equal(r.critical.clock,21)
  assert.equal(r.critical.delta,-3)
  assert.equal(r.critical.kind,'stopAdded')
  assert.ok(Math.abs(r.critical.after.hitUs-15.5322718655)<1e-8)
})

test('a different first trip may leave both actual switch times absent',()=>{
  const r=prepareSensitivity(9).inspect({...DEFAULT_SENSITIVITY,id:9,phase:0,rule:1})
  assert.equal(r.flips,0)
  assert.equal(r.critical,null)
  assert.equal(r.changedTrips,5)
  assert.equal(r.changedCuts,1)
  assert.equal(r.rows.filter(row=>row.kind==='sameCut').length,4)
  assert.equal(r.selected.kind,'sameStopFlag')
})

test('the critical sample is chosen by absolute code change rather than clock order',()=>{
  const r=inspect({rule:1})
  assert.equal(r.critical.clock,18)
  assert.equal(r.critical.delta,-2)
  assert.equal(r.flips,4)
  assert.equal(inspect({phase:13,rule:1}).critical.delta,1)
})

test('manual selection leaves the automatic witness and original observation intact',()=>{
  const baseline=inspect({})
  const manual=inspect({clock:23})
  assert.equal(manual.selected.kind,'sameTrip')
  assert.deepEqual(manual.critical,baseline.critical)
  assert.deepEqual(manual.original,baseline.original)
  assert.deepEqual(manual.rows,baseline.rows)
})

test('every modified clock agrees with a full mechanical replay using direct streak counts',()=>{
  const {config,drive}=populationCase(23248)
  const {motion,series}=prepareCutoff(config,drive)
  for(const rule of [1,3])for(const phase of [13,14,15])for(const load of [0,16]){
    const [threshold,n]=NOISE_RULES[rule]
    const run=inspect({rule,phase,load})
    const codes=series.phases[phase].samples.map(s=>s.code)
    for(const row of run.rows){
      const other=codes.slice()
      other[row.clock]=row.replacement
      const first=direct(other,threshold,n)
      const t=motion.evaluate(first<0?null:32*first+phase,32)
      const stop=load?discharge(motion,t,{rcTicks:load,shuntPct:25}).hitUs:t.hitUs
      assert.deepEqual(row.after,{clock:first,alarmUs:t.alarmUs,cutUs:t.cutUs,hitUs:stop})
    }
  }
})

test('a no-trip sequence can gain a trip past the last feasible switch clock',()=>{
  const run=prepareSensitivity(0).inspect({...DEFAULT_SENSITIVITY,id:0,phase:0,rule:0})
  assert.equal(run.original.clock,-1)
  assert.equal(run.changedTrips,193)
  assert.equal(run.changedCuts,192)
  assert.equal(run.rows.at(-1).kind,'sameCut')
  assert.equal(run.critical,null)
})

test('CSV pairs before and after event clocks and encodes absent events as empty fields',()=>{
  const run=inspect({})
  const lines=sensitivityCsv(run).trimEnd().split('\r\n').map(line=>line.split(','))
  assert.ok(lines.every(r=>r.length===18))
  assert.equal(lines.length,25)
  assert.deepEqual(lines[22].slice(8,11),['1695','1696','1'])
  assert.equal(lines[22][16],'')
  assert.equal(lines[22][17],'stopRemoved')
})


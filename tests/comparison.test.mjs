import {test} from 'node:test'
import assert from 'node:assert/strict'
import {comparisonSettings,DEFAULT_COMPARISON,prepareComparison,comparisonPair,comparisonCsv} from '../src/comparison.mjs'
import {POP_WORDS} from '../src/population.mjs'

const defaults=DEFAULT_COMPARISON
const fast=prepareComparison(defaults.id)
const slow=prepareComparison(23248)
const one=fast.compare(defaults)
const two=slow.compare({...defaults,id:23248,phase:14})

test('the high threshold can trip first during a rapid step',()=>{
  assert.equal(one.left.alarmUs,8.75)
  assert.equal(one.right.alarmUs,7.5)
  assert.equal(one.right.cutUs,8.125)
  assert.equal(one.left.cutUs,null)
  assert.equal(one.left.outcome,'lateCommand')
  assert.equal(one.right.outcome,'averted')
  assert.equal(one.paired.phases[0],'leftOnly')
})

test('with the same two policies, a slower rise and stronger damping reverse the order',()=>{
  assert.equal(two.left.alarmUs,13.3984375)
  assert.equal(two.right.alarmUs,14.0234375)
  assert.equal(two.left.outcome,'averted')
  assert.equal(two.right.outcome,'residualHit')
  assert.equal(two.right.idealHitUs,null)
  assert.ok(Math.abs(two.right.hitUs-15.6009108614)<1e-8)
  assert.equal(two.paired.phases[14],'rightOnly')
})

test('comparing at zero delay and zero load isolates the alarm contribution',()=>{
  const out=slow.compare({...two.settings,delay:0,load:0})
  for(const side of ['left','right']){
    assert.equal(out[side].alarmUs,two[side].alarmUs)
    assert.equal(out[side].cutUs,out[side].alarmUs)
    assert.equal(out[side].hitUs,null)
  }
})

test('switching the labels exchanges outcomes without changing physical inputs',()=>{
  for(const [context,original] of [[fast,one],[slow,two]]){
    const alt=context.compare({...original.settings,left:3,right:1})
    assert.deepEqual(original.samples,alt.samples)
    assert.deepEqual(alt.left,original.right)
    assert.deepEqual(alt.right,original.left)
    assert.equal(alt.paired.counts.rightOnly,original.paired.counts.leftOnly)
    assert.equal(alt.paired.counts.leftOnly,original.paired.counts.rightOnly)
    assert.equal(alt.paired.counts.both,original.paired.counts.both)
    assert.equal(alt.paired.counts.neither,original.paired.counts.neither)
  }
})

test('streaks are reconstructed from common open-loop samples including the clock completing N',()=>{
  for(const out of [one,two])for(const key of ['left','right']){
    const {alarmUs,threshold,n,streak}=out[key]
    const clock=out.samples.findIndex(s=>s.us===alarmUs)
    assert.equal(streak.indexOf(n),clock)
    assert.ok(out.samples.slice(clock-n+1,clock+1).every(p=>p.code>=threshold))
    assert.equal(streak.length,out.samples.length)
  }
})

test('paired summaries partition the 32 shared phases with no independent-trial assumption',()=>{
  for(const out of [one,two]){
    const {counts,phases,left,right}=out.paired
    assert.equal(phases.length,32)
    for(const [k,v] of Object.entries(counts))assert.equal(phases.filter(p=>p===k).length,v)
    assert.equal(left.stopped,counts.both+counts.leftOnly)
    assert.equal(right.stopped,counts.both+counts.rightOnly)
  }
})

test('an unsigned mask with only the last phase set is classified correctly',()=>{
  const words=new Uint32Array(POP_WORDS)
  words[0]=1
  for(let k=1;k<words.length;k++)words[k]=0xffffffff
  const settings={...defaults,left:0,right:1,delay:0,load:0}
  words[21]=0x80000000
  words[37]=0
  const pair=comparisonPair(words,settings)
  assert.equal(pair.phases[31],'leftOnly')
  assert.deepEqual(pair.counts,{leftOnly:1,rightOnly:0,both:0,neither:31})
})

test('missing, redundant, identical and off-grid choices cannot change the comparison',()=>{
  for(const p of [{id:-1},{id:262144},{phase:32},{phase:-1},{delay:8},{load:32},
    {right:1},{left:'1'},{code:1504}]){
    assert.throws(()=>comparisonSettings({...defaults,...p}))
  }
  for(const value of [null,{},[],42])assert.throws(()=>comparisonSettings(value))
  assert.throws(()=>fast.compare(two.settings))
  assert.deepEqual(fast.compare(defaults),one)
})

test('changing a returned record cannot change the cached phase comparisons',()=>{
  const ctx=prepareComparison(9)
  ctx.record.fill(0)
  assert.deepEqual(ctx.compare(defaults),one)
})

test('comparison CSV keeps the common time base and leaves missing events blank',()=>{
  const rows=comparisonCsv(one).trimEnd().split('\r\n').map(row=>row.split(','))
  const length=one.samples.length
  assert.equal(rows.length,2*length+1)
  assert.equal(rows[1][5],'A')
  assert.equal(rows[length+1][5],'B')
  assert.equal(rows[1][9],'')
  assert.equal(rows[length+1][10],'')
  for(let i=1;i<=length;i++){
    assert.equal(rows[i].length,16)
    assert.deepEqual(rows[i].slice(12,15),rows[i+length].slice(12,15))
  }
})


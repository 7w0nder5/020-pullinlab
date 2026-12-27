import {test} from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import {DEFAULTS, STOP, PERIODS, experiment, replayCodes, simulate, tripAudit} from '../src/lab.mjs'

const read = name => JSON.parse(readFileSync('validation/'+name+'.json','utf8'))
const grid = read('study')
test('complete rectangular sweep, fixed device, both drives and all 16 hold times', () => {
  assert.deepEqual(grid.defaults, DEFAULTS)
  assert.equal(grid.cycles, PERIODS)
  assert.equal(grid.stopFraction, STOP)
  assert.equal(grid.rows.length,186)
  const keys=new Set()
  for(const row of grid.rows) {
    const {voltagePct,dampingMilli} = row
    assert.ok([0,10,25,50,100,200].includes(dampingMilli))
    assert.ok(Number.isInteger(voltagePct) && voltagePct>=80 && voltagePct<=110)
    keys.add(voltagePct+'/'+dampingMilli)
    for (const drive of ['step','ramp']) {
      const sim=simulate({...DEFAULTS,voltagePct,dampingMilli},drive)
      for (const name of ['HitUs','AlarmUs']) {
        const actual=name==='HitUs'?sim.hitUs:sim.alarmUs
        assert.equal(row[drive+name]===null,actual===null)
        if(actual!==null) assert.ok(Math.abs(row[drive+name]-actual)<1e-7)
      }
      const levels=sim.samples.map(x=>x.code>=1536?'1':'0').join('')
      const max=Math.max(...levels.split('0').map(b=>b.length))
      assert.equal(row[drive+'Longest'],max)
      for(let hold=1;hold<=16;hold++){
        const idx=levels.indexOf('1'.repeat(hold))
        const expected=idx<0?null:sim.samples[idx+hold-1].us
        assert.equal(replayCodes(sim.samples,hold).alarmUs,expected)
      }
    }
  }
  assert.equal(keys.size,186)
})
test('window classifications and paired counterexamples are exact',()=>{
  const config=JSON.parse(readFileSync('examples/miss-and-false-alarm.json','utf8'))
  assert.deepEqual(config,{...DEFAULTS,voltagePct:98,dampingMilli:0,holdSamples:8})
  const counterexamples=experiment(config)
  assert.notEqual(counterexamples.step.hitUs,null)
  assert.equal(counterexamples.step.alarmUs,null)
  assert.equal(counterexamples.ramp.hitUs,null)
  assert.notEqual(counterexamples.ramp.alarmUs,null)
  for(const [hold,fa,miss] of [[1,29,0],[2,28,0],[3,27,0],[4,22,14],[8,11,130],[16,0,166]]){
    const r=tripAudit(grid.rows,hold)
    assert.equal(r.hits,170)
    assert.equal(r.clears,202)
    assert.equal(r.falseAlarms.length,fa)
    assert.equal(r.misses.length,miss)
  }
})
test('invalid sample streams and incomplete grids fail closed',()=>{
  for(const code of [8192,-1,1.5,null,NaN]) assert.throws(()=>replayCodes([{us:0,code}],1))
  assert.throws(()=>replayCodes([{us:0,code:0},{us:0,code:1}],1))
  assert.throws(()=>tripAudit([{}],2))
  assert.throws(()=>tripAudit(grid.rows,17))
})
test('a separate SI integration agrees with both events and sample clocks',()=>{
  const ref=read('reference')
  assert.equal(ref.rows.length,20)
  for(const row of ref.rows) {
    const r=simulate(row.config,row.drive)
    assert.equal(row.hitUs===null,r.hitUs===null)
    assert.equal(row.alarmUs===null,r.alarmUs===null)
    if(r.hitUs!==null)assert.ok(Math.abs(row.hitUs-r.hitUs)<1e-5)
    if(r.alarmUs!==null)assert.ok(Math.abs(row.alarmUs-r.alarmUs)<1e-9)
    assert.ok(row.maxGapError<2e-6)
  }
})
test('browser entry point matches the source and checked input data',()=>{
  execFileSync(process.execPath,['tools/build.mjs','--check'])
  const html=readFileSync('docs/index.html','utf8')
  assert.ok(!html.includes('<script src='))
  assert.ok(html.includes('connect-src \'none\''))
  assert.equal((html.match(/<script>/g)||[]).length,1)
})

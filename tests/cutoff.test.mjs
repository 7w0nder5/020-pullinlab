import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {DEFAULTS,STOP,PERIODS} from '../src/lab.mjs'
import {designScore,designIndex} from '../src/design.mjs'
import {cutoffSettings,cutoffMotion,prepareCutoff,cutoffPoints,cutoffCsv,cutoffStudy,
  freeMotion,CUT_RATE,CUT_DELAYS,CUT_OUTCOMES} from '../src/cutoff.mjs'

const read=name=>JSON.parse(readFileSync(new URL('../validation/'+name+'.json',import.meta.url)))
const study=read('cutoff'),held=read('design').holdout
const close=(a,b,tol=1e-11)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b)
const setup={...DEFAULTS,voltagePct:98,dampingMilli:5}
const {motion,replay}=prepareCutoff(setup,'step')

test('free response preserves position and velocity at voltage cut',()=>{
  for(const z of [0,.005,.2,.5]){
    const f=freeMotion(.421,.351,z)
    assert.deepEqual(f.state(0),{u:.421,v:.351})
    const dt=1e-6
    close((f.state(dt).u-.421)/dt,.351,1e-6)
    close((f.state(dt).v-.351)/dt,-.421-2*z*.351,1e-6)
  }
})

test('free mechanical energy is conserved without damping and never increases with damping',()=>{
  for(const zeta of [0,.005,.2,.5]){
    const f=freeMotion(.7,-.3,zeta)
    let prev=.58
    for(let i=0;i<=600;i++){
      const {u,v}=f.state(i/10)
      const e=u*u+v*v
      assert.ok(e<=prev+1e-13)
      if(!zeta)close(e,.58)
      prev=e
    }
  }
})

test('the first crossing is bracketed correctly on rising and initially falling trajectories',()=>{
  const up=freeMotion(0,1,0)
  close(up.summarize(2).hit,Math.asin(STOP))
  assert.equal(up.summarize(.5).hit,null)
  const down=freeMotion(0,-1,0)
  close(down.summarize(10).hit,Math.PI+Math.asin(STOP))
  assert.equal(down.summarize(3).hit,null)
  close(down.firstPeak,1.5*Math.PI)
})

test('a grazing peak counts as a stop and a smaller peak does not',()=>{
  const contact=freeMotion(0,.8,0).summarize(Math.PI)
  close(contact.hit,Math.PI/2,3e-8)
  assert.equal(freeMotion(0,.79999,0).summarize(20).hit,null)
  assert.equal(freeMotion(0,0,0).summarize(20).peak,0)
})

test('post-cut maximum includes the starting state and respects a truncated window',()=>{
  const f=freeMotion(.5,-.2,.5)
  close(f.summarize(20).peak,.5)
  assert.equal(f.summarize(0).peakTime,0)
  close(freeMotion(0,1,0).summarize(.2).peak,Math.sin(.2))
})

test('free response rejects invalid domains and negative observations',()=>{
  for(const input of [[.8,0,.25],[0,0,1],[0,1,-1],[NaN,1,0],[0,Infinity,0]])
    assert.throws(()=>freeMotion(...input))
  assert.throws(()=>freeMotion(0,0,0).summarize(-1))
  assert.throws(()=>freeMotion(0,0,0).state(NaN))
})

test('an alarm with positive lead can still be followed by an inertial stop',()=>{
  const r=replay(3,{rule:0,delay:32})
  assert.equal(r.outcome,'coastHit')
  close(r.alarmUs,6.30859375)
  close(r.cutUs,6.93359375)
  close(motion.open.hitUs,7.2578029058,1e-9)
  close(r.hitUs,7.696021031,1e-8)
  assert.ok(r.cutUs<motion.open.hitUs && motion.open.hitUs<r.hitUs)
})

test('a fixed alarm clock yields three distinct outcomes by moving only the command',()=>{
  const results=[0,32,64].map(delay=>replay(3,{rule:0,delay}))
  assert.deepEqual(results.map(x=>x.outcome),['averted','coastHit','lateCommand'])
  assert.equal(new Set(results.map(x=>x.alarmUs)).size,1)
  close(results[0].coastPeak,.6212564663,1e-9)
  assert.equal(results[2].cutUs,null)
  assert.equal(results[2].hitUs,motion.open.hitUs)
})

test('missing alarms and commands past the end of observation leave the original path in place',()=>{
  assert.equal(motion.evaluate(null,0).outcome,'noAlarm')
  const still=cutoffMotion({...DEFAULTS,voltagePct:0},'ramp')
  assert.equal(still.evaluate(null,0).outcome,'quiet')
  assert.equal(still.evaluate(CUT_RATE*PERIODS,1).outcome,'pending')
  const final=still.evaluate(CUT_RATE*PERIODS,0)
  assert.equal(final.outcome,'unneeded')
  assert.equal(final.cutUs,still.endUs)
  assert.equal(cutoffPoints(still,final).controlled.length,CUT_RATE*PERIODS+1)
})

test('controlled and open trajectories are identical through the cut, distinct after it and stop at the event',()=>{
  for(const delay of [0,32,64]){
    const r=replay(3,{rule:0,delay})
    const {original,controlled}=cutoffPoints(motion,r)
    for(const [i,p] of controlled.entries()){
      if(i)assert.ok(controlled[i-1].us<p.us)
      if(r.cutUs===null||p.us<=r.cutUs)assert.deepEqual(p,original[i])
      assert.ok(p.u<=STOP)
    }
    close(controlled.at(-1).us,r.hitUs??motion.endUs)
    if(r.hitUs!==null)assert.equal(controlled.at(-1).u,STOP)
    if(r.cutUs!==null)assert.notEqual(original.at(-1).us,controlled.at(-1).us)
  }
})

test('frequency scaling preserves dimensionless intervention outcomes and scales all clocks',()=>{
  const base=replay(3,{rule:0,delay:32})
  const scaled=prepareCutoff({...setup,frequencyKHz:200},'step').replay(3,{rule:0,delay:32})
  for(const key of ['alarmUs','commandUs','cutUs','hitUs'])close(base[key],scaled[key]*2)
  for(const key of ['u','v','outcome'])assert.equal(base[key],scaled[key])
})

test('strict rule, time and phase validation prevents invalid interventions',()=>{
  for(const bad of [null,{rule:4,delay:0},{rule:0,delay:1},{rule:0,delay:'0'},{rule:0,delay:32,extra:1}])
    assert.throws(()=>cutoffSettings(bad))
  assert.throws(()=>replay(32,{rule:1,delay:32}))
  for(const clock of [-1,0.5,motion.positions.length])assert.throws(()=>motion.evaluate(clock,0))
  assert.throws(()=>motion.evaluate(0,-1))
})

test('the 396800 interventions partition the held-out truth and match the design study before action',()=>{
  assert.equal(study.hits,held.hits)
  assert.equal(study.clears,held.clears)
  for(const rows of study.rows){
    const score=designScore(held,3,.625,designIndex(rows[0].threshold,rows[0].n))
    for(const [i,r] of rows.entries()){
      assert.equal(r.delay,CUT_DELAYS[i])
      assert.equal(r.noAlarm+r.lateCommand+r.averted+r.coastHit,held.hits)
      assert.equal(r.quiet+r.pending+r.unneeded+r.induced,held.clears)
      assert.equal(r.noAlarm,score.misses)
      assert.equal(r.pending+r.unneeded+r.induced,score.falseAlarms)
      if(r.delay===32)assert.equal(r.lateCommand,score.late)
      for(const k of CUT_OUTCOMES)assert.equal(!!r[k],!!r.examples[k])
    }
  }
})

test('all four rules and delay tables reproduce from motion and sampled inputs',()=>{
  assert.deepEqual(cutoffStudy(),study)
})

test('cut-off CSV preserves both termination clocks and missing event fields',()=>{
  const r=replay(3,{rule:0,delay:0})
  const csv=cutoffCsv(motion,r)
  const lines=csv.trimEnd().split('\r\n').map(s=>s.split(','))
  assert.ok(lines.every(a=>a.length===11))
  assert.equal(lines.at(-1)[5],'')
  assert.equal(lines.at(-1)[7],'controlled')
  assert.equal(+lines.at(-1)[8],120)
  close(+lines.filter(a=>a[7]==='original').at(-1)[8],motion.open.hitUs,5.1e-13)
})

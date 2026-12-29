import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {DEFAULTS,STOP} from '../src/lab.mjs'
import {cutoffMotion,prepareCutoff} from '../src/cutoff.mjs'
import {discharge,dischargeCsv,dischargeInitial,dischargeSettings,DEFAULT_DISCHARGE,RC_TICKS,SHUNT_PCT} from '../src/discharge.mjs'

const fixed=DEFAULT_DISCHARGE
const fixture={...DEFAULTS,dampingMilli:5,holdSamples:1}
const {motion,replay}=prepareCutoff(fixture,'step')
const trial=replay(16,{rule:0,delay:32})
const run=discharge(motion,trial,fixed)
const close=(a,b,tol=1e-10)=>assert.ok(Math.abs(a-b)<=tol,a+' vs '+b)

test('discharge settings accept exactly the defined dimensionless grid',()=>{
  for(const rcTicks of RC_TICKS)for(const shuntPct of SHUNT_PCT){
    const p={rcTicks,shuntPct}
    const copy=dischargeSettings(p)
    assert.deepEqual(copy,p)
    assert.notEqual(copy,p)
  }
  for(const p of [null,[],{},0,{...fixed,x:1},{...fixed,rcTicks:'4'},{...fixed,rcTicks:0},
    {...fixed,shuntPct:1},{...fixed,rcTicks:3},{...fixed,shuntPct:.25}])
    assert.throws(()=>dischargeSettings(p))
  assert.throws(()=>discharge(motion,trial,fixed,{resolution:512}))
})

test('live witness reaches the stop on resistor discharge but avoids it with an ideal cut',()=>{
  assert.equal(trial.outcome,'averted')
  assert.equal(trial.cutUs,7.1875)
  close(trial.coastPeak,.66038872646)
  close(run.hitUs,8.5475002827,1e-8)
  assert.equal(run.peak,STOP)
  assert.equal(run.peakUs,run.hitUs)
  assert.equal(run.points.at(-1).u,STOP)
  assert.ok(run.points.at(-1).v>0)
})

test('resistor connection preserves displacement, velocity, voltage and load charge',()=>{
  const {u,v,voltageV,chargeFc,us}=run.points[0]
  assert.equal(us,trial.cutUs)
  assert.equal(u,trial.u)
  assert.equal(v,trial.v)
  close(voltageV,motion.d.voltage)
  close(chargeFc,motion.d.voltage*motion.d.c0fF*(1/(1-u)+.25))
  close(run.initial.resistanceMohm*motion.d.c0fF/1000,.625)
})

test('ramp cut before the end of the rise uses instantaneous drive voltage',()=>{
  const m=cutoffMotion(DEFAULTS,'ramp')
  const t=m.evaluate(512,0)
  const r=discharge(m,t,fixed)
  close(r.points[0].voltageV,m.d.voltage/4)
  assert.equal(r.hitUs,null)
  assert.equal(r.points.at(-1).us,m.endUs)
})

test('moving capacitance reproduces charge and stored field energy in physical units',()=>{
  for(const a of run.points){
    close(a.chargeFc,motion.d.c0fF*(1/(1-a.u)+.25)*a.voltageV)
    close(a.electric*motion.d.energyPJ,.5*a.chargeFc*a.voltageV/1000)
  }
})

test('charge decreases while the resistor and damper receive energy',()=>{
  const {points}=run
  for(let i=1;i<points.length;i++){
    const p=points[i-1],n=points[i]
    assert.ok(n.us>p.us && n.chargeFc<p.chargeFc && n.chargeFc>=0)
    assert.ok(n.damping>=p.damping && n.resistor>=p.resistor)
    close(n.kinetic+n.spring+n.electric+n.resistor+n.damping,run.initial.energy,1e-9)
  }
  assert.ok(run.worstBalance<1e-9)
})

test('Simpson integration of voltage recovers removed charge and resistor heating',()=>{
  const {points,initial}=run
  for(let i=1;i<points.length-2;i++){
    const p=points[i-1],n=points[i+1],v=points[i].voltageV
    const dt=n.us-p.us
    close(points[i].us-p.us,dt/2)
    const scale=dt/(6*initial.resistanceMohm)
    const charge=1000*scale*(p.voltageV+4*v+n.voltageV)
    const heat=scale*(p.voltageV**2+4*v*v+n.voltageV**2)
    close(p.chargeFc-n.chargeFc,charge,2e-7)
    close((n.resistor-p.resistor)*motion.d.energyPJ,heat,5e-9)
  }
})

test('short time constants keep energy balance and produce one endpoint only',()=>{
  const settings={rcTicks:4,shuntPct:0}
  const r=discharge(motion,trial,settings)
  assert.equal(r.hitUs,null)
  assert.ok(r.peak>trial.coastPeak && r.peak<STOP)
  assert.ok(r.worstBalance<2e-8)
  assert.equal(r.points.at(-1).us,motion.endUs)
  assert.ok(r.points.at(-1).us-r.points.at(-2).us>1e-8)
  assert.equal(r.points.at(-1).chargeFc,0)
})

test('an identical dimensionless discharge halves physical times and resistance at twice the frequency',()=>{
  const scaled=prepareCutoff({...fixture,frequencyKHz:200},'step')
  const other=discharge(scaled.motion,scaled.replay(16,{rule:0,delay:32}),fixed)
  close(2*other.hitUs,run.hitUs)
  close(2*other.initial.resistanceMohm,run.initial.resistanceMohm)
  close(other.initial.q0,run.initial.q0)
  close(other.points.at(-1).resistor,run.points.at(-1).resistor)
})

test('a missing or late cut leaves the original terminal event unchanged',()=>{
  for(const t of [motion.evaluate(null,0),replay(16,{rule:0,delay:256})]){
    assert.equal(dischargeInitial(motion,t,fixed),null)
    assert.deepEqual(discharge(motion,t,fixed),{initial:null,hitUs:motion.open.hitUs,points:[]})
    assert.throws(()=>dischargeCsv(motion,t,fixed))
  }
})

test('a zero voltage cut conserves the rest state even when made at the final clock',()=>{
  const m=cutoffMotion({...DEFAULTS,voltagePct:0},'ramp')
  for(const tick of [0,12*512]){
    const t=m.evaluate(tick,0)
    const r=discharge(m,t,fixed)
    assert.equal(r.peak,0)
    assert.equal(r.worstBalance,0)
    assert.equal(r.points.at(-1).chargeFc,0)
    assert.equal(r.points.at(-1).us,m.endUs)
    if(tick)assert.equal(r.points.length,1)
  }
})

test('the summary energy bound agrees with complete paths at all 24 load settings',()=>{
  for(const shuntPct of SHUNT_PCT)for(const rcTicks of RC_TICKS){
    const settings={rcTicks,shuntPct}
    const full=discharge(motion,trial,settings)
    const short=discharge(motion,trial,settings,{summaryOnly:true})
    assert.equal(short.hitUs,full.hitUs)
    assert.ok(full.worstBalance<1e-8)
  }
})

test('refinement agrees on first-contact times and stationary peak locations',()=>{
  const setup=prepareCutoff({...fixture,voltagePct:98},'step')
  const t=setup.replay(3,{rule:0,delay:0})
  for(const rcTicks of [4,8,16,32,64,512]){
    const r=discharge(setup.motion,t,{rcTicks,shuntPct:25})
    const ref=discharge(setup.motion,t,{rcTicks,shuntPct:25},{resolution:2048})
    assert.equal(r.hitUs===null,rcTicks<=32)
    close(r.peak,ref.peak,1e-8)
    close(r.peakUs,ref.peakUs,1e-7)
  }
})

test('CSV includes physical energy, both terminal clocks and strictly increasing sample times',()=>{
  const rows=dischargeCsv(motion,trial,fixed).trim().split('\r\n').map(line=>line.split(','))
  assert.equal(rows.length,run.points.length+1)
  assert.ok(rows.every(r=>r.length===16))
  assert.equal(rows[1][3],'')
  close(+rows.at(-1)[4],run.hitUs,1e-9)
  close(+rows.at(-1)[14],run.points.at(-1).resistor*motion.d.energyPJ,1e-9)
  for(let i=2;i<rows.length;i++)assert.ok(+rows[i][5]>+rows[i-1][5])
})

test('the archive partitions every actual cut against the ideal intervention',()=>{
  const study=JSON.parse(readFileSync(new URL('../validation/discharge.json',import.meta.url)))
  assert.equal(study.cuts+study.unchanged,9920)
  assert.equal(study.rows.flat().length,24)
  for(const row of study.rows.flat()){
    assert.equal(row.stillAvoided+row.lost,3228)
    assert.equal(row.bothHit+row.recovered,640)
    assert.equal(row.clearHit+row.clearSafe,256)
  }
  assert.equal(study.rows[1][3].lost,941)
})


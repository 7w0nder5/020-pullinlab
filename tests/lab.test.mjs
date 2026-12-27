import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import {
  CASES, DEFAULTS, PERIODS, SAMPLE_RATE, STOP, LOSSLESS_LIMIT, RANGES, device, validate,
  potential, capacitance, equilibria, monitor, experiment, simulate, csv, summary
} from '../src/lab.mjs'
const near = (x, expected, tolerance = 1e-10) => assert.ok(
  Math.abs(x-expected) <= tolerance, x+' vs '+expected+' at '+tolerance)
const model = device(DEFAULTS)
const baseline = experiment(DEFAULTS)

test('strict SI conversion, natural frequency and parallel-plate scaling', () => {
  near(model.c0fF, 44.270939064)
  near(model.vpi, 5.174087155556)
  near(Math.sqrt(model.springNpm / model.massKg) / (2*Math.PI), 1e5, 1e-8)
  near(device({...DEFAULTS, gapUm: 4}).vpi, model.vpi*Math.sqrt(8))
  near(device({...DEFAULTS, areaUm2: 40000}).vpi, model.vpi/2)
  near(device({...DEFAULTS, springNpm: 4}).vpi, model.vpi*2)
  near(capacitance(model, 1/3), model.c0fF*1.5)
  assert.throws(() => capacitance(model, 1))
  assert.throws(() => potential(1, 0.2))
})

test('the zero-voltage singularity is excluded, the fold is flagged', () => {
  assert.deepEqual(equilibria(0), [{kind:'stable', u:0, energy:0, curvature:1}])
  const [root] = equilibria(100)
  assert.equal(root.kind, 'fold')
  near(root.u, 1/3)
  near(root.curvature, 0)
  for (const pct of [101,106,125]) assert.deepEqual(equilibria(pct), [])
})
test('all 99 subcritical bias points have two precise stationary solutions', () => {
  for (let pct=1; pct<100; pct++) {
    const [well, saddle] = equilibria(pct)
    const lambda = 4/27 * (pct/100)**2
    assert.ok(well.u < 1/3 && saddle.u > 1/3 && saddle.u < 1)
    assert.ok(well.curvature > 0 && saddle.curvature < 0)
    assert.ok(well.energy < saddle.energy)
    for (const r of [well,saddle]) near(r.u-lambda/(1-r.u)**2, 0, 1e-10)
  }
})
test('lossless energy balance gives the dynamic threshold', () => {
  const lambda = 4/27 * LOSSLESS_LIMIT**2
  near(lambda, 1/8)
  near(potential(0,lambda), potential(0.5,lambda))
  const low = simulate(CASES.warning, 'step')
  const turning = (1-Math.sqrt(1-8*4/27*0.91**2))/2
  near(low.peak, turning, 1e-6)
  assert.equal(low.hitUs,null)
  assert.ok(low.largestResidual < 1e-10)
  assert.ok(simulate({...CASES.warning,voltagePct:92},'step').hitUs !== null)
})
test('a static solution and a step stop can coexist at the same bias', () => {
  const {step,ramp,roots} = baseline
  assert.equal(roots.length,2)
  near(step.hitUs, 8.46121, 1e-5)
  assert.equal(step.points.at(-1).u,STOP)
  assert.ok(step.samples.at(-1).us < step.hitUs)
  assert.ok(step.points.slice(0,-1).every(p=>p.u<STOP))
  assert.equal(ramp.hitUs,null)
  near(ramp.peak,0.28253,1e-5)
  assert.equal(ramp.samples.length,PERIODS*SAMPLE_RATE+1)
  near(ramp.points.at(-1).voltage,step.points.at(-1).voltage)
  near(ramp.points.at(-1).us,120)
  near(ramp.points[2*128].voltage,model.voltage/2)
  assert.ok(step.largestResidual < 1e-6 && ramp.largestResidual < 1e-8)
})
test('zero bias remains at rest and cannot fire the comparator', () => {
  for (const drive of ['step','ramp']) {
    const r=simulate({...DEFAULTS,voltagePct:0},drive)
    assert.equal(r.peak,0)
    assert.equal(r.alarmUs,null)
    assert.ok(r.samples.every(x=>x.code===1024))
  }
})
test('an instantaneous ramp and a step match exactly', () => {
  const r=simulate({...DEFAULTS,riseCycles:0},'ramp')
  assert.deepEqual(r.points,baseline.step.points)
})
test('doubling f0 halves all times without changing dimensionless motion', () => {
  const r=simulate({...DEFAULTS,frequencyKHz:200},'step')
  near(r.hitUs,baseline.step.hitUs/2)
  near(r.alarmUs,baseline.step.alarmUs/2)
  assert.deepEqual(r.points.map(p=>p.u),baseline.step.points.map(p=>p.u))
})
test('alarm is a sampled threshold, not a contact flag', () => {
  const {step}=experiment(CASES.warning)
  assert.equal(step.hitUs,null)
  near(step.alarmUs,5.625)
  const seq=[1/3,0,1/3,1/3,0].map((u,us)=>({us,u}))
  const m=monitor(seq,2)
  assert.deepEqual(m.samples.map(s=>s.alarm),[false,false,false,true,true])
  assert.deepEqual(m.samples.map(s=>s.count),[1,0,1,2,0])
  assert.equal(m.alarmUs,3)
  assert.equal(monitor(seq,1).alarmUs,0)
  assert.equal(monitor(seq,16).alarmUs,null)
  assert.equal(simulate({...DEFAULTS,holdSamples:16},'step').alarmUs,null)
  assert.throws(()=>monitor(seq,0))
  assert.throws(()=>monitor([{us:0,u:1}],1))
})
test('integrator refinement preserves event decisions and times', () => {
  for (const c of Object.values(CASES)) for (const drive of ['step','ramp']) {
    const a=simulate(c,drive), b=simulate(c,drive,1024)
    assert.equal(a.hitUs===null,b.hitUs===null)
    if (a.hitUs!==null) near(a.hitUs,b.hitUs,1e-6)
    assert.equal(a.alarmUs,b.alarmUs)
  }
})
test('strict configuration fields and bounds', () => {
  assert.deepEqual(validate(JSON.parse(readFileSync('examples/step.json','utf8'))),DEFAULTS)
  for (const [key,[lo,hi,inc]] of Object.entries(RANGES)) {
    for (const value of [lo-inc,hi+inc,lo+inc/2,null,NaN,Infinity,String(lo),undefined])
      assert.throws(()=>validate({...DEFAULTS,[key]:value}),RangeError)
    for (const value of [lo,hi]) assert.equal(validate({...DEFAULTS,[key]:value})[key],value)
  }
  assert.throws(()=>validate({...DEFAULTS,extra:3}))
  assert.throws(()=>validate({...DEFAULTS,voltagePct:undefined,voltagepct:0}))
  assert.throws(()=>simulate(DEFAULTS,'other'))
  assert.throws(()=>simulate(DEFAULTS,'step',100))
  assert.throws(()=>equilibria(-1))
})
test('JSON and CSV are reproducible through the command line', () => {
  const result=JSON.parse(execFileSync(process.execPath,['tools/run.mjs','examples/step.json']))
  assert.deepEqual(result,summary(baseline))
  const text=csv(baseline)
  assert.equal(execFileSync(process.execPath,['tools/run.mjs','--csv'],{encoding:'utf8'}),text)
  const rows=text.trimEnd().split('\r\n')
  assert.equal(rows.length,1+baseline.step.points.length+baseline.ramp.points.length)
  assert.ok(rows.every(row=>row.split(',').length===12))
  assert.equal(rows.filter(row=>row.endsWith(',1')).length,1)
})

function exportRows(view) {
  const text = execFileSync(process.execPath,['tools/run.mjs','examples/step.json','--'+view],{encoding:'utf8'})
  assert.equal(text,csv(baseline,view))
  const [headers,...rows] = text.trimEnd().split('\r\n').map(row=>row.split(','))
  assert.ok(rows.every(row=>row.length===headers.length))
  return rows.map(row=>Object.fromEntries(headers.map((key,i)=>[key,row[i]])))
}

test('sensor CSV retains the first alarm, latched state and actual sample clocks only',()=>{
  const samples=exportRows('sensor')
  assert.equal(samples.length,baseline.step.samples.length+baseline.ramp.samples.length)
  assert.deepEqual(samples.filter(row=>row.first_alarm==='1').map(row=>row.drive),['step'])
  for (const r of [baseline.step,baseline.ramp]) {
    const rows=samples.filter(row=>row.drive===r.drive)
    rows.forEach((row,i)=>{
      near(+row.time_us,i*model.periodUs/SAMPLE_RATE)
      assert.equal(+row.hold_samples,2)
      assert.equal(+row.latched,Number(r.drive==='step' && i>=9))
      assert.equal(+row.first_alarm,Number(r.drive==='step' && i===9))
    })
    if (r.hitUs!==null) assert.ok(+rows.at(-1).time_us<r.hitUs)
  }
})

test('branch CSV distinguishes inaccessible equilibria, the fold and no solution',()=>{
  const rows=exportRows('branch')
  assert.equal(rows.length,225)
  assert.deepEqual(rows.filter(r=>r.selected==='1').map(r=>r.kind),['stable','unstable'])
  assert.ok(rows.some(r=>r.inside_stop==='0' && r.kind==='unstable'))
  const folds=rows.filter(r=>r.kind==='fold')
  assert.equal(folds.length,1)
  assert.equal(folds[0].voltage_pct,'100')
  near(+folds[0].x_over_gap,1/3)
  assert.equal(rows.filter(r=>r.kind==='none' && r.x_over_gap==='' && +r.voltage_pct>100).length,25)
  assert.throws(()=>csv(baseline,'unknown'),RangeError)
})

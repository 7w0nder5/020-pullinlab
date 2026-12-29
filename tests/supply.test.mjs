import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {DEFAULTS,STOP,PERIODS} from '../src/lab.mjs'
import {CUT_RATE} from '../src/cutoff.mjs'
import {RC_TICKS} from '../src/discharge.mjs'
import {SUPPLY_DEFAULT,supplyCase,supplySettings,simulateSupply,supplyPair,supplySweep,supplyCsv} from '../src/supply.mjs'
import {LESSON_FORMAT,SUPPLY_FORMAT,projectSetup,parseFragment,projectFragment} from '../src/project.mjs'
import {lessonInputs,blankProject} from '../tools/lessons.mjs'
const cli=fileURLToPath(new URL('../tools/supply.mjs',import.meta.url))
const config={...DEFAULTS,voltagePct:102}
const setup={...SUPPLY_DEFAULT,sourceTicks:4}
const close=(x,y,tolerance=1e-10)=>assert.ok(Math.abs(x-y)<=tolerance,x+' versus '+y)
const pair=name=>{
  const {config,drive,supply}=supplyCase(name)
  return supplyPair(config,drive,supply)
}

test('supply fields require exact names, legal discrete levels and independent copies',()=>{
  const copy=supplySettings(setup)
  assert.deepEqual(copy,setup)
  copy.sourceTicks=8
  assert.equal(setup.sourceTicks,4)
  for(const patch of [{sourceTicks:1},{drainTicks:'4'},{phase:32},{phase:1.5},{delay:512},
    {rule:4},{shuntPct:50},{drainTicks:-4},{phase:undefined},{zero:0}])
    assert.throws(()=>supplySettings({...setup,...patch}))
  for(const bad of [null,[],Object.create(setup),{SourceTicks:4}])assert.throws(()=>supplySettings(bad))
  for(const bad of ['constructor','SAFE','safe ','__proto__'])assert.throws(()=>supplyCase(bad))
  assert.throws(()=>simulateSupply(config,'Step',setup))
  assert.throws(()=>simulateSupply(config,'step',setup,'unknown'))
  assert.throws(()=>simulateSupply(config,'step',setup,'protect',{resolution:512}))
})
test('an uncharged terminal has the correct inrush and starts with zero stored energy',()=>{
  const r=simulateSupply(config,'step',setup)
  const p=r.points[0]
  assert.equal(p.commandV,r.device.voltage)
  assert.equal(p.terminalV,0)
  assert.equal(p.chargeFc,0)
  assert.equal(p.sensed,1)
  close(p.currentNa,1000*p.commandV/r.sourceMohm)
  assert.equal(p.kinetic+p.spring+p.electric+p.residual,0)
  close(r.sourceMohm*r.device.c0fF/1000,setup.sourceTicks*r.device.periodUs/512)
})
test('no applied voltage leaves a stationary, electrically quiet plate for twelve periods',()=>{
  const r=simulateSupply({...config,voltagePct:0},'ramp',{...setup,phase:31})
  assert.equal(r.tripTick,null)
  assert.equal(r.hitUs,null)
  assert.equal(r.points.length,PERIODS*CUT_RATE+1)
  assert.ok(r.points.every(p=>p.work===0&&p.chargeFc===0&&p.u===0&&p.currentNa===0))
  assert.ok(r.samples.every(s=>s.code===1024&&s.tick%32===31&&s.streak===0))
})
test('the two paths share charge and momentum at the cut but currents obey different resistors',()=>{
  const {sustain:a,protect:b}=pair('residual')
  assert.equal(a.tripTick,320)
  assert.equal(b.cutTick,352)
  assert.deepEqual(a.points.slice(0,b.cutTick),b.points.slice(0,b.cutTick))
  const p=a.points[b.cutTick],q=b.cutState
  for(const key of ['chargeFc','terminalV','u','v','sensed','work','driveHeat','drainHeat','loss'])
    assert.equal(p[key],q[key],key)
  close(p.currentNa,1000*(p.commandV-p.terminalV)/b.sourceMohm)
  close(q.currentNa,-1000*q.terminalV/b.drainMohm)
  assert.equal(q.drainHeat,0)
  assert.ok(b.endState.drainHeat>0)
  assert.equal(q.work,b.endState.work)
  assert.equal(b.endState.driveHeat,q.driveHeat)
  close(a.hitUs,7.163416864625355,1e-8)
  close(b.hitUs,7.18422238915708,1e-8)
})
test('doubling source resistance averts a stop at unchanged digital event times',()=>{
  const a=pair('residual'),b=pair('safe')
  assert.equal(a.protect.tripTick,b.protect.tripTick)
  assert.equal(a.protect.cutTick,b.protect.cutTick)
  assert.ok(b.protect.cutState.v<a.protect.cutState.v)
  assert.ok(b.protect.cutState.u<a.protect.cutState.u)
  assert.ok(b.sustain.hitUs!==null&&b.protect.hitUs===null)
  close(b.protect.peak,0.7322213998785818,1e-9)
  assert.ok(b.protect.peakUs>b.protect.cutState.us)
})
test('signed input work decreases during physical return current',()=>{
  const {protect:r}=pair('returnFlow')
  const p=r.points[637]
  assert.equal(r.cutTick,null)
  assert.ok(p.currentNa<0&&p.terminalV>p.commandV)
  close(p.currentNa,-11.329966173625673,1e-7)
  assert.ok(r.points[636].work>p.work&&p.work>r.points[638].work)
  assert.ok(r.points[638].driveHeat>p.driveHeat)
})
test('the protected path conserves energy and has nonnegative heat for all eight drain values',()=>{
  for(const drainTicks of RC_TICKS){
    const r=simulateSupply(config,'step',{...setup,sourceTicks:8,drainTicks})
    assert.ok(r.maxBalance<5e-10)
    let previous=r.points[0]
    for(const p of r.points){
      assert.ok(p.loss>=previous.loss&&p.drainHeat>=previous.drainHeat&&p.driveHeat>=previous.driveHeat)
      assert.ok(p.chargeFc>=0&&p.u<=STOP)
      close(p.work,p.electric+p.kinetic+p.spring+p.driveHeat+p.drainHeat+p.loss,5e-10)
      close(p.chargeFc,r.device.c0fF*(1/(1-p.u)+r.settings.shuntPct/100)*p.terminalV,1e-9)
      previous=p
    }
  }
})
test('fixed normalized time constants preserve trajectory across SI scales',()=>{
  const a=simulateSupply(config,'step',setup)
  for(const change of [{frequencyKHz:10,springNpm:10,gapUm:8,areaUm2:1000},
    {frequencyKHz:500,springNpm:0.1,gapUm:0.5,areaUm2:50000}]){
    const r=simulateSupply({...config,...change},'step',setup)
    assert.deepEqual(r.samples.map(p=>p.code),a.samples.map(p=>p.code))
    assert.equal(a.cutTick,r.cutTick)
    close(a.hitUs/a.device.periodUs,r.hitUs/r.device.periodUs)
    close(a.endState.work,r.endState.work)
    close(a.cutState.terminalV/a.device.vpi,r.cutState.terminalV/r.device.vpi)
    assert.notEqual(a.sourceMohm,r.sourceMohm)
  }
})
test('a zero-delay command acts on the Nth high code at the specified sampling offset',()=>{
  const r=simulateSupply(config,'ramp',{sourceTicks:4,shuntPct:100,drainTicks:4,phase:30,rule:1,delay:0})
  assert.equal(r.tripTick,2398)
  assert.equal(r.tripTick,r.cutTick)
  assert.equal(r.tripTick%32,30)
  const i=r.samples.findIndex(s=>s.tick===r.tripTick)
  assert.deepEqual(r.samples.slice(i-3,i+1).map(s=>s.streak),[1,2,3,4])
  assert.equal(r.points[r.tripTick].disconnected,true)
})
test('commands beyond a stop and beyond the observation window remain unapplied',()=>{
  const a=simulateSupply(config,'ramp',{sourceTicks:8,shuntPct:25,drainTicks:256,phase:12,rule:2,delay:64})
  const b=simulateSupply(config,'ramp',{sourceTicks:256,shuntPct:0,drainTicks:4,phase:14,rule:1,delay:128})
  assert.ok(a.dueTick*a.device.periodUs/CUT_RATE>a.hitUs&&a.hitUs!==null)
  assert.ok(b.dueTick>PERIODS*CUT_RATE&&b.hitUs===null)
  for(const r of [a,b]){
    assert.equal(r.cutTick,null)
    assert.equal(r.endState.drainHeat,0)
    assert.ok(r.samples.at(-1).us<=r.endState.us)
  }
})
test('trace-free sweeps agree with full recordings and stable event refinement',()=>{
  const rows=supplySweep(config,'step',setup)
  assert.deepEqual(rows.map(r=>r.sourceTicks),RC_TICKS)
  for(const r of rows){
    const s={...setup,sourceTicks:r.sourceTicks}
    const normal=simulateSupply(config,'step',s)
    const refined=simulateSupply(config,'step',s,'protect',{resolution:2048,trace:false})
    assert.equal(r.protectPeak,normal.peak)
    assert.equal(r.protectHitUs,normal.hitUs)
    assert.equal(r.cutTick,refined.cutTick)
    assert.equal(refined.points.length,0)
    close(r.protectPeak,refined.peak,1e-8)
    assert.deepEqual(normal.samples,refined.samples)
    assert.ok(refined.maxBalance<5e-11)
  }
})
test('project v16 saves the separate drive circuit and rejects altered settings',()=>{
  const data=lessonInputs(),origin=blankProject(data,'zh-CN',SUPPLY_FORMAT)
  const p={...origin,format:SUPPLY_FORMAT,section:'supply',supply:setup}
  assert.deepEqual(parseFragment(projectFragment(p,data.paired),data.paired),p)
  assert.throws(()=>projectSetup({...p,supply:{...setup,phase:33}},data.paired))
  const {supply,...old}=p
  assert.throws(()=>projectSetup(old,data.paired))
  old.format=LESSON_FORMAT
  old.section='experiment'
  assert.deepEqual(projectSetup(old,data.paired),old)
  assert.throws(()=>projectSetup({...old,supply},data.paired))
})
test('CSV exposes both paths and never invents an ADC clock at the terminal event',()=>{
  const paths=pair('residual'),csv=supplyCsv(paths)
  const actual=execFileSync(process.execPath,[cli,'--case','residual','--csv'],{encoding:'utf8'})
  assert.equal(actual,csv)
  const [head,...rows]=csv.trimEnd().split('\r\n').map(row=>row.split(','))
  assert.equal(rows.length,paths.sustain.points.length+paths.protect.points.length)
  assert.ok(rows.every(row=>row.length===head.length))
  for(const mode of ['sustain','protect']){
    const path=rows.filter(r=>r[0]===mode)
    assert.equal(path.filter(row=>row[head.indexOf('first_trip')]==='1').length,1)
    for(const key of ['tick','adc_code','streak'])assert.equal(path.at(-1)[head.indexOf(key)],'')
    assert.equal(path.at(-1)[head.indexOf('stop')],'1')
  }
  assert.equal(spawnSync(process.execPath,[cli,'--case','Residual']).status,2)
  assert.equal(spawnSync(process.execPath,[cli,'--case','slow','--sweep','--csv']).status,2)
})

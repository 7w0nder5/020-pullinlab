import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {DEFAULTS,simulate,STOP} from '../src/lab.mjs'
import {METER_DEFAULT,meterCurve,meterCode} from '../src/meter.mjs'
import {loadingSettings,loadingRun,loadingPair,loadingCase,loadingEnergyCsv,loadingSampleCsv,loadingIndex,LOADING_DEFAULT} from '../src/loading.mjs'
import {blankProject,lessonInputs} from '../tools/lessons.mjs'
import {projectSetup,METER_FORMAT,LOADING_FORMAT,revisionFields} from '../src/project.mjs'
const close=(a,b,t=1e-10)=>assert.ok(Math.abs(a-b)<t,a+' vs '+b)
function run(name,options){
  const {config,drive,meter,loading}=loadingCase(name)
  return loadingPair(config,drive,meter,loading,options)
}
const cli=(...args)=>spawnSync(process.execPath,[fileURLToPath(new URL('../tools/loading.mjs',import.meta.url)),...args],
  {encoding:'utf8',maxBuffer:8*1024*1024})

test('sense clock retains a selected reading and rejects invalid settings',()=>{
  assert.deepEqual(loadingSettings({phase:31,reading:191}),{phase:31,reading:191})
  for(const input of [null,[],{},Object.create(LOADING_DEFAULT),{phase:0,reading:null,x:0},
    {phase:32,reading:null},{phase:-1,reading:null},{phase:1,reading:192},{phase:1,reading:'1'}])
    assert.throws(()=>loadingSettings(input))
  assert.throws(()=>loadingCase('toString'))
  const args=[DEFAULTS,'step',METER_DEFAULT,LOADING_DEFAULT]
  assert.throws(()=>loadingRun(...args,true,{resolution:512}))
  assert.throws(()=>loadingRun(...args,1))
})

test('the no-probe path agrees with the independent ideal drive implementation',()=>{
  for(const [drive,voltagePct] of [['step',96],['step',92],['ramp',96],['ramp',108]]){
    const config={...DEFAULTS,voltagePct}
    const control=loadingRun(config,drive,METER_DEFAULT,LOADING_DEFAULT,false)
    const original=simulate(config,drive,2048)
    if(original.hitUs===null)assert.equal(control.hitUs,null)
    else close(original.hitUs,control.hitUs)
    assert.equal(control.samples.length,0)
    assert.equal(control.endState.supplied,0)
    assert.equal(control.endState.senseWork,0)
  }
})

test('a loaded 92 percent step crosses the stop even though the unloaded run stays clear',()=>{
  const {off,on,kind,selected}=run('induced')
  assert.equal(kind,'induced')
  assert.equal(off.hitUs,null)
  close(off.peak,.4259709846)
  close(on.hitUs,11.22313156,1e-7)
  assert.equal(on.endState.u,STOP)
  assert.deepEqual([selected.index,selected.tick,selected.code,selected.stationary],[17,560,1771,1841])
  assert.equal(on.wrong,on.samples.length)
})

test('a strong probe can drive an initially stationary plate with no drive voltage',()=>{
  const {off,on}=run('probe')
  assert.equal(off.peak,0)
  assert.equal(on.endState.driveWork,0)
  assert.ok(on.endState.senseWork>0&&on.hitUs!==null)
  assert.equal(on.samples.length,16)
  assert.ok(on.endState.charging&&on.endState.q>0)
  assert.ok(on.samples.at(-1).tick<on.endState.tick)
  close(on.endState.electric*on.device.energyPJ,2.46590311,1e-7)
})

test('a window ending in mid-charge has stored energy and no invented output',()=>{
  const {on}=run('partial')
  assert.equal(on.hitUs,null)
  assert.equal(on.samples.length,191)
  assert.equal(on.endState.tick,6144)
  assert.equal(on.samples.at(-1).tick,6119)
  assert.equal(on.endState.charging,true)
  assert.ok(on.endState.electric>0)
  assert.equal(loadingIndex(on,191),null)
  assert.equal(loadingIndex(on,null),on.worst)
})

test('a complete window at the exact horizon is shared and reset',()=>{
  const on=loadingRun(DEFAULTS,'ramp',METER_DEFAULT,{phase:24,reading:null})
  assert.equal(on.samples.at(-1).tick,6144)
  assert.equal(on.samples.length,192)
  assert.equal(on.endState.charging,false)
  assert.equal(on.endState.q,0)
  assert.equal(on.endState.electric,0)
})

test('motional bias changes sign between approach and return',()=>{
  const {on,selected}=run('rebound')
  assert.ok(selected.startU>selected.u&&selected.delta===1)
  assert.ok(on.worst.startU<on.worst.u&&on.worst.delta===-3)
  const curve=meterCurve(on.settings)
  for(const s of on.samples){
    if(s.u>=0)close(s.fixed,curve.rawAt(s.u))
    assert.equal(s.stationary,meterCode(s.fixed))
  }
})

test('charge is conserved on each sharing edge and the grounded state is visible afterwards',()=>{
  const {on}=run('induced')
  const {holdRatio,parasiticPct}=on.settings
  for(const s of on.samples){
    const cap=1/(1-s.u)+parasiticPct/100
    close(s.q*on.device.vpi,cap*s.beforeV)
    close(s.q*on.device.vpi,(cap+holdRatio)*s.heldV)
    const point=on.points[s.tick]
    assert.equal(point.terminalV,0)
    assert.equal(point.q,0)
    assert.equal(point.charging,false)
    assert.ok(s.heldV<s.beforeV)
  }
})

test('electrical and mechanical energy accounts close separately including interrupted windows',()=>{
  for(const key of ['step','probe','partial','induced','slow','rebound']){
    const {on}=run(key,{trace:false})
    const e=on.endState
    close(e.mechanical+e.loss,e.senseWork+e.driveWork,2e-9)
    close(e.supplied,e.resistor+e.sharing+e.reset+e.electric+e.senseWork,4e-8)
    close(e.sharing,on.samples.reduce((a,b)=>a+b.sharing,0))
    close(e.reset,on.samples.reduce((a,b)=>a+b.reset,0))
    assert.ok(on.maxBalance<4e-8)
  }
})

test('the hold capacitor changes redistribution but never acts during motion',()=>{
  const a=loadingRun(DEFAULTS,'step',METER_DEFAULT,LOADING_DEFAULT)
  const b=loadingRun(DEFAULTS,'step',{...METER_DEFAULT,holdRatio:16},LOADING_DEFAULT)
  assert.equal(a.hitUs,b.hitUs)
  assert.equal(a.endState.senseWork,b.endState.senseWork)
  assert.equal(a.endState.supplied,b.endState.supplied)
  close(a.endState.sharing+a.endState.reset,b.endState.sharing+b.endState.reset)
  assert.notEqual(a.worst.heldV,b.worst.heldV)
})

test('a query in the stationary panel never steers the dynamic plate',()=>{
  const a=loadingRun(DEFAULTS,'step',METER_DEFAULT,LOADING_DEFAULT)
  const b=loadingRun(DEFAULTS,'step',{...METER_DEFAULT,code:8191,positionMilli:800},{phase:0,reading:191})
  assert.deepEqual(a.endState,b.endState)
  assert.deepEqual(a.samples,b.samples)
  assert.equal(loadingIndex(b),null)
})

test('sweep result is independent of trace capture and the refined clock preserves all readings',()=>{
  const {on}=run('slow')
  const fast=run('slow',{trace:false}).on
  assert.deepEqual(fast.samples,on.samples)
  assert.deepEqual(fast.endState,on.endState)
  assert.equal(fast.points.length,0)
  const refined=run('slow',{resolution:4096,trace:false}).on
  assert.deepEqual(refined.samples.map(s=>s.code),on.samples.map(s=>s.code))
  close(refined.hitUs,on.hitUs,1e-7)
  assert.equal(on.worst.delta,-105)
})

test('loading CLI accepts a named preset without a device file and writes both exports',()=>{
  const pair=run('induced')
  const output=cli('--case','induced')
  assert.equal(output.status,0,output.stderr)
  assert.equal(JSON.parse(output.stdout).selected.code,1771)
  assert.equal(cli('--case','induced','--csv').stdout,loadingSampleCsv(pair))
  assert.equal(cli('--case','induced','--csv','--energy').stdout,loadingEnergyCsv(pair))
  assert.throws(()=>loadingEnergyCsv(run('induced',{trace:false})))
  for(const args of [['--energy'],['--case','bad'],['--phase','32'],['--reading','-1'],['--resolution','300']])
    assert.equal(cli(...args).status,2)
})

test('energy CSV includes the fractional terminal event and the disconnected control',()=>{
  const pair=run('probe'),{off,on}=pair
  const rows=loadingEnergyCsv(pair).trimEnd().split('\n')
  assert.equal(rows.length,1+off.points.length+on.points.length)
  assert.ok(rows[1].startsWith('0,0,0,'))
  assert.ok(rows.at(-1).startsWith('1,1,1,'))
  close(Number(rows.at(-1).split(',')[13]),on.endState.electric*on.device.energyPJ,1e-8)
  assert.ok(!Number.isInteger(Number(rows.at(-1).split(',')[3])))
})

test('loading format requires a clock object and preserves the previous meter project',()=>{
  const data=lessonInputs(),old=blankProject(data,'en',METER_FORMAT)
  assert.deepEqual(revisionFields(LOADING_FORMAT),[...revisionFields(METER_FORMAT),'loading'])
  assert.deepEqual(projectSetup(old,data.paired),old)
  assert.throws(()=>projectSetup({...old,loading:LOADING_DEFAULT},data.paired))
  const setup={...old,section:'loadingLab',format:LOADING_FORMAT,loading:{phase:17,reading:12}}
  assert.deepEqual(projectSetup(setup,data.paired),setup)
  assert.throws(()=>projectSetup({...setup,loading:null},data.paired))
})

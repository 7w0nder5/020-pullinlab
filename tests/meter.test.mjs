import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {DEFAULTS,STOP} from '../src/lab.mjs'
import {meterSettings,meterStudy,meterCode,meterCurve,meterSweepCsv,meterBinsCsv,METER_DEFAULT} from '../src/meter.mjs'
import {projectSetup,revisionFields,FAULT_FORMAT,METER_FORMAT} from '../src/project.mjs'
import {blankProject,lessonInputs} from '../tools/lessons.mjs'

const view=(patch={},config={})=>meterStudy({...DEFAULTS,...config},{...METER_DEFAULT,...patch})
const close=(a,b,t=1e-10)=>assert.ok(Math.abs(a-b)<t, a+' vs '+b)
const cli=(...args)=>spawnSync(process.execPath,[fileURLToPath(new URL('../tools/meter.mjs',import.meta.url)),...args],{encoding:'utf8'})

test('meter settings require all original keys, domain and type',()=>{
  const input={...METER_DEFAULT}
  const clean=meterSettings(input)
  input.trackTicks=30
  assert.deepEqual(clean,METER_DEFAULT)
  for(const patch of [{trackTicks:32},{trackTicks:0},{positionMilli:800.1},{positionMilli:-1},
    {parasiticPct:1},{senseTicks:3},{holdRatio:0},{biasPct:0},{areaPct:0},{code:8192},{code:false},
    {code:undefined},{Code:0},{extra:true}])assert.throws(()=>view(patch))
  const {code,...partial}=input
  assert.throws(()=>meterSettings(partial))
  assert.throws(()=>meterSettings(Object.create(input)))
})

test('meter thresholds round half upward and clip at the rails',()=>{
  assert.deepEqual([-2,.49,.5,1108.5,1109.5,8191.5,8192].map(meterCode),[0,0,1,1109,1110,8191,8191])
  const {curve}=view()
  for(const x of [Infinity,-1,8192,null,'12',3.5])assert.throws(()=>curve.inverse(x))
  for(const x of [NaN,-.01,.80001])assert.throws(()=>curve.rawAt(x))
  assert.throws(()=>meterCode(NaN))
})

test('two distinct positions have the same charge-sharing code',()=>{
  const s=view(),b=view({positionMilli:669})
  assert.equal(s.actual,1109)
  assert.equal(s.actual,b.actual)
  assert.deepEqual(b.selected,s.selected)
  assert.equal(s.curve.sharedCount,119)
  assert.equal(s.curve.count,175)
  close(s.curve.peak,.519665165077461)
  assert.ok(b.gain<0&&s.gain>0)
  assert.equal(s.selected.roots.length,2)
  for(const u of s.selected.roots)close(s.curve.rawAt(u),1109)
})

test('inverse branch orientation determines half-open endpoints',()=>{
  const {curve,selected:{cells:[a,b]}}=view()
  assert.ok(a.leftClosed&&!a.rightClosed&&!b.leftClosed&&b.rightClosed)
  assert.ok(a.right<curve.peak&&curve.peak<b.left)
  for(const u of [a.left,b.right])close(curve.rawAt(u),1108.5)
  for(const u of [a.right,b.left])close(curve.rawAt(u),1109.5)
  assert.equal(curve.inverse(1024).cells[0].left,0)
  assert.equal(curve.inverse(969).cells[0].right,STOP)
})

test('merged peak bin remains reachable even when its center is above the peak',()=>{
  const {curve,selected}=view({code:1143})
  assert.deepEqual(selected.roots,[])
  assert.equal(selected.cells.length,1)
  const [cell]=selected.cells
  assert.ok(cell.left<curve.peak&&cell.right>curve.peak&&cell.leftClosed&&cell.rightClosed)
  for(const code of [0,968,1144,8191])assert.deepEqual(curve.inverse(code),{code,cells:[],roots:[]})
})

test('a real fold can disappear within one quantizer bin',()=>{
  const {curve}=view({trackTicks:31})
  assert.ok(curve.peak<STOP&&curve.top>curve.end)
  assert.equal(curve.sharedCount,0)
  assert.equal(curve.sharedMin,null)
  assert.equal(curve.inverse(curve.maxCode).cells[0].right,STOP)
})

test('analytic gain matches numerical differentiation on either side and at the fold',()=>{
  const curve=meterCurve(METER_DEFAULT)
  for(const u of [.04,.33,curve.peak,.76]){
    const h=1e-6
    close(curve.gainAt(u),(curve.rawAt(u+h)-curve.rawAt(u-h))/(2*h),1e-5)
  }
  close(curve.gainAt(curve.peak),0)
})

test('changing track time reverses monotonicity and preserves the zero calibration',()=>{
  for(const [patch,peak] of [[{trackTicks:2},0],[{trackTicks:16,senseTicks:2},STOP]]){
    const {curve}=view(patch)
    assert.equal(curve.peak,peak)
    close(curve.rawAt(0),1024)
    assert.equal(curve.sharedCount,0)
    for(let code=curve.minCode;code<=curve.maxCode;code++)assert.equal(curve.inverse(code).cells.length,1)
  }
})

test('SI voltages, capacitances, charge, losses and timing agree',()=>{
  for(const patch of [{},{positionMilli:800,biasPct:100},{trackTicks:1,senseTicks:32,holdRatio:.25},
    {trackTicks:31,senseTicks:1,areaPct:100,holdRatio:16}]){
    const s=view(patch)
    close(s.charge,s.c*s.before)
    close(s.charge,(s.c+s.h)*s.after)
    close(s.after/s.bias*s.curve.zero**-1*1024,s.raw)
    close(s.resistance*s.cs,s.settings.senseTicks*10000/512)
    close(s.source,s.charging+s.sharing+s.reset)
    assert.ok(Math.min(s.charging,s.sharing,s.reset)>0)
  }
})

test('the calibrated code hides a quadratic dependence of charge energy on bias',()=>{
  const a=view(),b=view({biasPct:40}),c=view({areaPct:50}),d=view({},{frequencyKHz:200})
  assert.deepEqual([a.actual,b.actual,c.actual,d.actual],[1109,1109,1109,1109])
  close(b.source,4*a.source)
  close(c.source,2*a.source)
  close(d.source,a.source)
  close(d.resistance,a.resistance/2)
  close(d.trackNs,a.trackNs/2)
})

test('stroke and interval CSV enumerate different domains',()=>{
  const samples=meterSweepCsv(DEFAULTS,METER_DEFAULT).trimEnd().split('\n')
  assert.equal(samples.length,802)
  assert.equal(samples[301].split(',')[14],'1109')
  const bins=meterBinsCsv(METER_DEFAULT).trimEnd().split('\n')
  assert.equal(bins.length,1+175+119)
  assert.equal(bins[1].split(',')[4],'969')
  assert.equal(bins.at(-1).split(',')[4],'1143')
  assert.equal(bins.filter(line=>line.split(',')[4]==='1109').length,2)
})

test('meter revision preserves older project shapes and rejects mixed fields',()=>{
  const data=lessonInputs(),old=blankProject(data,'en',FAULT_FORMAT),project=blankProject(data,'en',METER_FORMAT)
  assert.deepEqual(revisionFields(METER_FORMAT),[...revisionFields(FAULT_FORMAT),'meter'])
  assert.deepEqual(projectSetup(old,data.paired),old)
  assert.throws(()=>projectSetup({...old,meter:METER_DEFAULT},data.paired))
  assert.throws(()=>projectSetup({...project,meter:null},data.paired))
  assert.deepEqual(projectSetup({...project,section:'meterLab'},data.paired).meter,METER_DEFAULT)
})

test('meter CLI exports exact rows and validates the selected controls',()=>{
  const res=cli('--code','1143')
  assert.equal(res.status,0)
  assert.deepEqual(JSON.parse(res.stdout).selected,view({code:1143}).selected)
  assert.equal(cli('--csv','--bins').stdout,meterBinsCsv(METER_DEFAULT))
  assert.equal(cli('--holdRatio','0.25','--csv').stdout,meterSweepCsv(DEFAULTS,{...METER_DEFAULT,holdRatio:.25}))
  for(const args of [['--bins'],['--trackTicks','32'],['--areaPct','0x19'],['--Code','12']])
    assert.equal(cli(...args).status,2)
})

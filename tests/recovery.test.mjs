import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {DEFAULTS,STOP} from '../src/lab.mjs'
import {CUT_DELAYS} from '../src/cutoff.mjs'
import {SUPPLY_DEFAULT,supplyCase,simulateSupply} from '../src/supply.mjs'
import {RECOVERY_DEFAULT,recoverySettings,recoveryMargin,recoveryTimeline,prepareRecovery,recoveryAction,recoveryBudget,recoverySchedule,recoveryReading,recoveryCsv,recoveryPolicyCsv} from '../src/recovery.mjs'
import {SUPPLY_FORMAT,RECOVERY_FORMAT,projectSetup,parseFragment,projectFragment} from '../src/project.mjs'
import {lessonInputs,blankProject} from '../tools/lessons.mjs'
const cli=fileURLToPath(new URL('../tools/recovery.mjs',import.meta.url))
function example(name){
  const {config,drive,supply}=supplyCase(name)
  return recoveryTimeline(config,drive,supply)
}
const safe=example('safe'),residual=example('residual')
const read=(line,changes={})=>recoveryReading(line,recoverySchedule(line),{...RECOVERY_DEFAULT,...changes})

test('deadline control accepts only exact integer parameters and makes a copy',()=>{
  const ok={rule:3,phase:31,delay:511}
  const saved=recoverySettings(ok)
  ok.delay=999
  assert.equal(saved.delay,511)
  for(const x of [null,[],Object.create(saved),{rule:3,phase:31,Delay:511}])assert.throws(()=>recoverySettings(x))
  for(const p of [{rule:4},{rule:-1},{rule:'0'},{phase:32},{phase:-1},{phase:1.5},{delay:512},{delay:-1},{delay:NaN},{n:4}])
    assert.throws(()=>recoverySettings({...saved,...p}))
  for(const d of [512,1.5,-1,'1',NaN])assert.throws(()=>recoveryAction(safe,0,d))
  for(const t of [0.5,-1,safe.cells.length,undefined])assert.throws(()=>recoveryAction(safe,t,0))
})
test('factored margin equals equal-charge energy difference and has the drain derivative',()=>{
  const k=4/27,zeta=.025,eps=1e-6
  for(const p of [0,.25,1])for(const u of [-.25,0,.45,.79999])
    for(const v of [-.75,0,.5])for(const q of [0,.01,1,3]){
      const f=x=>(1-x)/(1+p*(1-x))
      const V=x=>x*x/2+k*q*q*f(x)
      assert.ok(Math.abs(recoveryMargin(u,v,q,p)-(V(STOP)-V(u)-v*v/2))<1e-14)
      const a=k*(q/(1+p*(1-u)))**2-u-2*zeta*v
      const dq=-q*f(u)/.7
      const sample=h=>recoveryMargin(u+h*v,v+h*a,q+h*dq,p)
      const derivative=2*zeta*v*v+2*k*q*dq*(f(STOP)-f(u))
      assert.ok(derivative>=0)
      assert.ok(Math.abs((sample(eps)-sample(-eps))/(2*eps)-derivative)<1e-9)
      assert.ok(recoveryMargin(STOP,v,q,p)===-v*v/2)
    }
  for(const x of [[STOP+.001,0,0,0],[0,0,-1,1],[0,Infinity,0,0],[0,0,1,-1]])
    assert.throws(()=>recoveryMargin(...x))
})
test('negative initial margin can be followed by either a stop or recovery',()=>{
  const a=safe.cells[352],b=residual.cells[352]
  assert.ok(a.startMargin<0&&b.startMargin<0)
  assert.equal(a.kind,'boundLater')
  assert.equal(a.until,365)
  assert.equal(b.kind,'hit')
  assert.ok(Math.abs(b.until-367.83218632)<1e-6)
  assert.deepEqual(safe.counts,{boundAtCut:307,boundLater:56,hit:33,window:0})
  assert.deepEqual(residual.counts,{boundAtCut:280,boundLater:53,hit:34,window:0})
  assert.equal(safe.cells[362].kind,'boundLater')
  assert.equal(safe.cells[363].kind,'hit')
  assert.equal(safe.run.points.at(-1).tick,null)
  assert.equal(safe.cells.at(-1).tick,395)
})
test('prefix is contiguous even when later delays succeed again',()=>{
  const synthetic={run:{hitUs:null},cells:['hit','window','hit','boundAtCut','boundLater'].map(kind=>({kind}))}
  const b=recoveryBudget(synthetic,1)
  assert.equal(b.prefix,0)
  assert.equal(b.lastClear,3)
  assert.deepEqual(b.counts,{clear:3,hit:1,late:0,pending:508,noTrip:0})
  assert.deepEqual(b.intervals.map(i=>[i.first,i.last,i.key]),[[0,0,'clear'],[1,1,'hit'],[2,3,'clear'],[4,511,'pending']])
  assert.equal(recoveryBudget(synthetic,0).prefix,-1)
  synthetic.run.hitUs=7
  assert.equal(recoveryAction(synthetic,1,4),'late')
})
test('sample offset 17 limits common delay before offset 0 reaches its own boundary',()=>{
  const a=read(safe)
  assert.equal(a.tripTick,320)
  assert.equal(a.phaseMax,42)
  assert.equal(a.allMax,25)
  assert.equal(a.coverage,25)
  assert.equal(a.firstLimitingPhase,17)
  assert.equal(read(safe,{phase:17,delay:25}).coverage,32)
  const one=read(safe,{phase:17,delay:26})
  assert.equal(one.coverage,31)
  assert.equal(one.action,'hit')
  assert.equal(one.dueTick,363)
  assert.equal(read(safe,{delay:76}).action,'late')
  assert.equal(read(residual).allMax,9)
  assert.equal(read(residual).coverage,9)
})
test('a missing trip, an outstanding command and a final-tick switch stay distinct',()=>{
  for(const r of [read(safe,{rule:1}),read(example('returnFlow'))]){
    assert.equal(r.action,'noTrip')
    assert.equal(r.allMax,-1)
    assert.equal(r.dueTick,null)
    assert.equal(r.missed,32)
  }
  const line=example('slow')
  const a=read(line,{rule:3,phase:30,delay:290}),b=read(line,{rule:3,phase:30,delay:291})
  assert.equal(a.dueTick,6144)
  assert.equal(a.allMax,290)
  assert.equal(a.action,'clear')
  assert.equal(b.action,'pending')
  assert.equal(b.selected,null)
  assert.equal(b.coverage,31)
})
test('closing a finite observation window does not imply an energy bound',()=>{
  const prepare=prepareRecovery({...DEFAULTS,voltagePct:125,dampingMilli:500,riseCycles:8},'ramp',
    {...SUPPLY_DEFAULT,sourceTicks:512,shuntPct:100})
  const line=prepare(4)
  assert.equal(line.counts.window,2)
  assert.equal(line.cells.at(-1).kind,'window')
  assert.ok(line.cells.at(-1).startMargin<0)
  assert.equal(recoveryAction(line,6144,0),'clear')
  assert.throws(()=>prepare(1))
})
test('direct drive, switching and drain integration agree at every preset delay',()=>{
  for(const [name,line] of [['safe',safe],['residual',residual]]){
    const {config,drive,supply}=supplyCase(name)
    const schedule=recoverySchedule(line)
    for(const rule of [0,1,3])for(const phase of [0,3,17,31])for(const delay of CUT_DELAYS){
      const actual=simulateSupply(config,drive,{...supply,rule,phase,delay},'protect',{trace:false})
      const {tripTick,action,selected}=recoveryReading(line,schedule,{rule,phase,delay})
      assert.equal(tripTick,actual.tripTick)
      assert.equal(selected?.tick??null,actual.cutTick)
      const expected=actual.tripTick===null?'noTrip':actual.cutTick===null?'late':actual.hitUs===null?'clear':'hit'
      assert.equal(action,expected)
      if(action==='hit')assert.ok(Math.abs(selected.until*actual.device.periodUs/512-actual.hitUs)<2e-6)
    }
  }
})
test('project v17 preserves integer delays without changing the v16 switch control',()=>{
  const data=lessonInputs(),origin=blankProject(data,'zh-CN',RECOVERY_FORMAT)
  const p={...origin,format:RECOVERY_FORMAT,section:'recovery',recovery:{rule:2,phase:17,delay:427}}
  assert.equal(p.format,RECOVERY_FORMAT)
  assert.deepEqual(parseFragment(projectFragment(p,data.paired),data.paired),p)
  assert.throws(()=>projectSetup({...p,recovery:{...p.recovery,delay:512}},data.paired))
  const {recovery,...old}=p
  assert.throws(()=>projectSetup(old,data.paired))
  old.format=SUPPLY_FORMAT
  old.section='supply'
  assert.deepEqual(projectSetup(old,data.paired),old)
  assert.throws(()=>projectSetup({...old,recovery},data.paired))
})
test('both CSV exports recover every integer action and terminal record',()=>{
  for(const line of [safe,residual,example('slow')]){
    const rows=recoveryCsv(line).trimEnd().split('\r\n').slice(1)
    assert.equal(rows.length,line.cells.length)
    for(const [i,row] of rows.entries()){
      const fields=row.split(',')
      assert.equal(fields.length,9)
      assert.equal(Number(fields[0]),i)
      assert.equal(fields[7],line.cells[i].kind)
      assert.equal(Number(fields[6]),line.cells[i].startMargin)
    }
    const cursor=new Array(128).fill(0)
    for(const row of recoveryPolicyCsv(line).trimEnd().split('\r\n').slice(1)){
      const [rule,,,phase,trip,,,first,last,expected]=row.split(',')
      const idx=32*Number(rule)+Number(phase)
      assert.equal(cursor[idx],Number(first))
      for(let t=Number(first);t<=Number(last);t++)
        assert.equal(recoveryAction(line,trip===''?null:Number(trip),t),expected)
      cursor[idx]=Number(last)+1
    }
    assert.ok(cursor.every(n=>n===512))
  }
})
test('CLI reproduces the tables and rejects mixed output modes or invalid inputs',()=>{
  const call=(...args)=>execFileSync(process.execPath,[cli,...args],{encoding:'utf8'})
  assert.equal(call('--case','safe','--cuts'),recoveryCsv(safe))
  assert.equal(call('--case','residual','--policies'),recoveryPolicyCsv(residual))
  const report=JSON.parse(call('--case','safe'))
  assert.equal(report.rules[0].prefix,25)
  assert.deepEqual(report.rules[0].limitingPhases,[17])
  for(const args of [[],['--case','SAFE'],['--case','safe','--cuts','--policies'],['--case','safe','--config','x']])
    assert.equal(spawnSync(process.execPath,[cli,...args]).status,2)
})

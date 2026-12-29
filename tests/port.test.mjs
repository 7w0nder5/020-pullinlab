import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {fileURLToPath} from 'node:url'
import {PORT_DEFAULT,PORT_EXAMPLES,portSettings,portStudy,portCsv,portSweepCsv,portPulse,portRows,portRun} from '../src/port.mjs'
import {ringBasis} from '../src/ring.mjs'
import {projectSetup,revisionFields,PULSE_FORMAT,PORT_FORMAT} from '../src/project.mjs'
import {lessonInputs,blankProject} from '../tools/lessons.mjs'

const bytes=name=>readFileSync(new URL('../'+name,import.meta.url))
const refit=JSON.parse(bytes('validation/refit.json'))
const families=JSON.parse(gunzipSync(bytes('pulse/mechanical.gz')))
const cache={}
const study=(s,c=cache)=>portStudy(refit,families,typeof s==='string'?PORT_EXAMPLES[s]:s,c)
const base=study('late')
const cli=fileURLToPath(new URL('../tools/port.mjs',import.meta.url))
const run=(...args)=>execFileSync(process.execPath,[cli,...args],{encoding:'utf8'})
const near=(a,b,tol=1e-9)=>assert(Math.abs(a-b)<tol,a+' vs '+b)

test('the off-grid cut joins charge and discharge at the same state for all six paths',()=>{
  const c=base.run.cut
  assert.equal(c.cycles,1533/8192)
  assert(!base.run.rows.includes(c))
  near(c.u,.092601209)
  near(c.term,.7335805985)
  for(const r of base.runs)assert.deepEqual(r.cut,c)
})
test('two slow drains reach the stop after disconnect, four miss within four periods',()=>{
  assert.deepEqual(base.runs.map(r=>r.hit!==null),[true,true,false,false,false,false])
  near(base.run.hit,.429469309)
  near(base.run.final.u,.8,1e-12)
  near(study('fast').run.peak.u,.6724135065)
  near(study('dump').run.peak.u,.404634651)
  assert.equal(study('dump').run.final.cycles,4)
})
test('energy closes at every step including off-grid cuts and turning points',()=>{
  for(const {rows,...r} of base.runs){
    for(const p of [...rows,r.cut,r.peak]){
      near(p.kinetic+p.elastic+p.field+p.drive+p.drain+p.loss,p.work,2e-12)
      near(p.cap*p.term,p.charge,1e-13)
      assert(p.drive>=0&&p.drain>=0&&p.loss===0)
    }
    assert(r.error<1e-12&&r.iterations<=12)
  }
})
test('the source supplies no more work after the switch and dissipative paths only accumulate heat',()=>{
  for(const r of study('bound').runs){
    let last=r.cut
    for(const p of r.rows)if(p.cycles>r.switchTime){
      assert.equal(p.work,r.cut.work)
      assert.equal(p.drive,r.cut.drive)
      assert(p.drain>=last.drain&&p.loss>=last.loss&&p.charge<=last.charge)
      last=p
    }
  }
})
test('the proved boundary and the motion use the same pulse and fitted material',()=>{
  const view=study('bound')
  assert.equal(view.proof.chosen.joint.limit,14761)
  assert(view.proof.chosen.joint.proved)
  assert.deepEqual(portPulse(view.settings),view.proof.settings)
  assert.equal(view.ref,view.proof.checked[3].ref)
  assert(view.runs.every(r=>r.peak.u<.67))
  near(view.run.peak.u,.11185377,1e-8)
})
test('an early stop has no switch event and a late switch still allows all six stops',()=>{
  for(const r of study('early').runs){
    assert.equal(r.cut,null)
    assert(r.hit>0&&r.hit<r.switchTime)
    assert.equal(r.final.drain,0)
  }
  for(const r of study('close').runs)assert(r.hit>r.cut.cycles&&r.hit<1.001)
})
test('zero supply or zero width leaves no charge, deformation or source work',()=>{
  for(const change of [{width:0},{mv:0}]){
    const {run:r}=study({...PORT_DEFAULT,...change})
    assert.equal(r.final.cycles,4)
    assert.equal(r.peak.cycles,0)
    for(const k of ['u','velocity','charge','term','field','mech','drive','drain','loss','work'])assert.equal(r.final[k],0)
  }
})
test('a full four-period pulse counts the endpoint once without a drain interval',()=>{
  const s={...PORT_DEFAULT,model:'stress',count:2,sourceDiv:2,width:8192,mv:1000}
  const {run:r}=study(s)
  assert.equal(r.cut,r.final)
  assert.equal(r.cut.cycles,4)
  assert.equal(r.final.drain,0)
  assert.equal(portRows(r).filter(p=>p.cycles===4).length,1)
})
test('event cursor, nominal samples and clamped endpoint stay distinct',()=>{
  const a=study('late')
  assert.equal(a.at,a.run.cut)
  const b=study({...PORT_DEFAULT,cursor:192})
  assert.equal(b.at.cycles,192/1024)
  assert.equal(b.runs,a.runs)
  const c=study({...PORT_DEFAULT,cursor:4096})
  assert.equal(c.at,c.run.final)
  const d=study({...PORT_EXAMPLES.early,cursor:'cut'})
  assert.equal(d.at,d.run.final)
})
test('cache reuses paths across proof thresholds but changes on material or physical input',()=>{
  const a=study('late'),b=study({...PORT_DEFAULT,pct:51,drainDiv:4})
  assert.equal(a.runs,b.runs)
  assert.equal(b.proof.settings.pct,51)
  const c=study({...PORT_DEFAULT,fit:9})
  assert.notEqual(c.runs,b.runs)
  assert.notEqual(c.run.cut.u,b.run.cut.u)
  const d=study({...PORT_DEFAULT,fit:9,dampingMilli:1})
  assert.notEqual(d.runs,c.runs)
  assert.notEqual(d.run.cut.u,c.run.cut.u)
})
test('input validation rejects missing keys, unknown modes and nonintegral cursor ticks',()=>{
  for(const values of [{model:'Stretch'},{fit:10},{width:8193},{count:3},{sourceDiv:32},{drainDiv:3},
    {dampingMilli:201},{cursor:4097},{cursor:-1},{cursor:.5},{cursor:'Cut'},{extra:0}]){
    assert.throws(()=>portSettings({...PORT_DEFAULT,...values}))
  }
  assert.throws(()=>portSettings({}))
  assert.throws(()=>portRun(null,null,100))
})
test('step refinement moves the stop toward the independent voltage-state integration',()=>{
  const b=ringBasis([base.ref],'stretch',300,4,16)
  const values=[512,1024,2048,4096].map(n=>Math.abs(portRun(b,PORT_DEFAULT,n).hit-.42946603))
  for(let i=1;i<4;i++)assert(values[i]<values[i-1]/3.6)
})
test('CSV merges coincident event flags and leaves absent stops and cuts blank',()=>{
  const rows=portCsv(base).trim().split('\n').slice(1).map(r=>r.split(','))
  assert.equal(rows.length,base.run.rows.length+1)
  assert(rows.every(r=>r.length===29))
  assert(rows.every((r,i)=>i===0||+r[11]>+rows[i-1][11]))
  assert.deepEqual(rows.at(-1).slice(12,16),['0','1','1','1'])
  assert.equal(rows.find(r=>r[12]==='1')[11],String(1533/8192))
  assert.equal(portSweepCsv(base).trim().split('\n')[3].split(',')[17],'')
  assert.equal(portSweepCsv(study('early')).trim().split('\n')[2].split(',')[12],'')
})
test('CLI emits matching paths and rejects ambiguous units or malformed values',()=>{
  assert.equal(run('--csv'),portCsv(base))
  assert.equal(run('--csv','--sweep'),portSweepCsv(base))
  assert.equal(JSON.parse(run('--case','dump','--cursor','cut')).at.cycles,1533/8192)
  for(const args of [['--sweep'],['--case','toString'],['--count','12'],['--fit','01'],['--cursor','stop']])
    assert.equal(spawnSync(process.execPath,[cli,...args]).status,2)
})
test('a grazing stop triggers common refinement without changing the cursor clock',()=>{
  const view=study('grazing')
  const r=view.run
  assert(r.changed&&!r.unresolved)
  assert.equal(r.history[0].hit,null)
  assert.equal(r.steps,8192)
  assert.equal(r.grid,1024)
  near(r.hit,.5215057655333482,4.4e-6)
  assert.equal(r.rows[512].cycles,.5)
  assert.equal(r.rows.at(-1),r.final)
  assert(view.runs.every(p=>p.cut.u===r.cut.u))
  assert.equal(study({...view.settings,cursor:512}).at.cycles,.5)
  assert.deepEqual(portSweepCsv(view).trim().split('\n')[2].split(',').slice(-2),['1','0'])
})
test('project revision 37 preserves the circuit and keeps earlier projects readable',()=>{
  const d=lessonInputs(),old=blankProject(d,'en',PULSE_FORMAT)
  assert.deepEqual(revisionFields(PORT_FORMAT),[...revisionFields(PULSE_FORMAT),'port'])
  assert.deepEqual(projectSetup(old,d.paired),old)
  assert.throws(()=>projectSetup({...old,port:PORT_DEFAULT},d.paired))
  const setup={...old,section:'portLab',format:PORT_FORMAT,port:PORT_EXAMPLES.dump}
  assert.deepEqual(projectSetup(setup,d.paired),setup)
  assert.throws(()=>projectSetup({...setup,port:{...PORT_DEFAULT,drainDiv:7}},d.paired))
})

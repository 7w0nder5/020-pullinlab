import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {readPacked} from '../packed/read.mjs'
import {gateEnergy} from '../gate/read.mjs'
import {gateWidth,gateFrames,gatePlan} from '../gate/model.mjs'
import {gateHistogram} from '../gate/rounding.mjs'
import {GATE_DEFAULT,GATE_EXAMPLES,gateSettings,gateStudy,gateFrame,gateDivision,gateDirect,gateCycle,
  gateCsv,gateSweep,gateSweepCsv} from '../src/gate.mjs'
import {projectSetup,revisionFields,GATE_FORMAT,PACKED_FORMAT,RECOVERY_FORMAT,SUPPLY_FORMAT} from '../src/project.mjs'
import {lessonInputs,blankProject} from '../tools/lessons.mjs'

const data={...readPacked(),energy:gateEnergy()}
const view=s=>gateStudy(data,typeof s==='string'?GATE_EXAMPLES[s]:s)
const base=view('round')
const cli=fileURLToPath(new URL('../tools/gate.mjs',import.meta.url))
const run=(...args)=>execFileSync(process.execPath,[cli,...args],{encoding:'utf8'})

test('every legal RC divisor preserves the quotient and remainder invariant through all 24 digits',()=>{
  for(let r=1;r<=16383;r++){
    const n=(r*529%8255)*1024
    const steps=gateDivision(n,r)
    for(let i=0;i<24;i++){
      const {q,r:rem}=steps[i]
      assert(rem>=0&&rem<r)
      assert.equal(q*r+rem,n>>(23-i))
    }
  }
  assert.deepEqual(gateDivision(0,0),[])
})
test('one remaining unit must round upward, including at the last table address',()=>{
  assert.deepEqual(gateWidth(1024,0,1025),{numerator:1048576,width:1024,wire:1024})
  assert.deepEqual(gateWidth(8191,1,1024),{numerator:8388608,width:8192,wire:8192})
  assert.equal(gateWidth(8191,2,1024).wire,16383)
  assert.equal(gateWidth(8191,63,1).numerator,8254*1024)
  assert.equal(base.at.digit.r,1)
  assert.equal(base.at.digit.q,1023)
  assert.equal(base.plan.high,0)
})
test('raw duration can lie on either side of a voltage allowed by downward rounding',()=>{
  const narrow=view('unproved')
  assert.equal(narrow.comparison[1].limit,14663)
  assert.deepEqual(narrow.direct,{floor:14662,ceiling:14662,exact:true})
  assert.equal(narrow.comparison[0].limit,14651)
  assert(base.direct.exact&&base.direct.floor>=14762)
  assert(base.comparison[1].pass&&!base.comparison[0].pass)
})
test('direct exponential brackets collapse to one integer at sampled grid boundaries',()=>{
  for(let p=0;p<8;p++)for(const t of [1,128,469,593,1023,1024,1025,4096,8192]){
    const x=gateDirect(data.energy[p],p,t,1024)
    const r=view({...GATE_DEFAULT,profile:p,ticks:Math.min(t,8191),tail:+(t===8192),rc:1024})
    assert(x.exact)
    assert.equal(Math.min(24000,x.floor),r.comparison[0].limit)
  }
  assert.throws(()=>gateDirect(data.energy[0],0,9,1))
})
test('the 1024-clock boundary opens exactly on clock 36 and finishes on 1060',()=>{
  const a=view('edge')
  const row=t=>gateCycle(a.plan,a.division,t)
  assert(!row(35).drive)
  assert.equal(row(36).delivered,1)
  assert.equal(row(1059).delivered,1024)
  assert(!row(1060).drive&&row(1060).done)
  assert.equal(row(1060).status,1)
  assert.throws(()=>row(1061))
  assert.equal(view('slow').plan.start,52)
  assert.equal(view('last').plan.high,8191)
})
test('a single turn-off clock changes the decision and all larger margins stay blocked',()=>{
  const rows=gateSweep(data,view('edge'))
  assert.equal(rows.length,64)
  assert(rows[0].checked&&rows.slice(1).every(r=>!r.checked&&r.noTail))
  assert.equal(rows[1].limit,14748)
  assert.equal(view('tail').plan.status,2)
})
test('a cancellation before launch suppresses the width and an active one shortens high time',()=>{
  const pre=view('pre')
  assert.equal(pre.plan.status,4)
  assert.equal(pre.at.width,0)
  assert.equal(pre.plan.start,null)
  assert.equal(view('abort').plan.high,19)
  for(const cancel of [1,23,24,25,26,35,36,37,55,1059,1060,1061]){
    const p=view({...GATE_EXAMPLES.edge,cancel}).plan
    assert.equal(p.high,Math.min(1024,Math.max(0,cancel-36)))
    assert.equal(p.status,cancel<1060?4:1)
  }
})
test('cancellation wins a coincident reject but a full pulse still reports completion',()=>{
  assert.equal(view({...GATE_DEFAULT,cancel:36}).plan.status,4)
  assert.equal(view({...GATE_EXAMPLES.invalid,cancel:25}).plan.status,4)
  assert.equal(view({...GATE_EXAMPLES.short,cancel:28}).plan.status,1)
})
test('clock and voltage words outside the lookup contract do not start the gate',()=>{
  for(const patch of [{rc:0},{ticks:0},{mv:0},{mv:24001},{ticks:8191,rc:1}]){
    const x=view({...GATE_DEFAULT,...patch})
    assert.equal(x.plan.status,3)
    assert.equal(x.plan.high,0)
    assert.equal(x.direct,null)
  }
  const v=view('short')
  assert(v.comparison[0].pass&&!v.comparison[1].pass)
  assert.equal(v.plan.high,1)
})
test('all 256 archived requests reconstruct their measured drive duration and reply',()=>{
  const raw=readFileSync(new URL('../gate/expected.bin',import.meta.url))
  const rows=gateFrames(data)
  for(let j=0;j<256;j++){
    const {plan:p,settings:s}=view(gateFrame(data,j))
    const words=Array.from({length:8},(_,i)=>raw.readUInt16BE(16*(j+1)+2*i))
    assert.deepEqual(p,rows[j].plan)
    assert.deepEqual(words,[256*j+16*p.status+s.profile,s.ticks,s.mv,s.rc,p.widthOut,p.limit,p.high,p.end])
  }
})
test('zero-width floor rejection and ignored-tail out-of-range categories are explicit',()=>{
  const g=gateHistogram()
  assert.equal(g.triples,8588361792)
  assert.equal(g.floor[0],696200)
  assert.equal(g.checked[0],0)
  assert.equal(g.checked[8193],270171944)
  assert.equal(g.noTail[8193],268107840)
})
test('the bus parser rejects aliases, floats, out-of-range signals and noninteger cursors',()=>{
  for(const p of [{mv:32768},{rc:16384},{tail:64},{ticks:8192},{cancel:8192},{profile:8},
    {cursor:8244},{cursor:-1},{ticks:1.5},{rc:'1'},{extra:1}])assert.throws(()=>gateSettings({...GATE_DEFAULT,...p}))
  assert.throws(()=>gateFrame(data,256))
  assert.throws(()=>gatePlan(data,{...GATE_DEFAULT,cancel:-1}))
})
test('CSV rows preserve inactive edges and the exact duration of a cancelled pulse',()=>{
  const rows=gateCsv(view('abort')).trim().split('\n').slice(1).map(r=>r.split(','))
  assert.equal(rows.length,56)
  assert.equal(rows.filter(r=>r[15]==='1').length,19)
  assert.deepEqual(rows.at(-1).slice(-4),['0','19','1','4'])
  assert(rows.every(r=>r.length===19))
  assert.equal(gateSweepCsv(data,base).trim().split('\n').length,65)
})
test('CLI exports both CSV tables and rejects ambiguous frame overrides',()=>{
  assert.equal(run('--csv'),gateCsv(base))
  assert.equal(run('--csv','--sweep'),gateSweepCsv(data,base))
  assert.equal(JSON.parse(run('--frame','0')).plan.high,128)
  for(const args of [['--sweep'],['--case','constructor'],['--frame','0','--ticks','32'],['--mv','01'],['--rc','16384']])
    assert.equal(spawnSync(process.execPath,[cli,...args]).status,2)
})
test('revision 17 still adds only the recovery request to the supply format',()=>{
  assert.deepEqual(revisionFields(RECOVERY_FORMAT),[...revisionFields(SUPPLY_FORMAT),'recovery'])
  const d=lessonInputs(),old=blankProject(d,'en',RECOVERY_FORMAT)
  assert.deepEqual(projectSetup(old,d.paired),old)
})
test('revision 39 adds the one-shot gate while keeping older snapshots readable',()=>{
  const d=lessonInputs(),old=blankProject(d,'en',PACKED_FORMAT)
  assert.deepEqual(revisionFields(GATE_FORMAT),[...revisionFields(PACKED_FORMAT),'gate'])
  assert.deepEqual(projectSetup(old,d.paired),old)
  assert.throws(()=>projectSetup({...old,gate:GATE_DEFAULT},d.paired))
  const setup={...old,section:'gateLab',format:GATE_FORMAT,gate:GATE_EXAMPLES.last}
  assert.deepEqual(projectSetup(setup,d.paired),setup)
  assert.throws(()=>projectSetup({...setup,gate:{...GATE_DEFAULT,tail:64}},d.paired))
})

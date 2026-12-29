import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {fileURLToPath} from 'node:url'
import {PULSE_DEFAULT,PULSE_EXAMPLES,pulseSettings,pulseBracket,pulseBudget,pulseLimit,pulsePass,pulseLast,pulseStudy,pulseSchedule,pulseCsv,pulseTimingCsv,pulseRecord} from '../src/pulse.mjs'
import {projectSetup,revisionFields,PULSE_FORMAT,FOLD_FORMAT} from '../src/project.mjs'
import {lessonInputs,blankProject} from '../tools/lessons.mjs'

const bytes=name=>readFileSync(new URL('../'+name,import.meta.url))
const refit=JSON.parse(bytes('validation/refit.json'))
const families=JSON.parse(gunzipSync(bytes('pulse/mechanical.gz')))
const study=s=>pulseStudy(refit,families,typeof s==='string'?PULSE_EXAMPLES[s]:s)
const base=study('edge')
const cli=fileURLToPath(new URL('../tools/pulse.mjs',import.meta.url))
const run=(...args)=>execFileSync(process.execPath,[cli,...args],{encoding:'utf8'})

test('joint bending and tension buy 914 mV at 67 percent and one RC time',()=>{
  const {chosen:{base:b,joint:j},tight,last,baseLast}=base
  assert.deepEqual([b.limit,j.limit,j.limit-b.limit,tight,last,baseLast],[13847,14761,914,67,1024,950])
  assert(j.proved&&!b.proved)
  assert.deepEqual(j.limiting,[3])
  assert.deepEqual(base.checked[3].values,[4360126,70540294260990,80156685849451,80156685849453])
})
test('one millivolt shifts both the minimum travel and last pulse width',()=>{
  const view=study('next')
  assert(!view.chosen.joint.proved)
  assert.equal(view.tight,68)
  assert.equal(view.last,1023)
  assert(study({...view.settings,width:1023}).chosen.joint.proved)
})
test('the limit at the final passing width brackets the next clock',()=>{
  const view=study('delay')
  assert.equal(view.chosen.joint.limit,12003)
  assert.equal(view.last,1311)
  const rows=pulseSchedule(view)
  assert(rows.find(r=>r.width===1311).proved)
  assert(!rows.find(r=>r.width===1312).proved)
  assert(rows.every((r,i)=>i===0||rows[i-1].width<r.width))
})
test('the constant parallel capacitor changes short pulses but cancels at infinite duration',()=>{
  const a=study('noShunt'),b=study({...PULSE_DEFAULT,shuntPct:200})
  assert.equal(a.last,870)
  assert.equal(a.tight,null)
  assert.equal(b.last,2053)
  assert.equal(b.chosen.joint.limit,26915)
  assert.equal(a.forever,b.forever)
})
test('the early and late storage bounds are both reached by the examples',()=>{
  const x=study('long')
  assert.equal(x.last,null)
  assert.equal(x.forever,6283)
  assert(base.chosen.budget.low&&!x.chosen.budget.low)
  assert.equal(study({...x.settings,mv:6284}).last,8192)
  assert.equal(x.tight,46)
})
test('zero width, zero voltage and the exact equality case have distinct decisions',()=>{
  const view=study({...PULSE_DEFAULT,width:0,mv:24000})
  assert.equal(view.chosen.joint.limit,null)
  assert.equal(view.tight,1)
  assert(view.chosen.joint.proved)
  const budget=pulseBudget(50,0,null)
  assert.equal(pulseLimit(1000000,budget),0)
  assert(!pulsePass(1000000,budget,1))
  assert.equal(pulseLast(1000000,50,0,0),null)
})
test('the upper charge and stored energy are monotone throughout 8193 clock settings',()=>{
  let prev=pulseBudget(67,25,0),crossed=0
  for(let k=1;k<=8192;k++){
    const x=pulseBudget(67,25,k)
    assert(x.charge>=prev.charge&&x.charge<=x.ca)
    assert(x.n*prev.den>=prev.n*x.den)
    if(x.low!==prev.low)crossed++
    prev=x
  }
  assert.equal(crossed,1)
})
test('the ten held and full fits can change the active mechanical constraint',()=>{
  const x=study('thin')
  assert.equal(x.last,983)
  assert.deepEqual(x.chosen.joint.limiting,[5])
  assert.equal(study('stress').last,1556)
  assert.deepEqual(base.points[49].joint.limiting,[1])
})
test('a changed archived tangent or lower energy cannot authorize a pulse',()=>{
  for(const k of [0,1,2,3]){
    const saved=structuredClone(families[11])
    saved.rows[66][3][k]++
    assert.throws(()=>pulseStudy(refit,[saved],PULSE_DEFAULT))
  }
})
test('the bracket requires a supported slope, barrier and positive effective tension',()=>{
  const ref=base.checked[0].ref
  assert.throws(()=>pulseBracket(ref,50,3999999))
  assert.throws(()=>pulseBracket(ref,0,4000000))
  assert.throws(()=>pulseBracket({...ref,model:'stress',stressMpa:.000000001},50,4000000))
})
test('invalid controls never become zero-width or indefinite pulses',()=>{
  for(const p of [{mv:24001},{pct:0},{shuntPct:201},{width:null},{width:8193},{lengthUm:241},{width:1.1},{extra:1}])
    assert.throws(()=>pulseSettings({...PULSE_DEFAULT,...p}))
  assert.throws(()=>pulsePass(1,pulseBudget(1,0,0),-1))
  assert.throws(()=>pulseLimit(0,pulseBudget(1,0,0)))
})
test('the JSON record uses reduced exact fractions, integer brackets and a boolean verdict',()=>{
  const r=JSON.parse(pulseRecord(base))
  assert.equal(r.format,'PullInLab-pulse/1')
  assert.equal(r.brackets.length,10)
  assert(r.proved===true)
  assert(r.factor.every(s=>/^\d+$/.test(s)))
  const b=base.chosen.budget
  assert.equal(BigInt(r.factor[0])*b.den,BigInt(r.factor[1])*b.n)
})
test('CSV keeps the zero-width limit blank and the last tick explicit',()=>{
  assert.equal(pulseCsv(base).trim().split('\n').length,80)
  const lines=pulseTimingCsv(base).trim().split('\n')
  assert(lines.every(line=>line.split(',').length===12))
  assert.equal(lines[1].split(',')[10],'')
  assert.equal(lines.find(s=>s.split(',')[5]==='1025').split(',')[11],'0')
})
test('the CLI matches the three exports and rejects malformed or ambiguous commands',()=>{
  assert.equal(run('--csv'),pulseCsv(base))
  assert.equal(run('--csv','--timing'),pulseTimingCsv(base))
  assert.equal(run('--record'),pulseRecord(base))
  for(const args of [['--timing'],['--width','-1'],['--width','00'],['--case','toString'],['--csv','--record'],['--mv','24001']])
    assert.equal(spawnSync(process.execPath,[cli,...args]).status,2)
})
test('project revision 36 remembers normalized duration and shunt capacitance',()=>{
  const d=lessonInputs(),old=blankProject(d,'en',FOLD_FORMAT)
  assert.deepEqual(revisionFields(PULSE_FORMAT),[...revisionFields(FOLD_FORMAT),'pulse'])
  assert.deepEqual(projectSetup(old,d.paired),old)
  assert.throws(()=>projectSetup({...old,pulse:PULSE_DEFAULT},d.paired))
  const setup={...old,section:'pulseLab',format:PULSE_FORMAT,pulse:PULSE_EXAMPLES.thin}
  assert.deepEqual(projectSetup(setup,d.paired),setup)
  assert.throws(()=>projectSetup({...setup,pulse:{...PULSE_DEFAULT,width:null}},d.paired))
})

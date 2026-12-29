import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {readFileSync} from 'node:fs'
import {flexInputs} from '../src/flex-study.mjs'
import {STOP} from '../src/lab.mjs'
import {RING_EXAMPLES,RING_DEFAULT,RING_STEPS,RING_PERIODS,ringStudy,ringBasis,ringRun,ringProfile,ringSettings,ringReferences,ringCsv,ringShapeCsv} from '../src/ring.mjs'
import {ringCheckpoints} from '../motion/audit.mjs'
import {projectSetup,revisionFields,SPECTRUM_FORMAT,RING_FORMAT} from '../src/project.mjs'
import {lessonInputs,blankProject} from '../tools/lessons.mjs'

const read=name=>JSON.parse(readFileSync(new URL('../validation/'+name+'-reference.json',import.meta.url)))
const data=flexInputs(read('beam'),read('flex'))
const base=ringStudy(data)
const study=key=>ringStudy(data,RING_EXAMPLES[key],base)
const near=(x,y,t=1e-10)=>assert(Math.abs(x-y)<=t,x+' vs '+y)
const cli=fileURLToPath(new URL('../tools/ring.mjs',import.meta.url))
const run=(...args)=>execFileSync(process.execPath,[cli,...args],{encoding:'utf8'})

test('modal reduction retains normalized mass, symmetric slopes and clamped shapes',()=>{
  const {nodes,slope,profile,mu,center}=base.basis
  for(let i=0;i<mu.length;i++){
    if(i)assert(mu[i]>mu[i-1])
    near(profile[0][i],0)
    near(profile[64][i],center[i])
    for(let j=0;j<mu.length;j++){
      near(slope[i][j],slope[j][i])
      near(nodes.reduce((s,row)=>s+row.weight*row.p[i]*row.p[j],0),Number(i===j))
    }
  }
})

test('stationary zero input keeps every modal coordinate, energy and charge change zero',()=>{
  const out=ringRun(base.basis,0,25)
  assert.equal(out.hit,null)
  assert.equal(out.rows.length,RING_STEPS*RING_PERIODS+1)
  for(const r of out.rows){
    assert(r.x.every(x=>x===0)&&r.v.every(v=>v===0))
    assert(r.loss===0&&r.balance===0&&r.cap===1)
  }
})

test('terminal event uses a shortened energy-consistent step at 80 percent travel',()=>{
  const {many,one}=base
  assert.equal(one.hit,null)
  assert.equal(many.rows.length,1061)
  assert(many.rows.slice(0,-1).every((r,i)=>r.u<STOP&&r.cycles===i/RING_STEPS))
  assert(many.hit>1059/RING_STEPS&&many.hit<1060/RING_STEPS)
  assert.equal(many.rows.at(-1).cycles,many.hit)
  near(many.rows.at(-1).u,STOP,3e-14)
  assert(many.error<1e-11)
  assert(many.iterations<6)
})

test('the lossless discrete gradient preserves total energy through four cycles',()=>{
  const x=study('lossless')
  for(const o of [x.one,x.many]){
    assert.equal(o.hit,null)
    assert(o.rows.every(r=>r.loss===0))
    assert(o.error<2e-11)
    assert(o.rows.some(r=>r.stretch>.1))
  }
})

test('mass-proportional loss is the accumulated square of average velocity',()=>{
  const {settings,basis,many}=study('damped')
  let loss=0
  for(let j=1;j<many.rows.length;j++){
    const a=many.rows[j-1],b=many.rows[j]
    const h=(b.cycles-a.cycles)*2*Math.PI
    for(const [i,v] of b.v.entries()){
      const average=(v+a.v[i])/2
      near(b.x[i]-a.x[i],h*average,1e-14)
      loss+=2*settings.dampingMilli/1000*basis.mu[0]*h*average**2
    }
    assert(b.loss>=a.loss)
    near(b.loss,loss,2e-14)
  }
  near(loss,0.5346642916318587)
})

test('zero stretching leaves the full capacitance integral and symmetric profile intact',()=>{
  const {many,shape,current}=study('tension')
  assert(many.rows.every(r=>r.stretch===0))
  assert.notEqual(current.cap,1/(1-current.u))
  assert.equal(shape.length,129)
  for(const [i,p] of shape.entries()){
    near(p.q,shape.at(-1-i).q)
    near(p.velocity,shape.at(-1-i).velocity)
  }
  near(shape[64].q,current.u)
  near(shape[64].velocity,current.velocity)
  near(shape[128].q,0)
})

test('near the threshold, retaining six even modes changes the four-mode decision',()=>{
  const x=study('four'),y=study('six')
  assert.equal(x.many.hit,null)
  assert.equal(x.many.peak,896)
  near(x.many.rows[x.many.peak].u,.6609643667328522)
  near(y.many.hit,1.2450075202,1e-9)
  const checkpoints=ringCheckpoints()
  for(const [s,n] of [[x,4],[base,2]]){
    const refs=ringReferences(checkpoints,s.settings)
    assert.deepEqual(refs.map(r=>r.count),[1,2,3,4,6,8,12,16])
    assert(refs.every(r=>(r.hit===null)===(r.count<=n)))
  }
  assert.deepEqual(ringReferences(checkpoints,{...base.settings,voltagePermille:926}),[])
})

test('step refinement reduces timing error against the independent analytic mode solution',()=>{
  const ref=ringReferences(ringCheckpoints(),base.settings).find(r=>r.count===4)
  const errors=[512,1024,2048].map(n=>Math.abs(ringRun(base.basis,925,25,n).hit-ref.hit))
  assert(errors[0]>3.5*errors[1]&&errors[1]>3.5*errors[2])
  assert(errors[2]<2e-6)
})

test('history cursor reuses trajectories and clamps at the stop without creating later samples',()=>{
  const s=study('early')
  assert.equal(s.one,base.one)
  assert.equal(s.many,base.many)
  assert.equal(s.index,512)
  near(s.current.cap,1.5245351968)
  assert.deepEqual(s.shape,ringProfile(s.basis,s.many.rows[512]))
  const last=ringStudy(data,{...RING_DEFAULT,tick:4096},s)
  assert.equal(last.current,base.current)
  const next=ringStudy(data,{...RING_DEFAULT,count:3},base)
  assert.equal(next.one,base.one)
  assert.notEqual(next.many,base.many)
  const changed=ringStudy(data,{...RING_DEFAULT,dampingMilli:0},base)
  assert.notEqual(changed.one,base.one)
  assert.notEqual(changed.many,base.many)
})

test('an old cache cannot substitute for changed or missing materials',()=>{
  assert.throws(()=>ringStudy([],RING_DEFAULT,base))
  for(const key of ['youngGpa','stressMpa']){
    const changed=data.map(r=>({...r,[key]:r[key]*1.1}))
    const x=ringStudy(changed,RING_DEFAULT,base)
    assert.notEqual(x.basis.fold.voltage,base.basis.fold.voltage)
    assert.notEqual(x.one,base.one)
    assert.notEqual(x.many,base.many)
  }
})

test('unknown fields, types and out-of-range time or basis settings fail closed',()=>{
  for(const patch of [{model:'Stretch'},{lengthUm:225},{lengthUm:310},{count:1},{count:5},
    {count:'6'},{tick:4097},{tick:-1},{tick:1.2},{dampingMilli:201},{voltagePermille:1101},{cycles:1}])
    assert.throws(()=>ringSettings({...RING_DEFAULT,...patch}))
  assert.throws(()=>ringSettings(Object.create(RING_DEFAULT)))
  assert.throws(()=>ringBasis(data,'stretch',250,6,4))
  assert.throws(()=>ringRun(base.basis,960,25,100))
  assert.throws(()=>ringRun(base.basis,960,-1))
})

test('motion and shape CSV files identify the terminal step and the selected time',()=>{
  const rows=ringCsv(base).trim().split('\n').slice(1).map(line=>line.split(','))
  assert.equal(rows.length,base.one.rows.length+base.many.rows.length)
  assert(rows.every(r=>r.length===16))
  assert.equal(rows.filter(r=>r.at(-1)==='1').length,1)
  assert.equal(Number(rows.at(-1)[5]),base.many.hit)
  const profile=ringShapeCsv(study('early')).trim().split('\n').slice(1)
  assert.equal(profile.length,129)
  assert(profile.every(row=>row.split(',')[5]==='0.5'))
})

test('CLI matches both data exports and reports the exact independent checks',()=>{
  assert.equal(run('--csv','--shape','--tick','512'),ringShapeCsv(study('early')))
  assert.equal(run('--csv','--case','damped'),ringCsv(study('damped')))
  const r=JSON.parse(run('--voltagePermille','924','--count','6'))
  near(r.many.hit,1.24500752,1e-8)
  assert.equal(r.independent.length,8)
  for(const args of [['--case','__proto__'],['--tick','01'],['--shape'],['--count','1.0'],['--dampingMilli','201']])
    assert.equal(spawnSync(process.execPath,[cli,...args]).status,2)
})

test('project revision 31 preserves previous projects and validates the transient cursor',()=>{
  const d=lessonInputs(),old=blankProject(d,'en',SPECTRUM_FORMAT)
  assert.deepEqual(revisionFields(RING_FORMAT),[...revisionFields(SPECTRUM_FORMAT),'ring'])
  assert.deepEqual(projectSetup(old,d.paired),old)
  assert.throws(()=>projectSetup({...old,ring:RING_DEFAULT},d.paired))
  const setup={...old,section:'ringLab',format:RING_FORMAT,ring:RING_EXAMPLES.early}
  assert.deepEqual(projectSetup(setup,d.paired),setup)
  assert.throws(()=>projectSetup({...setup,ring:{...RING_DEFAULT,tick:4097}},d.paired))
})

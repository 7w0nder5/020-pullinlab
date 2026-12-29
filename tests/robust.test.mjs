import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {fileURLToPath} from 'node:url'
import {robustFamily,robustAt,robustStudy,robustHull,robustMaterials,robustSettings,robustCsv,robustFitCsv,ROBUST_DEFAULT,ROBUST_EXAMPLES} from '../src/robust.mjs'
import {projectSetup,revisionFields,ROBUST_FORMAT,BARRIER_FORMAT} from '../src/project.mjs'
import {lessonInputs,blankProject} from '../tools/lessons.mjs'

const bytes=name=>readFileSync(new URL('../'+name,import.meta.url))
const refit=JSON.parse(bytes('validation/refit.json'))
const records=JSON.parse(gunzipSync(bytes('robust/fits.gz'))).families
const study=key=>robustStudy(refit,records,ROBUST_EXAMPLES[key])
const base=study('paired')
const cli=fileURLToPath(new URL('../tools/robust.mjs',import.meta.url))
const run=(...args)=>execFileSync(process.execPath,[cli,...args],{encoding:'utf8'})

test('the artificial corner combines minima from distinct held lengths',()=>{
  for(const model of ['stretch','stress']){
    const {fits,lowE,lowS}=robustMaterials(refit,model,240)
    assert.equal(fits[lowE].omit,240)
    assert.equal(fits[lowS].omit,220)
    const corner=fits.at(-1)
    assert.equal(corner.youngGpa,fits[lowE].youngGpa)
    assert.equal(corner.stressMpa,fits[lowS].stressMpa)
    assert(fits.slice(0,10).every(r=>r.youngGpa>corner.youngGpa||r.stressMpa>corner.stressMpa))
  }
})
test('each fit lies in the exact hull and the lower rectangle corner falls outside it',()=>{
  for(const model of ['stretch','stress']){
    const {fits,hull}=robustMaterials(refit,model,240)
    assert.deepEqual(hull,[3,5,1,6,7,2])
    const inside=r=>hull.every((i,j)=>{
      const a=fits[i],b=fits[hull[(j+1)%hull.length]]
      return (b.youngGpa-a.youngGpa)*(r.stressMpa-a.stressMpa)>=(b.stressMpa-a.stressMpa)*(r.youngGpa-a.youngGpa)
    })
    assert(fits.slice(0,10).every(inside))
    assert(!inside(fits[10]))
  }
})
test('hull construction keeps extreme points but discards a collinear midpoint',()=>{
  const points=[[1,1],[2,2],[3,3],[1,3],[1.5,2]].map(([youngGpa,stressMpa])=>({youngGpa,stressMpa}))
  assert.deepEqual(robustHull(points),[0,2,3])
  assert.throws(()=>robustHull([{youngGpa:0,stressMpa:1}]))
})
test('the shared 67 percent barrier passes on ten fits but fails at their lower corner',()=>{
  assert.equal(base.test.point.full,9978)
  assert.equal(base.test.point.paired,9957)
  assert.equal(base.test.point.corner,9641)
  assert.equal(base.tight,67)
  assert(base.test.full&&base.test.paired&&!base.test.corner)
  assert.equal(base.test.witnesses.filter(w=>w.result.proved).length,10)
  assert.equal(study('corner').selected.result.proved,false)
})
test('a single millivolt changes the hull verdict while the full fit still passes',()=>{
  const x=study('next')
  assert(x.test.full&&!x.test.paired&&x.tight===null)
  assert.deepEqual(x.test.witnesses.slice(0,-1).filter(w=>!w.result.proved).map(w=>w.ref.omit),[240])
})
test('changing travel can switch the limiting fit and produce ties',()=>{
  assert.deepEqual(study('paired').test.point.limiting,[3])
  assert.deepEqual(study('shift').test.point.limiting,[1])
  assert.deepEqual(study('middle').test.point.limiting,[5])
  assert.deepEqual(study('tie').test.point.limiting,[1,5])
})
test('the corrected 250 µm fit is independently checked on both sides of its 45 percent cutoff',()=>{
  const f=robustFamily(refit,records,'stress',250)
  assert.equal(f.points[44].limits[1],8907)
  assert(robustAt(f,45,8907).witnesses[1].result.proved)
  assert(!robustAt(f,45,8908).witnesses[1].result.proved)
})
test('a fit entry with a damaged limit cannot authorize the selected voltage',()=>{
  const f=structuredClone(base.family)
  f.points[66].limits[3]=9958
  assert.throws(()=>robustAt(f,67,9958),/Inconsistent/)
  const g=structuredClone(base.family)
  g.weights[3][66][0]=0
  assert.throws(()=>robustAt(g,67,9957),/Inconsistent/)
})
test('every grid comparison places the paired threshold between the two other limits',()=>{
  for(const r of records){
    const f=robustFamily(refit,records,r.model,r.lengthUm)
    assert(f.points.every(p=>p.corner<=p.paired&&p.paired<=p.full))
    assert(f.points.every(p=>p.limiting.some(id=>f.hull.includes(id))))
    assert(f.peaks.paired.paired<=f.peaks.full.full)
  }
})
test('only complete refits and supported data ranges are accepted',()=>{
  const corrupt=structuredClone(refit)
  corrupt.studies.find(s=>s.model==='stress'&&s.order===12).held.reverse()
  assert.throws(()=>robustMaterials(corrupt,'stress',240))
  assert.throws(()=>robustFamily(refit,[],'stress',240))
  assert.throws(()=>robustAt(base.family,80,1))
  assert.throws(()=>robustAt(base.family,10,-1))
  for(const patch of [{model:'STRESS'},{lengthUm:275},{pct:0},{pct:80},{mv:9957.5},{mv:'9957'},
    {fit:11},{fit:-1},{fit:null},{box:true}])
    assert.throws(()=>robustSettings({...ROBUST_DEFAULT,...patch}))
  assert.throws(()=>robustSettings(Object.create(ROBUST_DEFAULT)))
})
test('material CSV exports all coefficients and exact margins including a synthetic corner',()=>{
  const rows=robustFitCsv(base).trim().split('\n').slice(1).map(r=>r.split(','))
  assert.equal(rows.length,11)
  assert(rows.every(r=>r.length===19&&r.slice(-3).every(x=>/^-?\d+\/\d+$/.test(x))))
  assert.equal(rows[0][5],'full')
  assert.equal(rows[3][6],'240')
  assert.equal(rows[10][5],'lower_corner')
  assert.equal(rows[10][11],'0')
  const table=robustCsv(base).trim().split('\n')
  assert.equal(table.length,80)
  assert(table.every(r=>r.split(',').length===18))
})
test('CLI reproduces both exports and rejects shorthand, types and unknown setup keys',()=>{
  assert.equal(run('--csv','--materials'),robustFitCsv(base))
  assert.equal(run('--csv','--case','long'),robustCsv(study('long')))
  assert.deepEqual(JSON.parse(run('--case','tie')).comparison.limiting,[1,5])
  for(const args of [['--case','toString'],['--pct','67.0'],['--fit','03'],['--materials'],['--mv','12001']])
    assert.equal(spawnSync(process.execPath,[cli,...args]).status,2)
})
test('project revision 33 retains the beam bound and selected material pair',()=>{
  const d=lessonInputs(),old=blankProject(d,'en',BARRIER_FORMAT)
  assert.deepEqual(revisionFields(ROBUST_FORMAT),[...revisionFields(BARRIER_FORMAT),'robust'])
  assert.deepEqual(projectSetup(old,d.paired),old)
  assert.throws(()=>projectSetup({...old,robust:ROBUST_DEFAULT},d.paired))
  const setup={...old,section:'robustLab',format:ROBUST_FORMAT,robust:ROBUST_EXAMPLES.middle}
  assert.deepEqual(projectSetup(setup,d.paired),setup)
  assert.throws(()=>projectSetup({...setup,robust:{...ROBUST_DEFAULT,fit:12}},d.paired))
})

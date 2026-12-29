import {lessonInputs,blankProject} from '../tools/lessons.mjs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {readFileSync} from 'node:fs'
import {flexBasisData,flexAt} from '../src/flex.mjs'
import {flexInputs} from '../src/flex-study.mjs'
import {spectrumMatrices,spectrumModes,spectrumFamily,spectrumShape,spectrumReadout,spectrumStudy,spectrumCsv,spectrumShapeCsv,spectrumSettings,SPECTRUM_EXAMPLES,SPECTRUM_DEFAULT,SPECTRUM_LEVELS} from '../src/spectrum.mjs'
import {projectSetup,revisionFields,ENDURANCE_FORMAT,SPECTRUM_FORMAT} from '../src/project.mjs'

const file=name=>JSON.parse(readFileSync(new URL('../validation/'+name+'-reference.json',import.meta.url)))
const data=flexInputs(file('beam'),file('flex'))
const family=spectrumFamily(data,'stretch',240)
const view=key=>spectrumStudy(data,SPECTRUM_EXAMPLES[key],family)
const near=(a,b,tol=1e-10)=>assert(Math.abs(a-b)<=tol,a+' vs '+b)
const dot=(x,y)=>x.reduce((s,b,j)=>s+b*y[j],0)
const form=(u,m,v)=>u.reduce((s,x,i)=>s+x*dot(m[i],v),0)
const cli=fileURLToPath(new URL('../tools/spectrum.mjs',import.meta.url))
const run=(...args)=>execFileSync(process.execPath,[cli,...args],{encoding:'utf8'})

test('symmetric and antisymmetric vibrations are mass orthogonal and diagonalize the tangent',()=>{
  const basis=flexBasisData(12)
  for(const {point,modes} of family.points){
    for(const odd of [true,false]){
      const {m,t}=spectrumMatrices(basis,family.params,point,odd)
      const [a,b]=modes.filter(r=>r.odd===odd)
      near(form(a.v,m,a.v),1)
      near(form(b.v,m,b.v),1)
      near(form(a.v,m,b.v),0)
      near(form(a.v,t,b.v),0)
      near(form(a.v,t,a.v),a.mu)
      near(form(b.v,t,b.v),b.mu)
    }
  }
})

test('clamping, sign convention and reflection symmetry hold even at the neutral point',()=>{
  for(const r of [family.points[0],family.points.at(-2),family.points.at(-1)]){
    for(const m of r.modes){
      const profile=spectrumShape(r.point,m)
      near(profile[0].shape,0)
      near(profile.at(-1).shape,0)
      assert(profile[1].shape>0)
      for(const [k,p] of profile.entries()){
        const other=profile.at(-1-k)
        near(p.shape,(m.odd?-1:1)*other.shape)
        near(p.displacement,other.displacement)
      }
    }
  }
})

test('unloaded roots agree with the closed clamped-beam characteristic equation',()=>{
  const basis=flexBasisData(12)
  const params={beta:0,gamma:0,volts:1}
  const point=flexAt(basis,params,0)
  for(const odd of [false,true]){
    const modes=spectrumModes(basis,params,point,odd)
    for(let j=0;j<2;j++){
      const root=(204.8*modes[j].mu)**.25
      const interval=2*j+Number(odd)+1
      assert(root>interval*Math.PI&&root<(interval+1)*Math.PI)
      near(Math.cos(root),1/Math.cosh(root),1e-11)
    }
  }
})

test('the first mass-normalized eigenfunction is tangent to the equilibrium branch at the fold',()=>{
  const {point,modes}=family.points.at(-1)
  const {m}=spectrumMatrices(flexBasisData(12),family.params,point,false)
  const mass=Math.sqrt(form(point.z,m,point.z))
  for(const [j,v] of point.z.entries())near(v/mass,modes[0].v[j])
  assert.equal(modes[0].ratio,0)
  assert(modes.slice(1).every(m=>m.ratio>2))
})

test('the fold expansion predicts both coefficient and exponent without a fitted line',()=>{
  assert.equal(family.points.length,25)
  assert.equal(family.points[0].modes[0].ratio,1)
  assert.equal(family.points[0].exponent,null)
  assert.equal(family.points.at(-1).exponent,null)
  assert.equal(family.points.at(-1).estimate,0)
  let err=1
  for(const p of family.points.slice(-5,-1)){
    const next=Math.abs(p.estimate/p.modes[0].ratio-1)
    assert(next<err)
    err=next
  }
  assert(err<2e-5)
  near(family.points.at(-2).exponent,.25,2e-5)
})

test('the split readout agrees with separate composite Simpson integrals',()=>{
  const {point,modes}=family.points[20]
  for(const m of modes){
    const grid=spectrumShape(point,m,2001).map(r=>r.sensitivity)
    function area(i,k){
      let sum=0
      for(let j=i;j<k;j+=2)sum+=grid[j]+4*grid[j+1]+grid[j+2]
      return sum/6000
    }
    for(const split of [0,22,49,50,51,83,100]){
      const g=spectrumReadout(point,m,split)
      const i=20*split
      near(g.left,area(0,i),5e-10)
      near(g.right,area(i,2000),5e-10)
      near(g.slope,2*grid[i])
    }
  }
})

test('mirror splits reject symmetric leakage with opposite signs',()=>{
  for(const mode of family.points[20].modes){
    for(const pct of [0,1,27,45,50]){
      const a=spectrumReadout(family.points[20].point,mode,pct)
      const b=spectrumReadout(family.points[20].point,mode,100-pct)
      near(a.sum,b.sum)
      near(a.difference,(mode.odd?1:-1)*b.difference)
      near(a.slope,(mode.odd?-1:1)*b.slope)
      if(mode.odd)assert.equal(a.sum,0)
      else if(pct===50)assert.equal(a.difference,0)
    }
  }
})

test('cache invalidation checks both material parameters and the reference row',()=>{
  assert.equal(view('offset').family,family)
  assert.throws(()=>spectrumStudy([],SPECTRUM_DEFAULT,family),/Missing spectrum material/)
  for(const key of ['youngGpa','stressMpa']){
    const inputs=data.map(r=>({...r,[key]:1.1*r[key]}))
    const a=spectrumStudy(inputs,SPECTRUM_DEFAULT,family)
    assert.notEqual(a.family,family)
    assert.notEqual(a.family.fold.voltage,family.fold.voltage)
    assert.equal(a.family.fold.voltage,spectrumStudy(inputs).family.fold.voltage)
  }
})

test('all discrete levels and split endpoints are valid while malformed settings fail',()=>{
  for(const level of SPECTRUM_LEVELS)for(const splitPct of [0,50,100]){
    const settings={...SPECTRUM_DEFAULT,level,splitPct}
    assert.deepEqual(spectrumSettings(settings),settings)
  }
  for(const patch of [{model:'Stretch'},{lengthUm:'240'},{lengthUm:245},{level:99998},{level:'0'},
    {mode:0},{mode:5},{mode:1.5},{splitPct:101},{splitPct:-1},{splitPct:NaN},{extra:0}])
    assert.throws(()=>spectrumSettings({...SPECTRUM_DEFAULT,...patch}))
  assert.throws(()=>spectrumSettings(Object.create(SPECTRUM_DEFAULT)))
  assert.throws(()=>spectrumReadout({},null,50.5))
  assert.throws(()=>spectrumShape({},null,2002))
  assert.throws(()=>spectrumFamily(data,'stress',220,7))
})

test('all four modes share the same voltage and first-mode asymptote in the CSV',()=>{
  const rows=spectrumCsv(view('even')).trim().split('\n').map(line=>line.split(','))
  assert.equal(rows.length,101)
  assert(rows.every(r=>r.length===17))
  assert.equal(rows[1][16],'')
  assert.equal(rows[97][16],'')
  assert.equal(rows[97][9],'0')
  for(let j=1;j<101;j+=4){
    const group=rows.slice(j,j+4)
    assert.deepEqual(group.map(r=>r[8]),['even','odd','even','odd'])
    for(const k of [2,5,6,15,16])assert.equal(new Set(group.map(r=>r[k])).size,1)
  }
  const shapes=spectrumShapeCsv(view('odd')).trim().split('\n')
  assert.equal(shapes.length,130)
  assert(shapes.every(r=>r.split(',').length===9))
})

test('CLI agrees with the lab and reports invalid overrides',()=>{
  assert.equal(run('--csv'),spectrumCsv(view('odd')))
  assert.equal(run('--csv','--case','offset','--shape'),spectrumShapeCsv(view('offset')))
  const sample=JSON.parse(run('--lengthUm','300','--mode','4','--model','stress','--level','50000','--splitPct','25'))
  near(sample.selected,5.593304507746133)
  for(const args of [['--case','constructor'],['--level','099000'],['--shape'],['--splitPct','50.5'],['--mode','9']])
    assert.equal(spawnSync(process.execPath,[cli,...args]).status,2)
})

test('project revision 30 adds exactly the spectrum state to revision 29',()=>{
  const d=lessonInputs(),old=blankProject(d,'en',ENDURANCE_FORMAT)
  assert.deepEqual(revisionFields(SPECTRUM_FORMAT),[...revisionFields(ENDURANCE_FORMAT),'spectrum'])
  assert.deepEqual(projectSetup(old,d.paired),old)
  assert.throws(()=>projectSetup({...old,spectrum:SPECTRUM_DEFAULT},d.paired))
  const setup={...old,section:'spectrumLab',format:SPECTRUM_FORMAT,spectrum:SPECTRUM_EXAMPLES.limit}
  assert.deepEqual(projectSetup(setup,d.paired),setup)
  assert.throws(()=>projectSetup({...setup,spectrum:{...SPECTRUM_DEFAULT,mode:5}},d.paired))
})

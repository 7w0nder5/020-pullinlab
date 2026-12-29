import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {gunzipSync} from 'node:zlib'
import {beamGroups} from '../src/beam.mjs'
import {flexBasisData} from '../src/flex.mjs'
import {FLEX_ORDERS} from '../src/flex-study.mjs'
import {refitSettings,refitUnit,refitStudy,refitCsv,REFIT_DEFAULT} from '../src/refit.mjs'
import {planSolve,planSettings,planTransfer,planEvaluate,planCsv,PLAN_DEFAULT} from '../src/allocation.mjs'

const read=p=>JSON.parse(readFileSync(new URL('../'+p,import.meta.url)))
const data=read('data/processed/beam-2012.json')
const {studies,scenarios}=read('validation/refit.json')
const direct=read('validation/refit-reference.json')
const independent=read('validation/allocation-reference.json')
const original=read('validation/beam-reference.json')
const groups=beamGroups(data)
const near=(x,y,eps=1e-8)=>assert.ok(Math.abs(x-y)<eps,x+' versus '+y)
const cli=(...args)=>execFileSync(process.execPath,[fileURLToPath(new URL('../tools/refit.mjs',import.meta.url)),...args],
  {encoding:'utf8',stdio:['ignore','pipe','pipe']})

test('the one-term fit recovers the original model using an independent optimizer',()=>{
  for(const r of studies.filter(s=>s.order===1)){
    const m=original.models.find(m=>m.model===r.model)
    near(r.rmse,m.rmse)
    near(r.full.youngGpa,m.full.youngGpa,1e-5)
    for(let i=0;i<9;i++)near(r.held[i].prediction,m.held[i].prediction,1e-7)
  }
})
test('the neutral-mode derivative of fold voltage matches centered differences',()=>{
  for(const order of [1,4,12])for(const model of ['stress','stretch']){
    const basis=flexBasisData(order)
    for(const length of [220,260,300])for(const b of [.03,.5,1.8,3.5]){
      const h=.00001
      const f=x=>refitUnit(basis,model,length,x)
      near(f(b).derivative,(f(b+h).voltage-f(b-h).voltage)/(2*h),1e-8)
    }
  }
})
test('both fitted material parameters and held predictions agree with direct collocation',()=>{
  for(const output of direct.rows){
    const r=studies.find(t=>t.order===12&&t.model===output.model)
    near(r.rmse,output.rmse,1e-8)
    for(const fit of output.fits){
      const selected=fit.omit<0?r.full:r.held[fit.omit]
      near(selected.youngGpa,fit.youngGpa,5e-5)
      near(selected.stressMpa,fit.stressMpa,1e-6)
      near(selected.condition,fit.condition,2e-5)
      if(fit.omit<0)fit.prediction.forEach((v,j)=>near(v,selected.prediction[j],1e-7))
      else{
        near(selected.prediction,fit.prediction[0],1e-7)
        near(selected.u,fit.midpoint[0],1e-7)
      }
    }
  }
})
test('replacing all five held observations cannot alter their own calibration',()=>{
  const modified=structuredClone(data)
  modified.groups[2].centivolts.fill(1700)
  const a=refitStudy(data,'stress',3),b=refitStudy(modified,'stress',3)
  for(const k of ['prediction','youngGpa','stressMpa','u','condition'])
    assert.equal(a.held[2][k],b.held[2][k])
  assert.notEqual(a.full.youngGpa,b.full.youngGpa)
})
test('all archived fits are interior stationary points over the tested ratio interval',()=>{
  assert.equal(studies.length,2*FLEX_ORDERS.length)
  for(const r of studies){
    assert.ok(Math.abs(r.full.gradient)<1e-10)
    assert.equal(r.held.length,9)
    const basis=flexBasisData(r.order)
    for(const [k,q] of [r.full,...r.held].entries()){
      assert.ok(q.b>0&&q.b<3.7&&q.condition>1)
      let scaleGradient=0,ratioGradient=0
      for(const [j,g] of groups.entries())if(j!==k-1){
        const {voltage,derivative}=refitUnit(basis,r.model,g.lengthUm,q.b)
        const diff=voltage*Math.sqrt(q.youngGpa)-g.mean
        scaleGradient+=voltage*diff
        ratioGradient+=derivative*diff
      }
      near(scaleGradient,0,1e-9)
      near(ratioGradient,0,1e-9)
    }
    assert.ok(r.held.every(g=>Math.abs(g.error)<.4))
  }
})
test('the two material columns obey scaling and independent finite differences',()=>{
  assert.equal(scenarios.length,20)
  for(const [k,r] of scenarios.entries()){
    const study=studies.find(s=>s.order===12&&s.model===r.model)
    for(const [i,row] of r.jacobian.entries()){
      row.forEach((v,j)=>near(v,independent.scenarios[k][i][j],3e-6))
      if(r.omit===-1)near(row[0]+row[1],study.full.prediction[i]/2)
    }
  }
})
test('all 48,620 scores and every constrained optimum match the independent determinant calculation',()=>{
  const bytes=gunzipSync(readFileSync(new URL('../validation/allocation-scores.gz',import.meta.url)),{maxOutputLength:48620*8})
  let index=0
  for(const result of independent.results){
    const problem=planSolve(scenarios,groups,result.noise,x=>near(x,bytes.readDoubleLE(8*index++)))
    assert.equal(problem.sizes.reduce((a,b)=>a+b),24310)
    assert.deepEqual(problem.sizes,[0,9,288,2352,7056,8820,4704,1008,72,1])
    problem.maxima.forEach((d,i)=>near(d/result.maxima[i],1,2e-6))
    let last=1
    for(const [j,r] of problem.frontier.entries()){
      const expected=result.frontier[j]
      for(const k of ['counts','minimum','feasible','ties'])assert.deepEqual(r[k],expected[k])
      near(r.efficiency,expected.efficiency)
      assert.ok(r.efficiency<=last+1e-12)
      last=r.efficiency
      near(planEvaluate(problem,r.counts).efficiency,r.efficiency,1e-12)
    }
  }
  assert.equal(index,48620)
  assert.equal(bytes.length,8*index)
})
test('two endpoint allocations tie and single-length plans have zero information determinant',()=>{
  for(const noise of ['equal','observed']){
    const p=planSolve(scenarios,groups,noise)
    for(let i=0;i<9;i++){
      const c=Array(9).fill(0)
      c[i]=9
      assert.equal(planEvaluate(p,c).efficiency,0)
    }
    assert.equal(p.frontier[0].ties,2)
    for(const n of [4,5])near(planEvaluate(p,[n,0,0,0,0,0,0,0,9-n]).efficiency,1)
  }
})
test('a transfer conserves the budget and never mutates a saved plan',()=>{
  const c=[...PLAN_DEFAULT.counts]
  const next=planTransfer(c,0,8)
  assert.deepEqual(next,[0,1,1,1,1,1,1,1,2])
  assert.deepEqual(c,PLAN_DEFAULT.counts)
  assert.deepEqual(planTransfer(next,8,0),c)
  for(const pair of [[0,8],[2,2],[3,9],[3,-1],['1',0]])assert.throws(()=>planTransfer(next,...pair))
})
test('calibration and allocation inputs require complete exact records',()=>{
  for(const bad of [{model:'Stress'},{order:5},{lengthUm:299},{extra:1}])
    assert.throws(()=>refitSettings({...REFIT_DEFAULT,...bad}))
  for(const bad of [{minimum:1},{minimum:10},{minimum:'2'},{noise:'Equal'},{extra:1},{counts:Array(9)},
    {counts:[2,2,2,1,1,1]},{counts:[1,1,1,1,1,1,1,1,0]},{counts:[1,1,1,1,1,1,1,3,-1]}])
    assert.throws(()=>planSettings({...PLAN_DEFAULT,...bad}))
  assert.throws(()=>planSolve(scenarios,groups.map(g=>({...g,sd:0})),'observed'))
  assert.throws(()=>planSolve(scenarios.slice(1),groups,'equal'))
  assert.throws(()=>refitUnit(flexBasisData(1),'stretch',220,4))
})
test('CSV and command-line results preserve the complete comparison and custom allocation',()=>{
  assert.equal(cli('--csv'),refitCsv(studies))
  assert.equal(refitCsv(studies).trim().split('\r\n').length,127)
  const p=planSolve(scenarios,groups,'observed'),c=[0,1,1,1,1,1,1,1,2]
  assert.equal(cli('--plan','--noise','observed','--csv','--counts',c.join(',')),planCsv(p,c))
  assert.equal(planCsv(p,c).trim().split('\r\n').length,10)
  for(const args of [['--minimum','4'],['--plan','--model','stress'],['--counts','9'],['--plan','--counts','1,2'],
    ['--order','01'],['--csv','--model','stress']])assert.throws(()=>cli(...args))
})


import {readFileSync,writeFileSync} from 'node:fs'
import {parseArgs} from 'node:util'
import assert from 'node:assert/strict'
import {beamGroups} from '../src/beam.mjs'
import {refitCatalog,refitScenarios,refitCsv,refitSettings,REFIT_DEFAULT} from '../src/refit.mjs'
import {planSolve,planCsv,planEvaluate,planSettings,PLAN_DEFAULT} from '../src/allocation.mjs'

const {values}=parseArgs({options:{model:{type:'string'},lengthUm:{type:'string'},order:{type:'string'},
  counts:{type:'string'},minimum:{type:'string'},noise:{type:'string'},plan:{type:'boolean'},
  csv:{type:'boolean'},check:{type:'boolean'},write:{type:'boolean'}}})
const input=JSON.parse(readFileSync(new URL('../data/processed/beam-2012.json',import.meta.url)))
const path=new URL('../validation/refit.json',import.meta.url)
function integer(s){
  const n=Number(s)
  if(!Number.isInteger(n)||String(n)!==s)throw Error('Expected a decimal integer')
  return n
}
function compare(actual,expected){
  if(typeof expected==='number'){
    assert.ok(Number.isFinite(actual)&&Math.abs(actual-expected)<1e-8*(1+Math.abs(expected)))
  }else if(expected&&typeof expected==='object'){
    assert.equal(Array.isArray(actual),Array.isArray(expected))
    assert.deepEqual(Object.keys(actual),Object.keys(expected))
    for(const k of Object.keys(expected))compare(actual[k],expected[k])
  }else assert.equal(actual,expected)
}
if(values.check||values.write){
  if(Object.keys(values).length!==1)throw Error('Run --check or --write alone')
  const studies=refitCatalog(input),scenarios=refitScenarios(studies)
  if(values.write)writeFileSync(path,JSON.stringify({studies,scenarios},null,2)+'\n')
  else compare({studies,scenarios},JSON.parse(readFileSync(path)))
  console.log(studies.length,'studies',studies.length*9,'held predictions',scenarios.length,'sensitivity matrices')
}else{
  const {studies,scenarios}=JSON.parse(readFileSync(path))
  if(values.plan){
    if(['model','lengthUm','order'].some(k=>values[k]!==undefined))throw Error('Plan uses both 12-term models')
    const s=planSettings({noise:values.noise??PLAN_DEFAULT.noise,
      minimum:values.minimum===undefined?PLAN_DEFAULT.minimum:integer(values.minimum),
      counts:values.counts===undefined?PLAN_DEFAULT.counts:values.counts.split(',').map(integer)})
    const problem=planSolve(scenarios,beamGroups(input),s.noise)
    if(values.csv){
      if(values.minimum!==undefined)throw Error('Plan CSV contains all minima')
      process.stdout.write(planCsv(problem,s.counts))
    }else console.log(JSON.stringify({settings:s,current:planEvaluate(problem,s.counts),
      optimal:problem.frontier[s.minimum-2]},null,2))
  }else{
    if(['counts','noise','minimum'].some(k=>values[k]!==undefined))throw Error('Use --plan for allocation options')
    if(values.csv){
      if(Object.keys(values).length!==1)throw Error('Refit CSV contains all orders and models')
      process.stdout.write(refitCsv(studies))
    }else{
      const s=refitSettings({model:values.model??REFIT_DEFAULT.model,
        order:values.order===undefined?REFIT_DEFAULT.order:integer(values.order),
        lengthUm:values.lengthUm===undefined?REFIT_DEFAULT.lengthUm:integer(values.lengthUm)})
      const r=studies.find(t=>t.model===s.model&&t.order===s.order)
      console.log(JSON.stringify({settings:s,rmse:r.rmse,full:r.full,held:r.held.find(h=>h.lengthUm===s.lengthUm)},null,2))
    }
  }
}


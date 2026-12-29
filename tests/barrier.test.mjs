import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {flexInputs} from '../src/flex-study.mjs'
import {barrierSettings,barrierCheck,barrierFamily,barrierStudy,barrierCsv,barrierRecord,BARRIER_EXAMPLES,BARRIER_DEFAULT} from '../src/barrier.mjs'
import {projectSetup,revisionFields,BARRIER_FORMAT,RING_FORMAT} from '../src/project.mjs'
import {lessonInputs,blankProject} from '../tools/lessons.mjs'

const read=path=>JSON.parse(readFileSync(new URL('../'+path+'.json',import.meta.url)))
const data=flexInputs(read('validation/beam-reference'),read('validation/flex-reference'))
const families=read('barrier/bounds').families
const family=barrierFamily(data,families,'stretch',240)
const edge=barrierStudy(family)
const cli=fileURLToPath(new URL('../tools/barrier.mjs',import.meta.url))
const run=(...args)=>execFileSync(process.execPath,[cli,...args],{encoding:'utf8'})
const approx=fraction=>{
  const [n,d]=fraction.split('/').map(Number)
  return n/d
}
const near=(a,b,tol=1e-10)=>assert(Math.abs(a-b)<=tol,a+' vs '+b)

test('integer voltage boundary fails by exactly one mV without diagnosing a stop',()=>{
  assert.equal(edge.selected.limit,9708)
  assert.equal(edge.tight,68)
  assert.deepEqual(edge.result.checks,[true,true,true])
  const next=barrierStudy(family,BARRIER_EXAMPLES.next)
  assert.deepEqual(next.result.checks,[true,false,false])
  assert.equal(next.tight,null)
  assert.equal(next.result.proved,false)
  assert.equal(edge.maxima[1].limit-edge.maxima[0].limit,434)
})
test('the same clamp data prove tighter bounds at reduced voltage',()=>{
  const a=barrierStudy(family,BARRIER_EXAMPLES.low),b=barrierStudy(family,BARRIER_EXAMPLES.tight)
  assert.equal(a.tight,34)
  assert.equal(b.tight,58)
  const pass=barrierStudy(family,{...BARRIER_DEFAULT,mv:0,pct:1})
  assert.equal(pass.tight,1)
  assert(pass.result.proved)
  const miss=barrierStudy(family,{...BARRIER_EXAMPLES.low,pct:1})
  assert(!miss.result.proved&&miss.tight===34)
})
test('basic branch disables the endpoint weight and retains separate maxima',()=>{
  const plain=barrierStudy(family,BARRIER_EXAMPLES.plain)
  assert(plain.active.every(r=>r.values[1]===0))
  assert.equal(plain.result.exact.curvature,'0/1')
  assert.equal(plain.result.exact.margins[0],'96/1')
  assert.equal(plain.maxima[0].pct,67)
  assert.equal(plain.maxima[1].pct,68)
})
test('the finite positive series stays below the analytic weighted variation integral',()=>{
  for(const row of edge.active){
    const {exact}=barrierCheck(family.ref,row.pct,row.values,row.limit)
    const a=row.pct/100
    const exactIntegral=(Math.sqrt(a)-(1-a)*Math.atanh(Math.sqrt(a)))/a**1.5
    const j=approx(exact.j)
    assert(j<exactIntegral)
    assert(exactIntegral-j<3e-8)
  }
})
test('the rounded root bounds the integrated clamp kernel in the correct direction',()=>{
  const unit=10n**12n
  for(const r of edge.active){
    const {exact}=barrierCheck(family.ref,r.pct,r.values,r.limit)
    const [a,b]=exact.upper.split('/').map(BigInt)
    const [n,d]=exact.C.split('/').map(BigInt)
    const top=192n*n*unit**2n
    const h=a*unit/b
    assert(h*h*d>=top&&(h-1n)**2n*d<top)
    const [c,,l]=r.values.map(x=>x/1e6)
    const K=t=>(l-t)**4/(12*l*l)+c*(l-t)**3/(3*l*l)
    let sum=0
    for(let i=0;i<100;i+=2)sum+=K(l*i/100)**2+4*K(l*(i+1)/100)**2+K(l*(i+2)/100)**2
    near(2*l*sum/300,approx(exact.C),1e-11)
  }
})
test('SI units and the polynomial lower bound agree on a test point',()=>{
  const a=.68,exact=edge.result.exact
  const {stressMpa,youngGpa}=family.ref
  const p=12*stressMpa*1e6*(240e-6)**2/(youngGpa*1e9*(530e-9)**2)
  const gamma=6*(1930/530)**2
  const drive=6*8.8541878128e-12*9.708**2*(240e-6)**4/(youngGpa*1e9*(530e-9)**3*(1930e-9)**3)
  const L=drive/(a*(1-a))
  near(approx(exact.L),L)
  const [c,d,l,t]=edge.selected.values.map(x=>x/1e6)
  const first=96-L*d*approx(exact.upper)
  const second=(p+gamma*a*a*t)/2-L*c*c
  const offset=-gamma*a*a*t*t/4-L*(1-4*c*approx(exact.j)-4*d*l/3+2*d*d*l/5)
  near(edge.result.margins[0],first)
  near(edge.result.margins[1],second)
  near(edge.result.margins[2],first*2-96+4*second+offset)
})
test('clamped cubic minimizers meet the bending bound even for an off-center maximum',()=>{
  for(const x of [.31,.45,.5,.6,.79]){
    const cost=12*(x**-3+(1-x)**-3)
    assert(cost>=192)
    if(x===.5)assert.equal(cost,192)
    else assert(cost>192)
  }
})
test('all passing integer bounds at a selected voltage give the same decision as a fresh rational check',()=>{
  const r=barrierStudy(family,BARRIER_EXAMPLES.tight)
  for(const row of r.active){
    const result=barrierCheck(r.ref,row.pct,row.values,9500)
    assert.equal(result.proved,row.limit>=9500)
  }
})
test('rejects altered material inputs and overstated or understated cutoffs',()=>{
  const records=[structuredClone(families.find(r=>r.lengthUm===240&&r.model==='stretch'))]
  const limit=records[0].points[67][1]
  limit[4]++
  assert.throws(()=>barrierFamily(data,records,'stretch',240),/cutoff/)
  limit[4]-=2
  assert.throws(()=>barrierFamily(data,records,'stretch',240),/cutoff/)
  limit[4]++
  assert.throws(()=>barrierFamily([{...family.ref,stressMpa:4}],records,'stretch',240),/cutoff/)
  assert.throws(()=>barrierFamily(data,[],'stretch',240))
})
test('invalid directions, multipliers and units are never coerced',()=>{
  for(const patch of [{model:'Stretch'},{lengthUm:225},{lengthUm:310},{pct:0},{pct:80},{pct:57.1},
    {mv:'9708'},{mv:12001},{mv:-1},{ends:1},{E:22}])
    assert.throws(()=>barrierSettings({...BARRIER_DEFAULT,...patch}))
  assert.throws(()=>barrierSettings(Object.create(BARRIER_DEFAULT)))
  for(const w of [[1,1,0,4000000,0],[1,1,500001,4000000,0],[1,-1,3,4000000,0],[1,1,1,3999999,0]])
    assert.throws(()=>barrierCheck(family.ref,10,w,100))
  assert.throws(()=>barrierStudy(family,BARRIER_EXAMPLES.tension))
})
test('the export keeps exact values as fractions and the decision as booleans',()=>{
  const r=JSON.parse(barrierRecord(edge))
  assert.deepEqual(r.settings,edge.settings)
  assert.equal(r.proved,true)
  assert.equal(r.limitMv,9708)
  assert.deepEqual(r.weights,[314806,897771,131462,4761399])
  assert(r.exact.margins.every(x=>/^\d+\/\d+$/.test(x)))
  const n=JSON.parse(barrierRecord(barrierStudy(family,BARRIER_EXAMPLES.next)))
  assert.deepEqual(n.checks,[true,false,false])
  assert(n.exact.margins[2].startsWith('-'))
})
test('both CSV curves list 79 limits and uses of the clamp correction',()=>{
  const rows=barrierCsv(edge).trim().split('\n').slice(1).map(r=>r.split(','))
  assert.equal(rows.length,158)
  assert(rows.every(r=>r.length===11))
  assert.deepEqual(rows.filter(r=>r.at(-1)==='1').map(r=>r.slice(3,5)),[['68','1']])
})
test('CLI matches the browser inputs and rejects ambiguous exports',()=>{
  assert.equal(run('--csv'),barrierCsv(edge))
  assert.equal(run('--record','--mv','9709'),barrierRecord(barrierStudy(family,BARRIER_EXAMPLES.next)))
  assert.equal(JSON.parse(run('--ends','0')).tightestPct,null)
  for(const args of [['--case','constructor'],['--pct','68.0'],['--ends','false'],['--csv','--record'],['--mv','09709']])
    assert.equal(spawnSync(process.execPath,[cli,...args]).status,2)
})
test('project revision 32 keeps the beam transient and adds a precise integer voltage',()=>{
  const d=lessonInputs(),old=blankProject(d,'en',RING_FORMAT)
  assert.deepEqual(revisionFields(BARRIER_FORMAT),[...revisionFields(RING_FORMAT),'barrier'])
  assert.deepEqual(projectSetup(old,d.paired),old)
  assert.throws(()=>projectSetup({...old,barrier:BARRIER_DEFAULT},d.paired))
  const setup={...old,section:'barrierLab',format:BARRIER_FORMAT,barrier:BARRIER_EXAMPLES.next}
  assert.deepEqual(projectSetup(setup,d.paired),setup)
  assert.throws(()=>projectSetup({...setup,barrier:{...BARRIER_DEFAULT,mv:9.708}},d.paired))
})

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {flexBasis,flexBasisData,flexParameters,flexAt,flexFold} from '../src/flex.mjs'
import {FLEX_DEFAULT,FLEX_ORDERS,flexSettings,flexInputs,flexStudy,flexProfile,flexCsv,flexPartner} from '../src/flex-study.mjs'

const read=name=>JSON.parse(readFileSync(new URL('../validation/'+name,import.meta.url)))
const reference=read('flex-reference.json'),beam=read('beam-reference.json')
const inputs=flexInputs(beam,reference)
const params=r=>flexParameters(r.lengthUm,r.youngGpa,r.stressMpa,r.model==='stretch')
const defaultStudy=flexStudy(inputs,FLEX_DEFAULT)
const near=(x,y,tol=1e-10)=>assert.ok(Math.abs(x-y)<tol,x+' versus '+y)
const cli=(...args)=>execFileSync(process.execPath,[fileURLToPath(new URL('../tools/flex.mjs',import.meta.url)),...args],
  {encoding:'utf8',stdio:['ignore','pipe','pipe']})

test('all curvature modes clamp exactly at both ends and have the requested symmetry',()=>{
  for(const odd of [false,true]){
    const parity=odd?-1:1
    for(const s of [0,.01,.13,.25,.375,.49,.5]){
      const left=flexBasis(s,16,odd),right=flexBasis(1-s,16,odd)
      for(let j=0;j<16;j++){
        if(s===0){
          near(left.shape[j],0)
          near(left.slope[j],0)
        }
        near(left.shape[j],parity*right.shape[j])
        near(left.slope[j],-parity*right.slope[j])
        near(left.curvature[j],parity*right.curvature[j])
      }
      if(!odd)near(left.shape[0],16*s*s*(1-s)**2)
    }
  }
})
test('even and odd curvature bases have identical diagonal bending energy',()=>{
  const basis=flexBasisData(12)
  near(basis.nodes.reduce((s,q)=>s+q.weight,0),1)
  near(basis.J[0][0],512/105)
  for(const odd of [false,true]){
    const table=basis.nodes.map(q=>flexBasis(q.s,12,odd).curvature)
    for(let i=0;i<12;i++)for(let j=0;j<12;j++){
      const energy=basis.nodes.reduce((v,q,k)=>v+q.weight*table[k][i]*table[k][j],0)
      near(energy,i===j?1024/5:0,5e-10)
    }
  }
})
test('model settings and continuation reject unsupported units, fields and domains',()=>{
  assert.deepEqual(flexSettings(FLEX_DEFAULT),FLEX_DEFAULT)
  for(const bad of [{lengthUm:225},{lengthUm:'240'},{order:5},{order:16},{model:'power'},{midpointPct:66},
    {midpointPct:0.5},{midpointPct:'20'},{midpointPct:false},{unknown:0}])
    assert.throws(()=>flexSettings({...FLEX_DEFAULT,...bad}))
  for(const n of [0,1.5,17,'6'])assert.throws(()=>flexBasisData(n))
  for(const s of [NaN,-1,1.1,null])assert.throws(()=>flexBasis(s,1))
  assert.throws(()=>flexBasisData(16,30))
  assert.throws(()=>flexStudy([],FLEX_DEFAULT))
  for(const args of [[240,0,1,true],[240,100,-1,false],[290,1,100,true],[180,100,3,false],[240,10,0,1]])
    assert.throws(()=>flexParameters(...args))
  for(const u of [-.1,.71,null,NaN])assert.throws(()=>flexAt(flexBasisData(1),params(inputs[0]),u))
  assert.throws(()=>flexProfile(defaultStudy.fold,1))
})
test('one symmetric term reproduces every full-data voltage and midpoint in section 15',()=>{
  const basis=flexBasisData(1)
  for(const r of inputs){
    const {full}=beam.models.find(m=>m.model===r.model)
    const i=(r.lengthUm-220)/10,f=flexFold(basis,params(r))
    near(f.voltage,full.prediction[i])
    near(f.u,full.fold[i])
  }
})
test('without axial stress the pure bending fold scales as inverse length squared',()=>{
  for(const stretch of [false,true]){
    const basis=flexBasisData(6)
    const first=flexFold(basis,flexParameters(220,80,0,stretch))
    const last=flexFold(basis,flexParameters(300,80,0,stretch))
    near(first.voltage/last.voltage,(300/220)**2)
    near(first.u,last.u)
  }
})
test('12 terms agree with direct collocation of the profile and neutral perturbation',()=>{
  const basis=flexBasisData(12)
  assert.equal(inputs.length,18)
  for(const [i,r] of inputs.entries()){
    const f=flexFold(basis,params(r)),direct=reference.rows[i]
    near(f.voltage,r.voltage,1e-9)
    near(f.u,r.u,2e-10)
    near(204.8*f.axial,direct.axial,1e-8)
    const profile=flexProfile(f)
    for(const [k,s] of reference.halfDomain.entries()){
      near(profile[k].s,s)
      near(profile[k].w,direct.profile[k],2e-10)
      near(profile[k].neutral,direct.neutral[k],1e-8)
    }
  }
})
test('the load tangent and curvature agree with differences along both branches',()=>{
  const basis=flexBasisData(6),h=.00002
  for(const r of inputs)for(const u of [.12,.4,.55,.62]){
    const p=params(r),left=flexAt(basis,p,u-h),mid=flexAt(basis,p,u),right=flexAt(basis,p,u+h)
    near(mid.dLoad,(right.load-left.load)/(2*h),5e-8)
    near(mid.ddLoad,(right.dLoad-left.dLoad)/(2*h),5e-7)
    mid.z.forEach((v,j)=>near(v,(right.a[j]-left.a[j])/(2*h),5e-8))
  }
})
test('every displayed point has a resolved equilibrium and the expected stability sign',()=>{
  let count=0
  for(const r of inputs)for(const order of FLEX_ORDERS){
    const result=flexStudy(inputs,{model:r.model,lengthUm:r.lengthUm,order,midpointPct:null})
    const {fold}=result
    assert.ok(fold.ddLoad<0&&fold.odd>0)
    near(fold.even,0,5e-10)
    near(fold.dLoad,0,5e-10)
    for(const p of [...result.path,...result.origin]){
      assert.ok(p.err<5e-13&&p.odd>0&&p.voltage<fold.voltage)
      assert.equal(p.even>0,p.u<fold.u)
      assert.equal(p.dLoad>0,p.u<fold.u)
      near(flexProfile(p,3)[1].w,p.u,1e-12)
      count++
    }
  }
  assert.equal(count,9450)
})
test('doubling the Gauss order preserves all 12-term folds',()=>{
  const basis=flexBasisData(12),fine=flexBasisData(12,80)
  for(const r of inputs){
    const a=flexFold(basis,params(r)),b=flexFold(fine,params(r))
    near(a.voltage,b.voltage,1e-10)
    near(a.u,b.u,1e-10)
  }
})
test('a matched voltage selects the opposite equilibrium, with no extrapolation beyond 65 percent',()=>{
  for(const r of inputs){
    const result=flexStudy(inputs,{...FLEX_DEFAULT,model:r.model,lengthUm:r.lengthUm})
    assert.equal(flexPartner(result,result.fold),null)
    assert.equal(flexPartner(result,result.path[0]),null)
    const bound=result.path.at(-1)
    assert.equal(flexPartner(result,{u:.1,voltage:bound.voltage-2e-11}),null)
    assert.equal(flexPartner(result,{u:.1,voltage:bound.voltage-5e-12}),bound)
    for(const j of [Math.floor(result.fold.u*100)-5,Math.ceil(result.fold.u*100)+5,65]){
      const a=result.path[j],b=flexPartner(result,a)
      near(a.voltage,b.voltage,1.1e-11)
      assert.ok(a.even*b.even<0)
      near(flexPartner(result,b).u,a.u,1e-8)
    }
  }
})
test('CLI exports both equilibrium branches, the fold and the same deformed shape',()=>{
  assert.equal(cli('--csv'),flexCsv(defaultStudy))
  const rows=flexCsv(defaultStudy).trim().split('\r\n').slice(1).map(line=>line.split(','))
  assert.equal(rows.length,76)
  assert.equal(rows.filter(r=>r[5]==='1').length,1)
  for(let i=1;i<rows.length;i++)assert.ok(Number(rows[i][6])>Number(rows[i-1][6]))
  assert.deepEqual(JSON.parse(cli('--midpointPct','54','--profile')),flexProfile(defaultStudy.path[54]))
  assert.deepEqual(JSON.parse(cli()).selected,defaultStudy.fold)
  for(const args of [['--csv','--profile'],['--order','06'],['--model','linear'],['--midpointPct','-1']])
    assert.throws(()=>cli(...args))
})


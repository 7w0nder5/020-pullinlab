import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {beamFold,beamSettings,BEAM_DEFAULT,BEAM_MODELS,beamStudy,beamGroups,fitBeam,beamCsv} from '../src/beam.mjs'
import {beamChoice,beamCombination,beamSpread,squaredBeamBasis,beamDiagnostic} from '../src/beam-spread.mjs'

const read=path=>readFileSync(new URL('../'+path,import.meta.url))
const data=JSON.parse(read('data/processed/beam-2012.json'))
const ref=JSON.parse(read('validation/beam-reference.json'))
const study=beamStudy(data),basis=squaredBeamBasis(data)
const cli=(...args)=>execFileSync(process.execPath,[fileURLToPath(new URL('../tools/beam.mjs',import.meta.url)),...args],
  {encoding:'utf8',stdio:['ignore','pipe','pipe']})
function near(x,y,eps=1e-8){
  if(x===null||y===null)return assert.equal(x,y)
  assert.ok(Number.isFinite(x)&&Math.abs(x-y)<eps,x+' versus '+y)
}

test('measurement attribution and source hashes accompany all 45 readings',()=>{
  assert.equal(data.source.doi,'10.3390/s121217094')
  assert.equal(data.source.license,'CC BY 3.0')
  assert.deepEqual(data.source.tables,[5,6,7])
  assert.equal(study.groups.flatMap(g=>g.volts).length,45)
  for(const [name,hash] of Object.entries(ref.sourcesSha256))
    assert.equal(createHash('sha256').update(read(name)).digest('hex'),hash)
})

test('raw readings and the printed 240 micrometer mean are both preserved',()=>{
  for(const [i,g] of study.groups.entries()){
    near(g.mean,ref.mean[i],1e-12)
    near(g.sd,ref.sd[i],1e-12)
    if(i!==2)assert.equal(Number(g.mean.toFixed(2)),g.reportedMean)
  }
  const discrepancy=study.groups[2]
  assert.deepEqual(discrepancy.volts,[10.91,11.41,11.46,11.51,11.56])
  assert.equal(discrepancy.reportedMean,11.36)
  assert.equal(discrepancy.mean,11.37)
  assert.equal(discrepancy.reportedSd,.23)
  assert.equal(Number(discrepancy.sd.toFixed(2)),.24)
})

test('the beam reader rejects inconsistent test keys and incomplete repeats',()=>{
  for(const mutate of [d=>d.format='',d=>d.groups.pop(),d=>d.groups.reverse(),d=>d.measurement.gapNm=1931,
    d=>d.groups[0].centivolts.pop(),d=>d.groups[0].centivolts[2]='1232',d=>d.groups[1].centivolts[2]=0]){
    const copy=structuredClone(data)
    mutate(copy)
    assert.throws(()=>beamGroups(copy))
  }
  for(const bad of [{model:'Stress'},{lengthUm:'240'},{lengthUm:245},{lengthUm:310},{id:2}])
    assert.throws(()=>beamSettings({...BEAM_DEFAULT,...bad}))
})

test('the clamped shape vanishes with zero slope at both ends',()=>{
  const phi=s=>16*s*s*(1-s)**2
  assert.equal(phi(.5),1)
  assert.equal(phi(0),0)
  assert.equal(phi(1),0)
  const m=10000
  let slope=0,curvature=0
  for(let j=0;j<m;j++){
    const s=(j+.5)/m
    const d=32*s*(1-s)*(1-2*s),dd=32*(1-6*s+6*s*s)
    slope+=d*d/m
    curvature+=dd*dd/m
  }
  near(slope,512/105)
  near(curvature,1024/5,.00002)
})

test('the first load maximum is bracketed by a change in slope for every tested cubic term',()=>{
  let previous=0
  for(let j=0;j<=20;j++){
    const a=j/2,{u,factor,residual}=beamFold(a)
    assert.ok(u>previous&&u<.65)
    assert.ok(factor>0&&Math.abs(residual)<1e-10)
    previous=u
    const ratio=t=>{
      let force=0
      for(let i=0;i<1000;i++){
        const phi=(1-((i+.5)/1000)**2)**2
        force+=phi/(1-t*phi)**2/1000
      }
      return t*(1+a*t*t)/force
    }
    assert.ok(ratio(u)>ratio(u-.001)&&ratio(u)>ratio(u+.001))
  }
  for(const a of [-1,11,null,'1',NaN])assert.throws(()=>beamFold(a))
})

test('fitted scale limits restore inverse length and inverse length squared exactly',()=>{
  for(const [i,p] of [[0,2],[1,1]]){
    const {full}=study.models[i]
    for(let j=0;j<9;j++)near(full.prediction[j]/full.prediction[4],(260/(220+10*j))**p)
  }
})

test('no observation of a held-out length can influence its prediction',()=>{
  for(const model of BEAM_MODELS)for(let i=0;i<9;i++){
    const clone=structuredClone(study.groups)
    clone[i].volts.fill(36)
    clone[i].mean=36
    clone[i].sd=0
    assert.deepEqual(fitBeam(clone,model,i),fitBeam(study.groups,model,i))
  }
})

test('all 45 held predictions and the five full fits match independent SI calibration',()=>{
  for(const [i,m] of study.models.entries()){
    const expected=ref.models[i]
    assert.equal(m.model,expected.model)
    near(m.rmse,expected.rmse,1e-7)
    near(m.mae,expected.mae,1e-7)
    for(const [actual,r] of [[m.full,expected.full],...m.held.map((row,j)=>[row,expected.held[j]])]){
      near(actual.youngGpa,r.youngGpa,.00005)
      near(actual.stressMpa,r.stressMpa,1e-6)
      near(actual.exponent,r.exponent,1e-6)
    }
    for(let j=0;j<9;j++){
      near(m.held[j].prediction,expected.held[j].prediction,1e-7)
      near(m.held[j].midGapFraction,expected.held[j].midGapFraction,1e-7)
      near(m.full.prediction[j],expected.full.prediction[j],1e-7)
      near(m.full.fold[j],expected.full.fold[j],1e-7)
    }
  }
})

test('doubling quadrature resolution leaves every voltage prediction within one microvolt',()=>{
  const fine=beamStudy(data,256)
  for(const [i,m] of study.models.entries())
    m.held.forEach((g,j)=>near(g.prediction,fine.models[i].held[j].prediction,1e-6))
  for(const n of [0,3,5,8192])assert.throws(()=>beamStudy(data,n))
})

test('stretching and linear fits can agree in voltage but disagree in modulus',()=>{
  const linear=study.models[3],stretch=study.models[4]
  assert.ok(Math.abs(linear.rmse-stretch.rmse)<.005)
  assert.ok(linear.full.youngGpa>3*stretch.full.youngGpa)
  assert.ok(Math.abs(linear.held[2].prediction-stretch.held[2].prediction)<.005)
  assert.ok(stretch.held[2].midGapFraction-linear.held[2].midGapFraction>.09)
})

test('squared-voltage calibration projects both unit stiffness columns exactly',()=>{
  for(let i=0;i<2;i++)for(let j=0;j<2;j++)
    near(basis.rows.reduce((sum,row,k)=>sum+row[i]*basis.weights[k][j],0),Number(i===j),1e-11)
})

test('all 1,953,125 combinations reproduce the independent least-squares histogram',()=>{
  const r=beamSpread(data),expected=ref.spread
  for(const k of ['count','histogram','first','minId','maxId','stressMinId','stressMaxId','invalidYoung','invalidStress'])
    assert.deepEqual(r[k],expected[k])
  for(const k of ['youngGpa','stressMpa'])r[k].forEach((x,i)=>near(x,expected[k][i],2e-6))
  assert.equal(r.histogram.reduce((a,b)=>a+b),5**9)
  assert.equal(r.invalidYoung.length,5)
  assert.equal(r.invalidStress.length,0)
})

test('every bin has a matching trace and the two overflow bins remain explicit',()=>{
  for(const [i,id] of ref.spread.first.entries()){
    const {youngGpa}=beamCombination(basis,id)
    assert.equal(Math.max(0,Math.min(41,1+Math.floor(youngGpa/5))),i)
  }
  assert.ok(beamCombination(basis,1953000).youngGpa<0)
  assert.ok(beamCombination(basis,124).youngGpa>200)
})

test('each base-five digit changes only one physical length',()=>{
  const seed=812239
  const original=beamCombination(basis,seed)
  for(let j=0;j<9;j++)for(let k=0;k<5;k++){
    const revised=beamCombination(basis,beamChoice(seed,j,k))
    assert.deepEqual(revised.indices,original.indices.with(j,k))
    assert.equal(beamChoice(revised.id,j,original.indices[j]),seed)
  }
  for(const id of [-1,5**9,NaN,.5,'0'])assert.throws(()=>beamCombination(basis,id))
  assert.throws(()=>beamChoice(0,9,0))
  assert.throws(()=>beamChoice(0,8,5))
})

test('the five negative-modulus fits satisfy both normal equations without clipping',()=>{
  for(const id of ref.spread.invalidYoung){
    const r=beamCombination(basis,id)
    assert.ok(r.youngGpa<0&&r.stressMpa>0)
    for(let j=0;j<2;j++)near(r.squared.reduce((sum,v,k)=>sum+(v-r.volts[k]**2)*basis.rows[k][j],0),0,1e-7)
  }
})

test('bounded fits refit the free coefficient and satisfy the normal cone conditions',()=>{
  for(const id of [...ref.spread.invalidYoung,0,124,1953001]){
    const {free,bounded}=beamDiagnostic(basis,id)
    assert.ok(bounded.rmseV2>=free.rmseV2)
    const parameters=[bounded.youngGpa,bounded.stressMpa]
    for(const [j,p] of parameters.entries()){
      assert.ok(p>=0)
      const grad=bounded.residual.reduce((s,r,i)=>s+r*basis.rows[i][j],0)
      if(p>0)near(grad,0,1e-7)
      else assert.ok(grad>0)
    }
    if(free.youngGpa>=0)assert.deepEqual(bounded,free)
    else assert.notEqual(free.stressMpa,bounded.stressMpa)
  }
})

test('nearest sign flip uses one actual reading, retaining tied observations',()=>{
  const result=beamDiagnostic(basis,1953000)
  assert.deepEqual(JSON.parse(cli('--combination','1953000','--diagnostic')),result)
  assert.equal(result.flips,33)
  assert.equal(result.nearest.id,1953001)
  assert.equal(result.nearest.deltaCv,5)
  for(const id of ref.spread.invalidYoung){
    const {nearest}=beamDiagnostic(basis,id)
    const src=beamCombination(basis,id),dest=beamCombination(basis,nearest.id)
    assert.equal(src.indices.filter((v,i)=>v!==dest.indices[i]).length,1)
    assert.ok(dest.youngGpa>0)
    for(let j=0;j<9;j++)for(let i=0;i<5;i++){
      const other=beamCombination(basis,beamChoice(id,j,i))
      if(other.youngGpa<0)continue
      const diff=Math.round(100*Math.abs(src.volts[j]-other.volts[j]))
      assert.ok(diff>nearest.deltaCv||diff===nearest.deltaCv&&other.id>=nearest.id)
    }
  }
  assert.equal(beamDiagnostic(basis,124).nearest,null)
  assert.throws(()=>cli('--diagnostic'))
  assert.throws(()=>cli('--diagnostic','--csv','--combination','1'))
})

test('CLI exports one row per model and held length and preserves observation IDs',()=>{
  assert.equal(cli('--csv'),beamCsv(study))
  assert.equal(beamCsv(study).trim().split('\r\n').length,46)
  assert.deepEqual(JSON.parse(cli('--combination','124')),beamCombination(basis,124))
  assert.throws(()=>cli('--model','unknown'))
  assert.throws(()=>cli('--combination','01'))
  assert.throws(()=>cli('--all','--combination','0'))
  const lines=cli('--csv','--combination','1953000').trim().split('\r\n')
  assert.equal(lines.length,10)
  assert.match(lines[1],/^1953000,220,1,12.27,/)
  assert.match(lines[9],/^1953000,300,5,8.61,/)
})


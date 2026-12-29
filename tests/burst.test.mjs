import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {DEFAULTS} from '../src/lab.mjs'
import {loadingRun,loadingTrain,LOADING_DEFAULT} from '../src/loading.mjs'
import {METER_DEFAULT,meterCode,meterCurve} from '../src/meter.mjs'
import {burstSettings,BURST_DEFAULT,burstCase,burstCompare,burstRun,burstCsv} from '../src/burst.mjs'
import {decoderTable,decodeBounds} from '../src/decoder.mjs'
import {blankProject,lessonInputs} from '../tools/lessons.mjs'
import {projectSetup,DECODER_FORMAT,BURST_FORMAT,revisionFields} from '../src/project.mjs'
const near=(a,b,limit=1e-9)=>assert.ok(Math.abs(a-b)<limit,a+' vs '+b)
function compare(name,patch={},options={}){
  const {config,drive,meter,burst}=burstCase(name)
  return burstCompare(config,drive,meter,{...burst,...patch},options)
}
const cli=(...args)=>spawnSync(process.execPath,[fileURLToPath(new URL('../tools/burst.mjs',import.meta.url)),...args],
  {encoding:'utf8',maxBuffer:8*1024*1024})

test('burst clock uses exact fields, frame indices and bounded integer code offsets',()=>{
  assert.deepEqual(burstSettings(BURST_DEFAULT),BURST_DEFAULT)
  for(const patch of [{phase:32},{phase:.5},{order:'ab'},{index:192},{index:-1},{shortError:-2},{longError:'1'},{extra:1}])
    assert.throws(()=>burstSettings({...BURST_DEFAULT,...patch}))
  for(const x of [null,{},Object.create(BURST_DEFAULT),[]])assert.throws(()=>burstSettings(x))
  assert.throws(()=>burstCase('toString'))
})

test('the shared integrator keeps a complete reset tick after each gated charge',()=>{
  const args=[DEFAULTS,'step',METER_DEFAULT,LOADING_DEFAULT,true]
  for(const invalid of [0,-1,2.5,23,31])assert.throws(()=>loadingTrain(...args,invalid))
  const ref=loadingRun(...args,{trace:false})
  const run=loadingTrain(...args,22)
  assert.deepEqual(run.samples[0],ref.samples[0])
  assert.deepEqual(run.samples.slice(0,4).map(r=>r.tick),[8,31,40,63])
  for(const tick of [8,9,31,32])assert.equal(run.points[tick].q,0)
  assert.deepEqual([8,9,31,32].map(t=>run.points[t].charging),[false,true,false,true])
})

test('order changes the time of each sample but never swaps the decoder ports',()=>{
  const {primary:a,other:b}=compare('ramp')
  assert.deepEqual(a.counts,{reject:2,cover:146,miss:44})
  assert.deepEqual(b.counts,{reject:0,cover:138,miss:54})
  for(const r of [a,b])for(const f of r.frames){
    assert.equal(f.a.trackTicks,1)
    assert.equal(f.b.trackTicks,29)
    assert.equal(f.tick,31+32*f.index)
    assert.equal(f.u,r.settings.order==='AB'?f.b.u:f.a.u)
    assert.equal(f.b.tick-f.a.tick,r===a?30:-2)
    assert.deepEqual([f.decision.first,f.decision.second],[f.a.code,f.b.code])
    assert.equal(f.offsets.length,9)
  }
  assert.notEqual(a.run.endState.supplied,b.run.endState.supplied)
})

test('a narrow accepted interval can be far from the second endpoint',()=>{
  const {primary:{selected:f,worst,run}}=compare('ramp')
  assert.equal(f,worst)
  assert.deepEqual([f.index,f.a.tick,f.b.tick,f.a.code,f.b.code],[65,2081,2111,988,1197])
  assert.deepEqual([f.a.stationary,f.b.stationary],[988,1200])
  assert.deepEqual(f.atEnd,[985,1200])
  assert.deepEqual([f.decision.lo,f.decision.hi],[15267,15277])
  near(f.decision.error*run.device.gapUm*1000,10.487088112)
  near(f.deltaU*2000,24.464304799)
  assert.equal(f.offsets.filter(x=>x.state==='cover').length,0)
})

test('return travel has negative signed distance and rejects have no distance',()=>{
  const {primary:{worst:f,frames}}=compare('return')
  assert.equal(f.index,136)
  near(f.decision.error*2000,-24.259953574)
  assert.ok(f.u<f.decision.lo/65536)
  assert.ok(frames.some(x=>x.decision.state==='reject'&&x.decision.error===null))
})

test('all nine offsets preserve the trajectory and reproduce the fixed decoder',()=>{
  const {primary:r}=compare('step'),{primary:b}=compare('rescue')
  const table=decoderTable()
  assert.deepEqual(r.run,b.run)
  assert.equal(r.selected.decision.state,'miss')
  assert.equal(b.selected.decision.state,'cover')
  assert.deepEqual(r.all,{reject:108,cover:2,miss:7})
  for(const f of r.frames)for(const d of f.offsets){
    const ref=decodeBounds(table,{first:f.a.code+d.shortError,second:f.b.code+d.longError,stalls:0})
    assert.deepEqual([d.status,d.lo,d.hi],[ref.status,...ref.fixed])
  }
})

test('a sample at the horizon counts, an unfinished pair does not',()=>{
  const {primary:a,other:b}=compare('partial')
  assert.equal(a.frames.length,191)
  assert.equal(a.orphan.tick,6144)
  assert.equal(a.run.endState.charging,false)
  assert.equal(a.run.endState.electric,0)
  assert.equal(b.orphan,null)
  assert.ok(b.run.endState.charging&&b.run.endState.electric>0)
  const {primary:c}=compare('ramp',{phase:1})
  assert.equal(c.frames.length,192)
  assert.equal(c.frames.at(-1).tick,6144)
})

test('a stop in the second pulse leaves an unpaired short sample and live field energy',()=>{
  const {primary:a,other:b}=compare('step',{index:191})
  assert.equal(a.selected,null)
  assert.equal(b.selected,null)
  assert.equal(a.orphan.tick,417)
  assert.equal(a.frames.length,13)
  assert.equal(b.orphan,null)
  assert.ok(a.run.hitUs!==null&&a.run.endState.electric>0)
  assert.ok(a.run.endState.tick>a.orphan.tick+1)
  assert.ok(a.run.endState.tick<447)
})

test('the endpoints use independent zero calibration for short and long measurements',()=>{
  const {other:r}=compare('ramp')
  const curves=[1,29].map(trackTicks=>meterCurve({...METER_DEFAULT,trackTicks}))
  for(const f of r.frames){
    assert.deepEqual(f.atEnd,curves.map(c=>meterCode(c.rawAt(f.u))))
    assert.equal(f.atEnd[0],f.a.stationary)
  }
})

test('zero drive still draws probe energy and the full ledger includes partial work',()=>{
  const {primary:r}=compare('alone',{}, {trace:true})
  assert.equal(r.run.endState.driveWork,0)
  assert.ok(r.run.peak>0&&r.run.maxBalance<2e-8)
  const supplied=r.frames.reduce((v,f)=>v+f.supplied,0)
  near(supplied,r.run.endState.supplied)
  const {primary:t}=compare('step')
  assert.ok(t.run.endState.supplied>t.frames.reduce((v,f)=>v+f.supplied,0)+t.orphan.supplied)
})

test('only the area and bias of the external circuit change the fixed timing protocol',()=>{
  const ref=burstRun(DEFAULTS,'step',METER_DEFAULT)
  const meter={...METER_DEFAULT,trackTicks:13,senseTicks:32,holdRatio:.25,parasiticPct:100,code:8191,positionMilli:0}
  assert.deepEqual(burstRun(DEFAULTS,'step',meter).run,ref.run)
  const more=burstRun(DEFAULTS,'step',{...meter,biasPct:60})
  assert.ok(more.run.hitUs<ref.run.hitUs)
})

test('CSV keeps both orders and separates empty bounds from a zero endpoint',()=>{
  const value=compare('step')
  const rows=burstCsv(value,true).trimEnd().split('\n').map(s=>s.split(','))
  const head=rows.shift()
  assert.equal(rows.length,26*9)
  assert.equal(rows[0][0],'AB')
  assert.equal(rows.at(-1)[0],'BA')
  for(const row of rows){
    assert.equal(row.length,head.length)
    const reject=row[head.indexOf('coverage')]==='reject'
    for(const field of ['lo_q16','hi_q16','error_nm'])assert.equal(row[head.indexOf(field)]==='',reject)
  }
  assert.equal(burstCsv(value).trimEnd().split('\n').length,27)
})

test('CLI has matching paired exports and refuses unsupported controls',()=>{
  const c=compare('step',{shortError:-1})
  assert.equal(cli('--case','step','--shortError=-1','--csv','--all').stdout,burstCsv(c,true))
  const result=cli('--case','return')
  assert.equal(result.status,0,result.stderr)
  assert.equal(JSON.parse(result.stdout).primary.worst.index,136)
  for(const args of [['--all'],['--phase','32'],['--case','toString'],['--order','ba'],['--areaPct','20'],['--index','00']])
    assert.equal(cli(...args).status,2)
})

test('moving frame settings have a strict revision and the decoder format still loads',()=>{
  const data=lessonInputs(),old=blankProject(data,'en',DECODER_FORMAT)
  assert.deepEqual(revisionFields(BURST_FORMAT),[...revisionFields(DECODER_FORMAT),'burst'])
  assert.deepEqual(projectSetup(old,data.paired),old)
  assert.throws(()=>projectSetup({...old,burst:BURST_DEFAULT},data.paired))
  const setup={...old,section:'burstLab',format:BURST_FORMAT,burst:{...BURST_DEFAULT,index:137,order:'BA'}}
  assert.deepEqual(projectSetup(setup,data.paired),setup)
  assert.throws(()=>projectSetup({...setup,burst:{...BURST_DEFAULT,order:'na'}},data.paired))
})


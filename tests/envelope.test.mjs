import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {burstRun} from '../src/burst.mjs'
import {ENVELOPE_DEFAULT,envelopeCase,envelopeSettings,prepareEnvelope,envelopeStudy,envelopeTrack,envelopeCsv} from '../src/envelope.mjs'
import {decoderTable,decoderAudit,decodeBounds} from '../src/decoder.mjs'
import {blankProject,lessonInputs} from '../tools/lessons.mjs'
import {projectSetup,BURST_FORMAT,ENVELOPE_FORMAT,revisionFields} from '../src/project.mjs'

const cli=(...args)=>spawnSync(process.execPath,[fileURLToPath(new URL('../tools/envelope.mjs',import.meta.url)),...args],
  {encoding:'utf8',maxBuffer:8*1024*1024})

function study(name,patch={},options={}){
  const {config,drive,meter,burst,envelope}=envelopeCase(name)
  const result=burstRun(config,drive,meter,{...burst,...patch},{trace:true,...options})
  const engine=prepareEnvelope(envelope)
  return {result,engine,view:envelopeStudy(engine,result)}
}
const contains=(ranges,x)=>ranges.some(([a,b])=>a<=x&&x<=b)
const subset=(parts,whole)=>parts.every(([a,b])=>whole.some(([x,y])=>x<=a&&b<=y))

test('motion envelope admits only supported integer grids, substeps and caps',()=>{
  assert.deepEqual(envelopeSettings(ENVELOPE_DEFAULT),ENVELOPE_DEFAULT)
  for(const patch of [{speed:1},{speed:-100},{cell:20},{cell:'100'},{substeps:3},{unknown:null}])
    assert.throws(()=>prepareEnvelope({...ENVELOPE_DEFAULT,...patch}))
  for(const v of [null,{},[],Object.create(ENVELOPE_DEFAULT)])assert.throws(()=>envelopeSettings(v))
  assert.throws(()=>envelopeCase('toString'))
  assert.throws(()=>study('ramp',{}, {trace:false}))
})

test('continuous static inversion lies within the zero-speed outer support at all 3636 observations',()=>{
  const p=prepareEnvelope({speed:0,cell:100,substeps:1})
  const table=decoderTable(),audit=decoderAudit(table)
  assert.equal(audit.rows.length,3636)
  for(const [a,b] of audit.rows){
    const {pair}=p.decode(a,b,'AB')
    const {real:[left,right]}=decodeBounds(table,{first:a,second:b,stalls:0})
    assert.ok(pair.some(([lo,hi])=>lo<=left*1e6&&hi>=right*1e6),a+' '+b)
    assert.deepEqual(p.decode(a,b,'BA').pair,pair)
  }
})

test('coarse closed supports keep isolated endpoints and disjoint high-travel tails',()=>{
  const p=prepareEnvelope({speed:0,cell:100,substeps:1})
  const row=p.decode(635,1832,'AB')
  assert.deepEqual(row.late,[[769600,783200],[795500,800000]])
  assert.deepEqual(row.pair,[[795500,795500]])
  assert.deepEqual(p.decode(625,1832,'AB').pair,[[799800,800000]])
  assert.throws(()=>row.late[0][1]=0)
  assert.throws(()=>row.late.push([3,4]))
  assert.throws(()=>p.decode(635,-1,'AB'))
  assert.throws(()=>p.decode(635,1832,'ba'))
  assert.deepEqual(p.decode(8191,8191,'AB').pair,[])
})

test('a backwards pass shrinks the accepted set at frame 65 without losing the endpoint',()=>{
  const {view:v}=study('ramp'),r=v.selected
  assert.equal(r.index,65)
  assert.deepEqual(r.early,[[218800,233300]])
  assert.deepEqual(r.expanded,[[203800,248300]])
  assert.deepEqual(r.pair.ranges,[[228800,240600]])
  assert.deepEqual(r.smooth.ranges,[[231900,240600]])
  assert.equal(r.decision.state,'miss')
  assert.equal(v.totals.smooth.cover,192)
  assert.equal(v.diagnostics.over,false)
  assert.equal(v.diagnostics.firstConflict,null)
})

test('an insufficient cap can fit every isolated pair but contradict the whole sequence',()=>{
  const {view:v}=study('tight')
  assert.equal(v.totals.pair.cover,192)
  assert.equal(v.totals.forward.cover,63)
  assert.equal(v.totals.forward.miss,2)
  assert.equal(v.totals.smooth.reject,192)
  assert.equal(v.diagnostics.firstConflict,65)
  assert.ok(v.diagnostics.over)
  assert.ok(v.rows.slice(65).every(x=>!x.forward.ranges.length))
  assert.equal(v.totals.smooth.maxSpan,null)
})

test('the speed assumption cannot be inferred from nonempty intervals alone',()=>{
  const {result}=study('ramp')
  const grid=prepareEnvelope({...ENVELOPE_DEFAULT,speed:400})
  const v=envelopeStudy(grid,result)
  assert.ok(v.diagnostics.maxObservedSpeed>408)
  assert.ok(v.diagnostics.over)
  assert.equal(v.diagnostics.firstConflict,null)
  assert.equal(v.totals.smooth.cover,192)
})

test('split positions keep their gap and smoothing can remove a detached component',()=>{
  const {view:{selected:r}}=study('split')
  assert.deepEqual(r.pair.ranges,[[266800,633400],[799300,800000]])
  assert.equal(r.pair.span,533200)
  assert.equal(r.pair.width,367300)
  assert.deepEqual(r.smooth.ranges,[[407000,481700]])
  assert.equal(contains(r.pair.ranges,700000),false)
})

test('each pass is nested and the last forward estimate equals its smoothed estimate',()=>{
  for(const name of ['ramp','reverse','split','fast','tight']){
    const {view:v}=study(name)
    for(const r of v.rows){
      assert.ok(subset(r.forward.ranges,r.pair.ranges))
      assert.ok(subset(r.smooth.ranges,r.forward.ranges))
    }
    const end=v.rows.at(-1)
    assert.deepEqual(end.forward,end.smooth)
    assert.equal(v.rows[0].pair.width,v.rows[0].forward.width)
  }
})

test('a future impossible reading changes earlier smoothing but never earlier online results',()=>{
  const {engine,view}=study('reverse')
  const readings=view.rows.slice(0,6).map(r=>r.decision)
  const after=envelopeTrack(engine,[...readings,{first:8191,second:1}],'BA')
  assert.equal(after[0].lag,2)
  for(const [i,r] of after.slice(0,6).entries()){
    assert.deepEqual(r.forward,view.rows[i].forward.ranges)
    assert.deepEqual(r.smooth,[])
  }
  assert.deepEqual(envelopeTrack(engine,[],'AB'),[])
  assert.throws(()=>envelopeTrack(engine,[],'A'))
  assert.throws(()=>envelopeTrack(engine,[{first:1,second:NaN}],'AB'))
})

test('fine cells and shorter integration windows tighten the frame 65 enclosure',()=>{
  const coarse=study('ramp').view.selected
  const fine=study('fine').view.selected
  assert.equal(fine.smooth.width,8450)
  assert.ok(subset(fine.smooth.ranges,coarse.smooth.ranges))
  assert.equal(fine.smooth.state,'cover')
  assert.equal(study('fast',{index:150}).view.selected,null)
})

test('a known path at the cap fits both pulse bounds for each integer offset',()=>{
  const p=prepareEnvelope({...ENVELOPE_DEFAULT,speed:500,cell:100,substeps:2})
  // Direct charge integration on a prescribed clipped ramp. Start
  // each pulse at zero charge, independently of the mechanical solver.
  for(const pulse of [p.short,p.long]){
    const T=pulse.width,n=T*1024
    const zero=1.25*(-Math.expm1(-T/5))/5.25
    for(const end of [0,100,200000,470125,799990,800000])for(const sign of [-1,1]){
      const pos=t=>Math.max(0,Math.min(.8,(end+sign*500*Math.abs(T-t))/1e6))
      let q=0
      for(let j=0;j<n;j++){
        const c=1/(1-pos((j+.5)/1024))+.25
        q+=(c-q)*(-Math.expm1(-1/(4096*c)))
      }
      const c=1/(1-pos(T))+.25,code=Math.floor(1024*q/((c+4)*zero)+.5)
      for(const offset of [-1,0,1])assert.ok(contains(pulse.support(code+offset),end))
    }
  }
})

test('export represents disjoint intervals separately and empty sets without fabricated endpoints',()=>{
  for(const name of ['split','tight']){
    const {view,result}=study(name)
    const [header,...rows]=envelopeCsv(view,result).trimEnd().split('\n').map(s=>s.split(','))
    const at=(row,key)=>row[header.indexOf(key)]
    for(const row of rows){
      assert.equal(row.length,header.length)
      assert.equal(at(row,'state')==='reject',at(row,'lower_ppm')==='')
    }
    if(name==='split'){
      const selected=rows.filter(row=>at(row,'index')==='8'&&at(row,'pass')==='pair')
      assert.deepEqual(selected.map(row=>at(row,'lower_ppm')),['266800','799300'])
    }
  }
})

test('the offline envelope CLI reproduces the browser export and rejects malformed settings',()=>{
  const {view,result}=study('ramp')
  const out=cli('--csv')
  assert.equal(out.status,0,out.stderr)
  assert.equal(out.stdout,envelopeCsv(view,result))
  const conflict=JSON.parse(cli('--speed','300','--index','0').stdout)
  assert.equal(conflict.diagnostics.firstConflict,65)
  assert.equal(conflict.selected.index,0)
  for(const args of [['--substeps','0'],['--cell','5'],['--speed','3'],['--all'],['--speed','+100']])
    assert.equal(cli(...args).status,2)
})

test('motion envelopes extend exactly one project revision while retaining the shared frame',()=>{
  const data=lessonInputs(),old=blankProject(data,'en',BURST_FORMAT)
  assert.deepEqual(revisionFields(ENVELOPE_FORMAT),[...revisionFields(BURST_FORMAT),'envelope'])
  assert.deepEqual(projectSetup(old,data.paired),old)
  assert.throws(()=>projectSetup({...old,envelope:ENVELOPE_DEFAULT},data.paired))
  const setup={...old,section:'envelopeLab',format:ENVELOPE_FORMAT,
    burst:{...old.burst,index:45},envelope:{...ENVELOPE_DEFAULT,speed:300}}
  assert.deepEqual(projectSetup(setup,data.paired),setup)
  assert.throws(()=>projectSetup({...setup,envelope:{...ENVELOPE_DEFAULT,speed:299}},data.paired))
})


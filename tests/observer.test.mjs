import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {gunzipSync} from 'node:zlib'
import {prepareObserver,OBSERVER_EXAMPLES,OBSERVER_DEFAULT,observerSettings,observerStudy,observerCsv} from '../src/observer.mjs'
import {observerBranches,observerWire} from '../validation/observer.mjs'
import {blankProject,lessonInputs} from '../tools/lessons.mjs'
import {projectSetup,TUBE_FORMAT,OBSERVER_FORMAT,revisionFields} from '../src/project.mjs'

const bytes=readFileSync(new URL('../observer/expected.bin',import.meta.url))
const data=prepareObserver(bytes)
const read=key=>observerStudy(data,OBSERVER_EXAMPLES[key])
const cli=(...args)=>spawnSync(process.execPath,[fileURLToPath(new URL('../tools/observer.mjs',import.meta.url)),...args],
  {encoding:'utf8',maxBuffer:8*1024*1024})

test('observer settings admit one replacement at a time, including a future index',()=>{
  for(const s of Object.values(OBSERVER_EXAMPLES))assert.deepEqual(observerSettings(s),s)
  for(const patch of [{id:800},{id:1.25},{edit:0},{code:0},{edit:800,code:1},{reopen:true},
    {edit:0,code:8192},{edit:0,code:-1},{edit:0,code:1,reopen:0},{id:'10'},{extra:0}])
    assert.throws(()=>observerSettings({...OBSERVER_DEFAULT,...patch}))
  assert.throws(()=>observerSettings(null))
  assert.throws(()=>observerSettings(Object.create(OBSERVER_DEFAULT)))
  assert.deepEqual(observerStudy(data,{...OBSERVER_EXAMPLES.corrupt,id:0}).selected,data.rows[0])
})

test('all replay fields are evaluated after decoding the packed stream',()=>{
  assert.equal(data.rows.length,800)
  assert.deepEqual([0,1,2,3].map(s=>data.rows.filter(r=>r.status===s).length),[784,3,4,9])
  assert.equal(data.rows.filter(r=>r.start).length,11)
  assert.equal(data.rows.filter(r=>r.pair).length,399)
  assert.deepEqual(read('hole').wire,[786,644,2,0,0,0,0,0])
  const padded=Buffer.concat([Buffer.from('test'),bytes])
  assert.deepEqual(prepareObserver(padded.subarray(4)).rows[786],data.rows[786])
})

test('truncation, malformed flags and damage in each word of a split record are rejected',()=>{
  assert.throws(()=>prepareObserver(bytes.subarray(1)))
  assert.throws(()=>prepareObserver([...bytes]))
  for(const offset of [0,8,10,12,14,20,36,...Array.from({length:8},(_,i)=>770*16+i*2)]){
    const broken=Buffer.from(bytes)
    broken[offset]^=128
    assert.throws(()=>prepareObserver(broken))
  }
})

test('the gap rejects a locally valid reading that passes the outer hull',()=>{
  const {selected:r,hole}=read('hole')
  assert.deepEqual(r.before,[[774300,779500],[794900,800000]])
  assert.deepEqual(r.mask,[[787700,789800]])
  assert.deepEqual(r.ranges,[])
  assert.equal(r.status,2)
  assert.equal(hole.falseAccept,true)
  assert.equal(hole.extra,2100)
  assert.deepEqual(hole.falseCodes,Array.from({length:20},(_,i)=>637+i))
})

test('all split starts and split first pairs yield exactly two false-code lists',()=>{
  assert.deepEqual(observerBranches(data.engine),{cases:35,decisions:14035,errors:843})
  const {ranges,width}=read('split').selected
  assert.deepEqual(ranges,[[772000,774300],[799800,800000]])
  assert.equal(width,2500)
  assert.equal(read('tail').hole.falseCodes.length,33)
  assert.deepEqual(read('tail').selected.ranges,[[799800,800000]])
  assert.equal(read('reverse').selected.width,60800)
})

test('substituting every possible short code recovers the full set of false acceptances',()=>{
  const result=[]
  for(let code=625;code<=1025;code++){
    const r=observerStudy(data,{id:786,edit:786,code,reopen:false})
    if(r.hole.falseAccept)result.push(code)
    assert.deepEqual(r.rows[788],data.rows[788])
    assert.equal(r.rows[785],data.rows[785])
  }
  assert.deepEqual(result,read('hole').hole.falseCodes)
})

test('failure is sticky until restart and causes survive later invalid codes',()=>{
  const r=read('corrupt')
  assert.equal(r.rows[130].status,1)
  assert.equal(r.rows[131].status,3)
  assert.equal(r.rows[383].status,3)
  assert.equal(r.rows[384].status,0)
  assert.equal(r.changes.length,254)
  assert.deepEqual(r.reference.ranges,[[228800,240600]])
  assert.equal(data.rows[130].code,988)
  assert.equal(observerStudy(data,{...OBSERVER_DEFAULT,id:775,edit:775,code:8191}).selected.status,3)
})

test('reopening a half pair keeps its pulse type and sets a new pair origin',()=>{
  const r=observerStudy(data,{id:775,edit:775,code:1024,reopen:true})
  assert.deepEqual([r.selected.long,r.selected.pair,r.selected.reverse,r.selected.status],[true,false,true,0])
  assert.deepEqual([r.rows[776].long,r.rows[776].pair,r.rows[776].status],[false,true,0])
  assert.deepEqual(r.rows[778],data.rows[778])
  assert.deepEqual(read('restart').changes,[776,777])
})

test('a new start may truncate the previous run after only one pulse',()=>{
  const rows=data.rows.slice(796)
  assert.deepEqual(rows.map(r=>[r.start,r.long,r.pair]),[
    [true,false,false],[true,true,false],[false,false,true],[true,false,false]
  ])
  assert.equal(rows.at(-1).status,1)
})

test('TX replay checks every data subcycle as well as frame and idle levels',()=>{
  const edges=gunzipSync(readFileSync(new URL('../validation/observer-edges.gz',import.meta.url)))
  assert.deepEqual(observerWire(edges),bytes)
  assert.throws(()=>observerWire(edges.subarray(1)))
  for(const i of [0,1,20,edges.length/4-1]){
    const damaged=Buffer.from(edges)
    damaged.writeUInt32LE(edges.readUInt32LE(i*4)+1,i*4)
    assert.throws(()=>observerWire(damaged))
  }
})

test('observer CSV preserves true zero bounds, empty sets and the original edit',()=>{
  const rows=observerCsv(read('corrupt')).trimEnd().split('\n').map(s=>s.split(','))
  const header=rows.shift()
  assert.equal(rows.length,800)
  assert.ok(rows.every(row=>row.length===header.length))
  assert.deepEqual(rows[0].slice(8,12),['0','13100','',''])
  assert.deepEqual(rows[130].slice(8),['','','','','0','1','130','624','0'])
  assert.deepEqual(rows[769].slice(8,13),['772000','774300','799800','800000','2500'])
})

test('CLI enforces coupled edit flags and reproduces the full replay',()=>{
  assert.equal(cli('--case','corrupt','--csv').stdout,observerCsv(read('corrupt')))
  assert.deepEqual(JSON.parse(cli('--id','777','--edit','776','--code','1024','--reopen').stdout).changes,[776,777])
  for(const args of [['--reopen'],['--code','1'],['--case','toString'],['--edit','1'],['--id','0800'],['--id','800']])
    assert.equal(cli(...args).status,2)
})

test('the online observer has a separate revision and the prior one still loads',()=>{
  const d=lessonInputs(),old=blankProject(d,'en',TUBE_FORMAT)
  assert.deepEqual(revisionFields(OBSERVER_FORMAT),[...revisionFields(TUBE_FORMAT),'observer'])
  assert.deepEqual(projectSetup(old,d.paired),old)
  assert.throws(()=>projectSetup({...old,observer:OBSERVER_DEFAULT},d.paired))
  const setup={...old,section:'observerLab',format:OBSERVER_FORMAT,observer:OBSERVER_EXAMPLES.restart}
  assert.deepEqual(projectSetup(setup,d.paired),setup)
  assert.throws(()=>projectSetup({...setup,observer:{...OBSERVER_DEFAULT,code:23}},d.paired))
})

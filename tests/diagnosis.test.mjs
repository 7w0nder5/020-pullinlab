import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {readFileSync} from 'node:fs'
import {prepareDiagnosis,diagnosisStudy,diagnosisReplay,diagnosisSettings,diagnosisCsv,diagnosisMapCsv,diagnosisBridges,DIAGNOSIS_DEFAULT,DIAGNOSIS_EXAMPLES} from '../src/diagnosis.mjs'
import {tubeInputs} from '../tools/tube-files.mjs'
import {blankProject,lessonInputs} from '../tools/lessons.mjs'
import {projectSetup,DIAGNOSIS_FORMAT,OBSERVER_FORMAT,revisionFields} from '../src/project.mjs'

const {orders}=tubeInputs(),data=prepareDiagnosis(orders)
const grid=readFileSync(new URL('../diagnosis/map.bin',import.meta.url))
const read=key=>diagnosisStudy(data,DIAGNOSIS_EXAMPLES[key])
const cli=(...args)=>spawnSync(process.execPath,[fileURLToPath(new URL('../tools/diagnosis.mjs',import.meta.url)),...args],
  {encoding:'utf8',maxBuffer:4*1024*1024})

test('diagnosis validates order, code and local index without coercion',()=>{
  for(const s of Object.values(DIAGNOSIS_EXAMPLES))assert.deepEqual(diagnosisSettings(s),s)
  for(const patch of [{order:'ab'},{code:8192},{code:1.1},{id:384},{id:-1},{id:'1'},{bit:1}])
    assert.throws(()=>diagnosisSettings({...DIAGNOSIS_DEFAULT,...patch}))
  for(const s of [null,[],{},Object.create(DIAGNOSIS_DEFAULT)])assert.throws(()=>diagnosisSettings(s))
})
test('both orders bind to the actual measurement timestamps',()=>{
  assert.deepEqual(data.AB.slice(0,3).map(r=>r.step),[1000,15000,1000])
  assert.deepEqual(data.BA.slice(0,3).map(r=>r.step),[15000,1000,15000])
  const readings=structuredClone(orders.BA.readings)
  readings[4][0]++
  assert.throws(()=>prepareDiagnosis({...orders,BA:{readings}}))
  assert.throws(()=>prepareDiagnosis({...orders,BA:{readings:readings.slice(1)}}))
})

test('projecting singleton endpoints includes both touching cells and clips the two stops',()=>{
  for(const r of data.AB.slice(0,2)){
    const support=Array.from({length:8192},(_,k)=>r.support(k))
    for(const x of [0,100,218800,221100,722000,778500,795900,799900,800000]){
      const bands=r.project([[x,x]])
      for(const [k,ranges] of support.entries()){
        const truth=ranges.some(([a,b])=>a<=x&&x<=b)
        if(bands.some(([a,b])=>a<=k&&k<=b)!==truth)assert.fail('endpoint '+x+' code '+k)
      }
    }
  }
})
test('a disconnected bridge maps to separate code runs when necessary',()=>{
  for(const r of data.BA.slice(0,2)){
    const ranges=[[0,5700],[652300,700000],[795000,800000]]
    const bands=r.project(ranges)
    assert.ok(bands.length>=2)
    for(let k=0;k<8192;k++){
      const truth=r.support(k).some(([x,y])=>ranges.some(([a,b])=>x<=b&&a<=y))
      assert.equal(bands.some(([a,b])=>a<=k&&k<=b),truth)
    }
  }
})
test('the first contradiction may arrive two readings after the edit',()=>{
  const r=read('late')
  assert.equal(r.firstConflict,134)
  assert.equal(data.AB[r.firstConflict].tick-r.tick,32)
  assert.equal(r.state,'multiple')
  assert.equal(r.bitState,'multiple')
  assert.deepEqual(r.bitRepairs.map(x=>[x.id,x.bit,x.corrected]),[[132,0,988],[132,2,985],[134,0,983]])
  assert.deepEqual(r.repairs.map(x=>x.bands),[[[984,988]],[[983,986]]])
  assert.equal(r.total,9)
})
test('only one of three compatible repairs restores the original',()=>{
  const results=[0,1,2].map(i=>diagnosisReplay(data,DIAGNOSIS_DEFAULT,i))
  assert.deepEqual(results.map(r=>r.differences),[[132],[],[132,134]])
  assert.ok(results.every(r=>r.reachable.length))
  for(const i of [3,-1,.5,'1'])assert.throws(()=>diagnosisReplay(data,DIAGNOSIS_DEFAULT,i))
})
test('a bit prior can make the solution unique even when word location is ambiguous',()=>{
  const r=read('unique')
  assert.equal(r.bitState,'unique')
  assert.equal(r.repairs.length,2)
  assert.equal(r.total,18)
  assert.equal(r.bitRepairs[0].corrected,1024)
})
test('locating a damaged reading does not always determine its original value',()=>{
  const r=read('located')
  assert.equal(r.state,'located')
  assert.equal(r.bitState,'located')
  assert.deepEqual(r.bitRepairs.map(x=>x.corrected),[1034,1042])
  assert.equal(r.total,24)
})
test('long-first starts retain local indices through every feasible one-bit correction',()=>{
  const r=read('seven')
  assert.equal(r.positions,2)
  assert.equal(r.bitRepairs.length,7)
  assert.equal(r.firstConflict,99)
  const results=r.bitRepairs.map((_,i)=>diagnosisReplay(data,r.settings,i))
  assert.equal(results.filter(q=>!q.differences.length).length,1)
})
test('an arbitrary 13-bit edit need not have a one-bit explanation',()=>{
  const r=read('range')
  assert.equal(r.firstConflict,130)
  assert.equal(r.bitState,'impossible')
  assert.equal(r.total,6)
  assert.equal(r.positions,0)
  assert.throws(()=>diagnosisReplay(data,r.settings,0))
})
test('invisible and unchanged inputs have different ground truth and no alarm',()=>{
  assert.equal(read('silent').state,'silent')
  assert.equal(read('clean').state,'clean')
  assert.equal(read('silent').bitRepairs.length,1141)
  assert.equal(read('silent').firstConflict,null)
  assert.equal(read('clean').total,5309)
  assert.equal(read('clean').repairs.length,384)
})
test('omitting first or last sample does not alter clock distances',()=>{
  for(const order of ['AB','BA'])for(const id of [0,383]){
    const rows=data[order]
    const r=diagnosisStudy(data,{order,id,code:8191})
    assert.equal(r.firstConflict,id)
    assert.deepEqual(r.repairs.map(x=>x.id),[id])
    assert.deepEqual(r.repairs[0].bands,diagnosisBridges(rows).codes[id])
  }
})
test('repair CSV counts distinct changed readings, ignoring unchanged words',()=>{
  for(const key of Object.keys(DIAGNOSIS_EXAMPLES)){
    const result=read(key)
    const rows=diagnosisCsv(result).trimEnd().split('\n').slice(1).map(s=>s.split(','))
    assert.equal(rows.length,result.total)
    assert.equal(rows.filter(row=>row[12]!=='').length,result.bitRepairs.length)
    assert.ok(rows.every(row=>row[10]!==row[11]))
    assert.equal(new Set(rows.map(row=>row[7]+'/'+row[11])).size,rows.length)
  }
})
test('map, CLI and direct replay use the same bit numbering',()=>{
  assert.equal(grid.length,9984)
  assert.equal(grid[132*13+2],1)
  assert.equal(grid[4992+99*13+1],1)
  assert.equal(cli('--csv').stdout,diagnosisCsv(read('late')))
  assert.equal(cli('--order','BA','--map','--csv').stdout,diagnosisMapCsv(data,'BA',grid.subarray(4992)))
  assert.equal(JSON.parse(cli('--bit','2').stdout).firstConflict,134)
  for(const args of [['--map'],['--code','0','--bit','1'],['--id','384'],['--bit','13'],['--case','toString']])
    assert.equal(cli(...args).status,2)
})
test('diagnosis settings round-trip in their own project revision',()=>{
  const d=lessonInputs(),old=blankProject(d,'en',OBSERVER_FORMAT)
  assert.deepEqual(revisionFields(DIAGNOSIS_FORMAT),[...revisionFields(OBSERVER_FORMAT),'diagnosis'])
  assert.deepEqual(projectSetup(old,d.paired),old)
  assert.throws(()=>projectSetup({...old,diagnosis:DIAGNOSIS_DEFAULT},d.paired))
  const setup={...old,section:'diagnosisLab',format:DIAGNOSIS_FORMAT,diagnosis:DIAGNOSIS_DEFAULT}
  assert.deepEqual(projectSetup(setup,d.paired),setup)
  assert.throws(()=>projectSetup({...setup,diagnosis:{...DIAGNOSIS_DEFAULT,code:undefined}},d.paired))
})

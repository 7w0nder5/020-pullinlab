import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,unlinkSync,rmdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {LESSONS,lessonValue} from '../src/lessons.mjs'
import {lessonProject} from '../src/project.mjs'
import {blankProject,lessonInputs} from '../tools/lessons.mjs'
import {BOOK_BYTES,BOOK_FORMAT,bookEntry,bookMatch,bookRecord,bookParse,bookVerify,
  bookJson,bookStats,bookCsv} from '../src/notebook.mjs'
import {sourceScope,scopeGroup} from '../tools/scope.mjs'

const data=lessonInputs(),start=blankProject(data,'en')
function sample(id,guess,phase){
  const p=lessonProject(start,id,data.paired)
  if(phase!==undefined)p.readout.phase=phase
  return bookEntry(p,guess,lessonValue(id,p,data))
}
const entries=[sample('04C',0,9),sample('01A',null),sample('46B',41),sample('45B',128)]

test('classification rounds estimates at the exercise precision and separates absent events',()=>{
  assert.equal(bookMatch('04C',4.181,4.18),'matched')
  assert.equal(bookMatch('04C',4.19,4.18),'different')
  assert.equal(bookMatch('04C',null,4.18),'blank')
  assert.equal(bookMatch('04C',0,null),'missing')
  assert.equal(bookMatch('04C',null,null),'missing')
  assert.throws(()=>bookMatch('04C',NaN,0))
  assert.throws(()=>bookMatch('04C',Infinity,0))
  assert.throws(()=>bookMatch('04C',0,Infinity))
  assert.throws(()=>bookMatch('bad',null,null))
})
test('new checks update the current exercise only and preserve the original project snapshot',()=>{
  const p=lessonProject(start,'04C',data.paired),r=bookEntry(p,4.18,4.18)
  p.readout.phase=10
  assert.equal(r.project.readout.phase,17)
  const result=bookRecord(entries,r)
  assert.equal(result.length,4)
  assert.equal(result[0].project.readout.phase,17)
  assert.equal(entries[0].project.readout.phase,9)
  assert.deepEqual(result.slice(1),entries.slice(1))
  assert.equal(bookVerify(r,data).reading,4.18)
})
test('an edited phase reproduces the changed lead and the null event',()=>{
  const changed=sample('04C',140.9,10)
  assert.equal(bookVerify(changed,data).reading,140.9)
  assert.equal(bookVerify(entries[0],data).reading,null)
  assert.equal(bookVerify(entries[0],data).guess,0)
  assert.equal(bookVerify(entries[0],data).outcome,'missing')
})
test('summary counts all four outcomes and selects the first unchecked exercise',()=>{
  assert.deepEqual(bookStats(entries),{total:LESSONS.length,next:'01B',
    count:{all:4,matched:1,different:1,blank:1,missing:1}})
  assert.equal(bookStats([]).next,'01A')
  assert.throws(()=>bookStats([...entries,entries[0]]))
})
test('notebook survives a full JSON round trip with estimates, missing events and active presets',()=>{
  const body=bookJson(entries)
  assert.equal(JSON.parse(body).format,BOOK_FORMAT)
  assert.deepEqual(bookParse(body).map(row=>bookVerify(row,data)),entries)
  assert.equal(bookJson(bookParse(body)),body)
  assert.deepEqual(bookParse(bookJson([])),[])
})
test('reject truncated, oversized and ambiguous records before simulation',()=>{
  assert.throws(()=>bookParse('{'))
  assert.throws(()=>bookParse(' '.repeat(BOOK_BYTES+1)))
  assert.throws(()=>bookParse('界'.repeat(Math.floor(BOOK_BYTES/3)+1)))
  const valid={format:BOOK_FORMAT,entries}
  for(const bad of [null,{},[],{...valid,extra:1},{...valid,format:'PullInLab/41'},
    {...valid,entries:{}},{...valid,entries:[...entries,entries[0]]},
    {...valid,entries:Array(LESSONS.length+1).fill(entries[0])}])
    assert.throws(()=>bookParse(JSON.stringify(bad)))
  for(const patch of [{id:'04D'},{guess:'0'},{reading:0},{outcome:'different'},{project:null},
     {project:{...entries[0].project,format:'PullInLab/40'}},{note:'x'}])
    assert.throws(()=>bookParse(JSON.stringify({format:BOOK_FORMAT,entries:[{...entries[0],...patch}]})))
})
test('recompute the reading even when a changed value and changed estimate still agree',()=>{
  const bad=structuredClone(entries[2])
  bad.guess=bad.reading=42
  const [parsed]=bookParse(bookJson([bad]))
  assert.throws(()=>bookVerify(parsed,data),/Reading mismatch/)
  const invalid=structuredClone(entries[0])
  invalid.project.readout.phase=32
  assert.throws(()=>bookVerify(invalid,data))
})
test('CSV keeps a zero estimate distinct from a missing event and retains displayed precision',()=>{
  const lines=bookCsv(entries).trim().split('\r\n')
  assert.equal(lines.length,5)
  assert.equal(lines[1],'04C,phaseLab,0,,4.18,2,"ns",missing')
  assert.equal(lines[2],'01A,experiment,,28.25,28.25,2,"%",blank')
  assert.equal(lines[3],'46B,ratioLab,41,41,41,0,"",matched')
})
test('the complete catalog can be exported, independently replayed and resumed',()=>{
  const rows=LESSONS.map(x=>sample(x.id,x.expected))
  const saved=bookJson(rows)
  assert(Buffer.byteLength(saved)<BOOK_BYTES)
  const valid=bookParse(saved).map(row=>bookVerify(row,data))
  assert.equal(bookStats(valid).count.matched,LESSONS.length)
  assert.equal(bookStats(valid).next,null)
  assert.equal(valid.length,new Set(valid.map(r=>r.id)).size)
})
test('notebook CLI refuses all exports if a later record fails',()=>{
  const path=fileURLToPath(new URL('../tools/notebook.mjs',import.meta.url))
  const dir=mkdtempSync(join(tmpdir(),'pullinlab-book-'))
  const file=join(dir,'book.json')
  const call=(...args)=>spawnSync(process.execPath,[path,file,...args],{encoding:'utf8'})
  try{
    writeFileSync(file,bookJson(entries))
    const help=spawnSync(process.execPath,[path,'--help'],{encoding:'utf8'})
    assert.equal(help.status,0)
    assert.match(help.stdout,/--routes/)
    assert.deepEqual(JSON.parse(call().stdout),bookStats(entries))
    assert.equal(call('--csv').stdout,bookCsv(entries))
    const routes=JSON.parse(call('--routes').stdout)
    assert.equal(routes.length,8)
    assert.equal(routes.reduce((n,r)=>n+r.checked,0),entries.length)
    assert.equal(routes.at(-1).checked,2)
    assert.equal(routes.at(-1).next,'39A')
    assert.equal(call('--routes','--csv').status,2)
    assert.equal(call('--routes','--project','04C').status,2)
    assert.deepEqual(JSON.parse(call('--project','04C').stdout),entries[0].project)
    assert.equal(call('--project','02B').status,2)
    const changed=structuredClone(entries)
    changed.at(-1).reading=0
    writeFileSync(file,bookJson(changed))
    for(const args of [[],['--csv'],['--routes'],['--project','04C']]){
      const res=call(...args)
      assert.equal(res.status,2)
      assert.equal(res.stdout,'')
    }
  }finally{unlinkSync(file);rmdirSync(dir)}
})
test('source accounting excludes generated output, binary assets and data',()=>{
  assert.equal(scopeGroup('docs/index.html'),null)
  assert.equal(scopeGroup('fpga/generated.vh'),null)
  assert.equal(scopeGroup('web/index.html'),'interface')
  assert.equal(scopeGroup('tests/ratio.test.mjs'),'tests')
  assert.equal(scopeGroup('stress/control.gz'),null)
  assert.equal(scopeGroup('ratio/proof.ys'),'logic')
  assert.equal(scopeGroup('docs/ratio.md'),'manual')
  const report=sourceScope(fileURLToPath(new URL('../',import.meta.url)))
  assert.equal(report.name,'pullinlab')
  for(const k of ['files','nonblank','bytes']){
    assert.equal(report.stats.source[k],['tools','model','logic','tests','interface']
      .reduce((n,key)=>n+report.stats[key][k],0))
  }
})

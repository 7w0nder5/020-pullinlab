import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {fileURLToPath} from 'node:url'
import {archivedLimits} from '../guard/generate.mjs'
import {guardLookup} from '../guard/model.mjs'
import {foldTag,foldEncode,foldLookup,FOLD_COLUMNS} from '../fold/model.mjs'
import {solveFold,collisions} from '../fold/search.mjs'
import {verifyFold,recount} from '../fold/audit.mjs'
import {FOLD_DEFAULT,FOLD_EXAMPLES,FOLD_TAPS,foldSettings,foldColumns,foldStudy,foldFirst,foldSupportCsv} from '../src/fold.mjs'
import {projectSetup,revisionFields,FOLD_FORMAT,GUARD_FORMAT} from '../src/project.mjs'
import {lessonInputs,blankProject} from '../tools/lessons.mjs'

const bounds=archivedLimits()
const study=key=>foldStudy(bounds,FOLD_EXAMPLES[key])
const cli=fileURLToPath(new URL('../tools/fold.mjs',import.meta.url))
const run=(...args)=>execFileSync(process.execPath,[cli,...args],{encoding:'utf8'})

test('the search eliminates all supports with the minimum wiring count in the fixed layout',()=>{
  const {total,direct,fourteen,fifteen,blocked,forced}=solveFold()
  assert.deepEqual([total,direct,forced.length],[1085,189,13])
  assert.equal(blocked.flat().length,33)
  assert.equal(fourteen.nodes,80394)
  assert.equal(fourteen.found,false)
  assert.deepEqual(fifteen.columns,FOLD_COLUMNS)
  assert.equal(FOLD_TAPS.length,15)
  assert.equal(Math.max(...fifteen.counts),2)
  for(const {value,tag} of collisions())assert.notEqual(foldTag(value),tag)
})
test('every single broken connection creates a weight-four alias',()=>{
  const rows=collisions()
  assert.deepEqual(foldColumns(32767),FOLD_COLUMNS)
  const n=FOLD_TAPS.map((_,i)=>{
    const columns=foldColumns(32767^(1<<i))
    return rows.filter(r=>foldTag(r.value,columns)===r.tag).length
  })
  assert.deepEqual(n,[4,4,3,4,4,4,4,3,5,3,5,5,2,2,4])
})
test('linearity and clean words hold on the entire populated table',()=>{
  for(const [i,v] of bounds.entries()){
    const other=(i+1)%bounds.length
    assert.equal(foldEncode(i,v)^foldEncode(other,bounds[other]),foldEncode(i^other,v^bounds[other]))
    const decoded=foldLookup(bounds,i,i,v,0)
    assert(decoded.proved&&decoded.limit===v&&decoded.tag===i)
    assert.equal(decoded.status,0)
    assert.equal(foldLookup(bounds,i,i,v+1,0).proved,false)
  }
})
test('all single bit errors repair to the entire stored word',()=>{
  for(const [i,v] of bounds.entries())for(let k=0;k<31;k++){
    const r=foldLookup(bounds,i,i,v,1<<k)
    assert(r.status===1&&r.proved&&r.limit===v&&r.word===r.repaired)
  }
})
test('the direct triple and quadruple false passes become tag mismatches',()=>{
  for(const key of ['triple','quad']){
    const {mixed,direct}=study(key)
    assert(direct.overclaim&&!mixed.overclaim)
    assert.deepEqual([direct.decoded.limit,mixed.decoded.limit,mixed.decoded.tag],[9959,0,679])
    assert.deepEqual([direct.minimum,mixed.minimum],[4,6])
    assert.deepEqual([direct.falsePass,mixed.falsePass],[37,0])
    assert.equal(foldFirst(study(key)),null)
  }
})
test('all triples and quadruples at request 935 agree with the voltage-difference enumeration',()=>{
  for(const key of ['triple','cut','other']){
    const s=study(key),{request,source,mv}=s.settings
    const result=[0,0,0,0]
    for(let i=0;i<29;i++)for(let j=i+1;j<30;j++)for(let k=j+1;k<31;k++){
      const mask=(1<<i)|(1<<j)|(1<<k)
      const r=foldLookup(bounds,request,source,mv,mask,s.columns)
      if(r.status<2)result[0]++
      if(r.proved)result[1]++
      for(let n=k+1;n<31;n++){
        const q=foldLookup(bounds,request,source,mv,mask|(1<<n),s.columns)
        if(q.status<2)result[2]++
        if(q.proved)result[3]++
      }
    }
    const {valid,falsePass}=s.mixed
    assert.deepEqual(result,[4*valid,4*falsePass,valid,falsePass])
  }
})
test('removing all taps exactly recovers the direct memory layout',()=>{
  const columns=foldColumns(0)
  for(const s of Object.values(FOLD_EXAMPLES)){
    const {request,source,mv,flips}=s
    const {stored,...folded}=foldLookup(bounds,request,source,mv,flips,columns)
    assert.deepEqual(folded,guardLookup(bounds,request,source,mv,flips))
  }
})
test('one removed wire restores the frame 5 failure and the replayable alias',()=>{
  const x=study('cut'),mask=foldFirst(x)
  assert.equal(x.mixed.supports.length,4)
  assert.equal(x.mixed.falsePass,1)
  assert.equal(mask,1073741848)
  assert(foldLookup(bounds,935,935,9958,mask,x.columns).proved)
})
test('same-address five and six flips expose the distance bound',()=>{
  for(const key of ['five','six']){
    const x=study(key)
    assert(x.mixed.overclaim)
    assert.equal(x.mixed.decoded.limit,9959)
    assert.equal(x.mixed.decoded.status,key==='five'?1:0)
  }
})
test('a wrong address and three flips can match a valid request',()=>{
  const {mixed}=study('other')
  assert(mixed.overclaim)
  assert.deepEqual([mixed.minimum,mixed.decoded.limit,mixed.decoded.tag],[4,11109,935])
  assert.equal(mixed.falsePass,3)
  for(let a=0;a<31;a++)for(let b=a;b<31;b++)
    assert.equal(foldLookup(bounds,935,951,0,(1<<a)|(1<<b)).proved,false)
})
test('across-address tradeoff is retained in the independent native count table',()=>{
  const {table,higher,lower}=recount()
  assert.equal(table.split('\n')[936],'935,9957,148,304,37,76,0,356,0,89')
  assert.deepEqual([higher,lower],[1050,361])
  assert.equal(run('--csv','--all'),table)
})
test('two simulation traces, placement and minimum-distance evidence verify together',()=>{
  const x=verifyFold()
  assert.equal(x.outputs,1085958)
  assert.equal(x.edges,32168)
})
test('the CLI emits four-position supports and rejects malformed wiring and requests',()=>{
  const csv=foldSupportCsv(study('cut'))
  assert.equal(csv.trim().split('\n').length,194)
  assert.equal(run('--case','cut','--csv'),csv)
  assert.equal(JSON.parse(run('--request','400')).settings.source,400)
  for(const args of [['--case','constructor'],['--request','1422'],['--source','00'],['--flips','-1'],
    ['--taps','32768'],['--all'],['--csv','--all','--mv','9957']])
    assert.equal(spawnSync(process.execPath,[cli,...args]).status,2)
})
test('settings validate all integer ranges and fields',()=>{
  for(const patch of [{taps:32768},{source:1422},{flips:2**31},{extra:0},{request:0.5},{mv:12001}])
    assert.throws(()=>foldSettings({...FOLD_DEFAULT,...patch}))
  assert.throws(()=>foldColumns(-1))
  assert.throws(()=>foldEncode(2048,0))
})
test('project revision 35 remembers all taps and the source address',()=>{
  const d=lessonInputs(),old=blankProject(d,'en',GUARD_FORMAT)
  assert.deepEqual(revisionFields(FOLD_FORMAT),[...revisionFields(GUARD_FORMAT),'fold'])
  assert.deepEqual(projectSetup(old,d.paired),old)
  assert.throws(()=>projectSetup({...old,fold:FOLD_DEFAULT},d.paired))
  const setup={...old,section:'foldLab',format:FOLD_FORMAT,fold:FOLD_EXAMPLES.other}
  assert.deepEqual(projectSetup(setup,d.paired),setup)
  assert.throws(()=>projectSetup({...setup,fold:{...FOLD_DEFAULT,taps:0.1}},d.paired))
})

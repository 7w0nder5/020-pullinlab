import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {stressArchive,inspectStress,stressScenarios} from '../stress/evidence.mjs'
import {stressBlock,stressCommitted,stressPacked,stressCsv} from '../src/stress.mjs'
import {WITNESS_OUTPUTS} from '../src/witness.mjs'
import {ENDURANCE_DEFAULT,ENDURANCE_EXAMPLES,enduranceSettings,prepareEndurance,enduranceBlock,enduranceStudy,enduranceOffset,enduranceTicksCsv,enduranceMinutesCsv} from '../src/endurance.mjs'
import {enduranceInputs} from '../tools/endurance-files.mjs'
import {blankProject,lessonInputs} from '../tools/lessons.mjs'
import {projectSetup,ENDURANCE_FORMAT,DIAGNOSIS_FORMAT,revisionFields} from '../src/project.mjs'

const run=enduranceInputs(),archive=stressArchive('control')
const read=name=>enduranceStudy(run,ENDURANCE_EXAMPLES[name])
const cli=(...args)=>spawnSync(process.execPath,[fileURLToPath(new URL('../tools/endurance.mjs',import.meta.url)),...args],
  {encoding:'utf8',maxBuffer:4*1024*1024})

test('completed offsets are bounded separately on even and odd progressions',()=>{
  for(const s of Object.values(ENDURANCE_EXAMPLES))assert.deepEqual(enduranceSettings(s),s)
  assert.equal(stressCommitted(run.counts,555932096),true)
  assert.equal(stressCommitted(run.counts,555932098),false)
  assert.equal(stressCommitted(run.counts,555932099),true)
  assert.equal(stressCommitted(run.counts,563684383),true)
  assert.equal(stressCommitted(run.counts,563684385),false)
  for(const patch of [{profile:'Control'},{profile:'selftest'},{tick:2048},{tick:'1'},{offset:1.25},
    {offset:-1},{offset:555932098},{thread:0}])assert.throws(()=>enduranceSettings({...ENDURANCE_DEFAULT,...patch}))
  assert.throws(()=>enduranceBlock(run,555932098))
})

test('partial residue periods accurately count a nonuniform thread split',()=>{
  for(const counts of [[1,5],[19,34],[33,13,55,12,11,8]]){
    const observed=new Array(16).fill(0)
    for(const [j,n] of counts.entries())for(let k=0;k<n;k++)observed[(j+k*counts.length)%16]++
    assert.deepEqual(stressScenarios(counts),observed)
  }
  assert.equal(stressScenarios(run.counts).reduce((a,b)=>a+b),559808241)
})

test('minute evidence separates resumed CPU time from wall and active time',()=>{
  const s=inspectStress('control')
  assert.equal(s.log.length,300)
  assert.equal(s.cpu,35843.09375)
  assert.equal(s.gapSeconds,361)
  assert.equal(s.last.activeWallSeconds,18000.0496987)
  assert.equal(s.last.stats.cycles,1146487277568)
  assert.deepEqual(run.minutes.filter(r=>r.resumed).map(r=>r.minute),[11])
  assert.equal(run.minutes.reduce((n,r)=>n+r.increment,0),s.last.stats.cycles)
})

test('bad checkpoint counters, digests and coverage cannot pass the final reconciliation',()=>{
  for(const key of ['281475532642754','277966049','16983254421872867155','569274468352','312711805']){
    assert.ok(archive.checkpoint.includes(key))
    assert.throws(()=>inspectStress('control',{...archive,checkpoint:archive.checkpoint.replace(key,'1')}))
  }
})

test('reject dropped minutes, wrong mutation ticks, reordered evidence and missing wire data',()=>{
  const rows=archive.raw.trim().split(/\r?\n/)
  assert.throws(()=>inspectStress('control',{...archive,raw:rows.slice(1).join('\n')}))
  assert.throws(()=>inspectStress('control',{...archive,raw:rows.toReversed().join('\n')}))
  assert.throws(()=>inspectStress('control',{...archive,mutation:archive.mutation.replace('"physicalTickInBlock":2','"physicalTickInBlock":1')}))
  assert.throws(()=>prepareEndurance('control',run.minutes,run.wire.subarray(3)))
  assert.throws(()=>prepareEndurance('control',run.minutes.slice(0,-1),run.wire))
})

test('all 600 minute boundary selections are distinct and belong to the correct worker',()=>{
  assert.equal(run.selections.length,616)
  for(const m of run.minutes)for(const t of [0,1]){
    const offset=enduranceOffset(run,m.minute,t)
    assert.equal(offset%2,t)
    assert.equal(run.selections[16+2*(m.minute-1)+t],offset)
    assert.equal(stressCommitted(m.threadBlocks,offset),true)
    if(m.minute>1)assert.equal(stressCommitted(run.minutes[m.minute-2].threadBlocks,offset),false)
  }
  for(const args of [[0,0],[301,1],[2,-1],[2,2]])assert.throws(()=>enduranceOffset(run,...args))
})

test('first and last 64-bit counters preserve adjacent integer ticks as strings',()=>{
  const last=read('last')
  assert.equal(last.counter,'9223373191280394239')
  assert.equal(last.block.block,'281475540395039')
  assert.equal(last.row.accepted,1790)
  assert.equal(last.block.stats.outputDigest,'cc6fbc137cbe1cdd')
  const b=stressBlock('control',0)
  assert.equal(b.origin,'9223372036854775808')
  assert.equal(stressCsv(b).split('\n')[2].split(',')[4],'9223372036854775809')
  assert.throws(()=>stressBlock('control',2**47))
  assert.throws(()=>stressBlock('selftest',2**40))
})
test('controller input packing and output packing follow the original block contract',()=>{
  const b=read('delay').block
  assert.equal(stressPacked(b.rows[0])[0],0x30007n)
  assert.equal(stressPacked(b.rows[2])[1],97n)
  assert.equal(b.stats.inputDigest,'56eab2736f030f27')
  assert.equal(b.stats.outputDigest,'3569be66bf2e93a8')
  assert.deepEqual(b.events,[0,1,2,294,513])
})
test('delay 511 advances through invalid samples while the accepted count pauses',()=>{
  const {block,row,rtl}=read('delay')
  assert.equal(row.accepted,449)
  assert.equal(row.cut_active,1)
  assert.equal(row.due-1,513)
  assert.equal(block.rows[512].cut_active,0)
  assert.equal(rtl.cut_active,1)
  assert.equal(block.rows.slice(2,514).filter(r=>!r.valid).length,63)
  for(const key of WITNESS_OUTPUTS)assert.equal(rtl[key],row[key])
})
test('the accepted index saturates at 255 before overflow',()=>{
  const i=read('index'),o=read('overflow')
  assert.deepEqual([i.row.accepted,i.row.first_index,i.row.overflow],[256,255,0])
  assert.deepEqual([o.row.accepted,o.row.alarm,o.row.overflow],[257,0,1])
  assert.equal(o.block.rows[259].first_index,255)
})
test('capture at 4096, rearm cancellation and fresh zero threshold follow their block schedules',()=>{
  const h=read('sixteen'),a=read('rearm'),f=read('newFrame')
  assert.equal(h.row.run_length,16)
  assert.equal(h.row.activeThreshold,4096)
  assert.equal(a.block.rows[2].due-1,513)
  assert.equal(a.row.cut_active,0)
  assert.equal(a.row.due,null)
  assert.deepEqual([f.row.activeThreshold,f.row.sample,f.row.first_trip,f.row.cut_active],[0,0,1,1])
})
test('all 17 packed RTL bits and the enclosing sample length are checked',()=>{
  const wire=Uint8Array.from(run.wire)
  const base=(2*2048+513)*3
  for(let bit=0;bit<17;bit++){
    const index=base+(bit>>3)
    wire[index]^=1<<(bit%8)
    assert.throws(()=>enduranceBlock({...run,wire},2),/RTL mismatch/)
    wire[index]^=1<<(bit%8)
  }
})
test('a recomputed block outside the hardware subset leaves hardware columns empty',()=>{
  const s=enduranceStudy(run,{...ENDURANCE_DEFAULT,offset:16})
  assert.equal(s.rtl,null)
  assert.equal(s.block.matched,false)
  assert.equal(s.block.slot,-1)
  const lines=enduranceTicksCsv(s).trimEnd().split('\n')
  assert.equal(lines.length,2049)
  assert.ok(lines.slice(1).every(line=>line.endsWith(',,,,,,')))
})
test('a cached block cannot cross into a different evidence object',()=>{
  const s=read('delay')
  const next=enduranceStudy(run,{...s.settings,tick:512},s.block)
  assert.equal(s.block,next.block)
  assert.equal(next.rtl.cut_active,0)
  assert.equal(enduranceStudy({...run,wire:null},s.settings,s.block).rtl,null)
})
test('CSV and command line retain wire evidence, minute counters and worker boundaries',()=>{
  assert.equal(cli('--csv').stdout,enduranceTicksCsv(read('delay')))
  assert.equal(cli('--minutes','--csv').stdout,enduranceMinutesCsv(run))
  assert.equal(JSON.parse(cli('--minute','300','--thread','1','--tick','2047').stdout).counter,'9223373191280394239')
  for(const args of [['--minutes'],['--minute','1'],['--offset','555932098'],['--case','toString'],['--tick','01']])
    assert.equal(cli(...args).status,2)
})
test('archived stress offsets have strict bounds in the project and load alongside previous formats',()=>{
  const d=lessonInputs(),old=blankProject(d,'en',DIAGNOSIS_FORMAT)
  assert.deepEqual(revisionFields(ENDURANCE_FORMAT),[...revisionFields(DIAGNOSIS_FORMAT),'endurance'])
  assert.deepEqual(projectSetup(old,d.paired),old)
  assert.throws(()=>projectSetup({...old,endurance:ENDURANCE_DEFAULT},d.paired))
  const setup={...old,section:'enduranceLab',format:ENDURANCE_FORMAT,endurance:ENDURANCE_EXAMPLES.last}
  assert.deepEqual(projectSetup(setup,d.paired),setup)
  assert.throws(()=>projectSetup({...setup,endurance:{...ENDURANCE_DEFAULT,offset:555932098}},d.paired))
})

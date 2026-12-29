import {test} from 'node:test'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {execFileSync,spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {UART_FRAMES} from '../src/uart.mjs'
import {FAULT_DEFAULT,faultSettings,faultStudy,faultGrid,groupDifference,faultNext,faultGridCsv,faultGroupCsv} from '../src/faults.mjs'
import {revisionFields,projectSetup,parseFragment,projectFragment,LINK_FORMAT,FAULT_FORMAT} from '../src/project.mjs'
import {blankProject,lessonInputs} from '../tools/lessons.mjs'
import {verifyFaults} from '../validation/faults.mjs'

const cli=fileURLToPath(new URL('../tools/faults.mjs',import.meta.url))
const bytes=readFileSync(new URL('../fpga/expected.bin',import.meta.url))
const copy=bytes.slice().toString('hex')
const grid=faultGrid(bytes)
const edit=changes=>faultStudy(bytes,{...FAULT_DEFAULT,...changes})

test('fault controls use a zero-based record, byte offset, bit and Boolean scope',()=>{
  assert.deepEqual(faultSettings(FAULT_DEFAULT),FAULT_DEFAULT)
  assert.notEqual(faultSettings(FAULT_DEFAULT),FAULT_DEFAULT)
  for(const value of [null,[],Object.create(FAULT_DEFAULT),{...FAULT_DEFAULT,Bit:0}])
    assert.throws(()=>faultSettings(value))
  for(const change of [{frame:5120},{frame:-1},{frame:1.5},{offset:16},{offset:-1},{bit:8},{bit:-1},
    {bit:NaN},{bit:'1'},{repeat:0},{offset:undefined}])assert.throws(()=>edit(change))
  assert.throws(()=>faultStudy(bytes.subarray(1)))
  assert.throws(()=>faultGrid([]))
})
test('only eight of the 128 positions ever pass the parser after a single-bit edit',()=>{
  assert.deepEqual(grid.totals,{fields:614556,order:17384,mismatch:23420,consistent:0})
  assert.deepEqual(grid.cells.filter(c=>c.mismatch).map(c=>[c.offset,c.bit,c.mismatch]),[
    [12,0,3880],[12,1,1320],[12,2,1240],[15,0,4820],[15,1,4110],[15,2,2890],[15,3,1320],[15,4,3840]])
  for(const c of grid.cells)assert.equal(c.fields+c.order+c.mismatch+c.consistent,UART_FRAMES)
  assert.equal(grid.results.length,3*655360)
})
test('first-slot corruption becomes visible at slot one, even with nine changed comparisons',()=>{
  const s=edit({})
  assert.equal(s.action,'mismatch')
  assert.equal(s.first,1)
  assert.equal(s.mask,2)
  assert.equal(s.selected.source[15],15)
  assert.equal(s.selected.edited[15],14)
  assert.deepEqual(s.rows.map(r=>r.difference),[0,2,2,2,2,2,2,2,2,2])
  assert.equal(s.rows.filter(r=>r.changed).length,1)
  assert.equal(bytes.toString('hex'),copy)
})
test('the closing record is part of the decision and delay-dependent fields are ignored',()=>{
  const a=edit({frame:9})
  assert.equal(a.first,9)
  assert.equal(a.rows[8].mask,0)
  assert.equal(a.rows[9].mask,2)
  assert.notEqual(a.rows[8].fields[6],a.rows[0].fields[6])
  assert.notEqual(a.rows[8].fields[8],a.rows[0].fields[8])
  assert.equal(groupDifference(a.rows[0].fields,a.rows[8].fields),0)
  assert.equal(edit({frame:7,offset:12}).mask,1)
})
test('five independent signature fields produce orthogonal mask bits',()=>{
  const a=edit({}).selected.original
  for(const [i,mask] of [[7,1],[10,2],[5,4],[9,8],[8,16],[6,0]]){
    const b=a.slice()
    b[i]^=1
    assert.equal(groupDifference(a,b),mask)
    assert.equal(groupDifference(b,a),mask)
  }
  const b=a.slice()
  for(const i of [7,10,5,9,8])b[i]^=1
  assert.equal(groupDifference(a,b),31)
})
test('a common change can leave every signature in agreement',()=>{
  const s=edit({repeat:true})
  assert.equal(s.action,'consistent')
  assert.equal(s.first,null)
  assert.equal(s.mask,0)
  assert.ok(s.rows.every(r=>r.changed&&r.original[10]===15&&r.fields[10]===14&&r.code===0))
  assert.equal(bytes.toString('hex'),copy)
})
test('a parser error discards the group and subsequent records are not counted',()=>{
  for(const [offset,bit,code] of [[12,1,4],[5,0,5]]){
    const s=edit({offset,bit,repeat:true,frame:8})
    assert.deepEqual(s.error,{slot:0,index:0,position:23,code})
    assert.equal(s.mask,null)
    assert.equal(s.selected.consumed,false)
    assert.equal(s.rows[1].code,null)
    assert.equal(s.rows.filter(r=>r.consumed).length,1)
  }
  assert.equal(edit({frame:5119,offset:0,bit:7}).error.position,81927)
})
test('next accepted edit respects bit selection and wraps around',()=>{
  assert.equal(faultNext(grid,{...FAULT_DEFAULT,offset:12,bit:1}),420)
  assert.equal(faultNext(grid,{...FAULT_DEFAULT,offset:4}),null)
  assert.equal(faultNext(grid,{...FAULT_DEFAULT,frame:5119}),0)
  assert.equal(faultNext(grid,FAULT_DEFAULT),1)
})
test('map acceleration agrees with complete ten-record parsing across groups and slots',()=>{
  let n=0
  for(let f=0;f<5120;f+=37)for(let j=0;j<128;j++){
    const {mask,first,error}=edit({frame:f,offset:j>>3,bit:j&7})
    const k=(f*128+j)*3
    assert.equal(grid.results[k],error?.code??0)
    assert.equal(grid.results[k+1],mask??0)
    assert.equal(grid.results[k+2],first??0)
    n++
  }
  assert.equal(n,17792)
})
test('a changed reference group invalidates the single-edit acceleration',()=>{
  const x=Buffer.from(bytes)
  x[23]^=1
  assert.throws(()=>faultGrid(x),/Inconsistent source group/)
  x[8]^=1
  assert.throws(()=>faultGrid(x),/Invalid source frame/)
  assert.throws(()=>faultStudy(x))
  assert.equal(bytes.toString('hex'),copy)
})
test('offline RTL evidence covers every single fault and eight physical input sequences',()=>{
  assert.deepEqual(verifyFaults(),{faultBits:655360,groupDisagreements:23420,consistencyCases:8,consistencyEvents:5742})
})
test('CLI exports exact counts and keeps unprocessed records distinct from zero errors',()=>{
  const call=(...args)=>execFileSync(process.execPath,[cli,...args],{encoding:'utf8'})
  assert.deepEqual(JSON.parse(call('--grid')).totals,grid.totals)
  assert.equal(call('--csv','--grid'),faultGridCsv(grid))
  assert.equal(call('--csv','--repeat'),faultGroupCsv(edit({repeat:true})))
  assert.equal(JSON.parse(call('--frame','9')).first,9)
  const lines=call('--csv','--offset','0').trimEnd().split('\r\n').map(s=>s.split(','))
  assert.equal(lines.length,11)
  assert.ok(lines.every(l=>l.length===22))
  assert.deepEqual(lines[1].slice(8,12),['1','4','',''])
  assert.deepEqual(lines[2].slice(8,12),['0','','',''])
  for(const args of [['--grid','--repeat'],['--frame','5120'],['--bit','00'],['--offset','1.0'],['--bit','-1']])
    assert.equal(spawnSync(process.execPath,[cli,...args]).status,2)
})
test('all project revisions round-trip strictly and v19 keeps repeat edits local',()=>{
  const d=lessonInputs()
  for(let i=1;i<=19;i++){
    const format='PullInLab/'+i
    const initial=blankProject(d,'en',format)
    const fields=revisionFields(format)
    assert.ok(Object.isFrozen(fields))
    assert.deepEqual(Object.keys(initial).sort(),[...fields].sort())
    assert.deepEqual(parseFragment(projectFragment(initial,d.paired),d.paired),initial)
    const reduced=structuredClone(initial)
    delete reduced[fields.at(-1)]
    assert.throws(()=>projectSetup(reduced,d.paired))
  }
  assert.throws(()=>revisionFields('PullInLab/019'))
  const p=blankProject(d,'en',FAULT_FORMAT)
  p.section='faultLab'
  p.fault={frame:5119,offset:15,bit:7,repeat:true}
  assert.deepEqual(projectSetup(p,d.paired),p)
  assert.throws(()=>projectSetup({...p,format:LINK_FORMAT},d.paired))
  assert.deepEqual(blankProject(d).fault,FAULT_DEFAULT)
})

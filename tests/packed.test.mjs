import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {readPacked,packedEdges} from '../packed/read.mjs'
import {PACKED_PROFILES,packedAddress,packedLookup,packedPacket} from '../packed/model.mjs'
import {overlapPack} from '../packed/generate.mjs'
import {packedTransitions} from '../packed/audit.mjs'
import {PACKED_DEFAULT,PACKED_EXAMPLES,packedSettings,packedStudy,packedFrame,packedCsv,packedBlockCsv} from '../src/packed.mjs'
import {projectSetup,revisionFields,PACKED_FORMAT,PORT_FORMAT} from '../src/project.mjs'
import {lessonInputs,blankProject} from '../tools/lessons.mjs'

const data=readPacked()
const view=s=>packedStudy(data,typeof s==='string'?PACKED_EXAMPLES[s]:s)
const base=view('edge')
const cli=fileURLToPath(new URL('../tools/packed.mjs',import.meta.url))
const run=(...args)=>execFileSync(process.execPath,[cli,...args],{encoding:'utf8'})

test('addresses preserve the right endpoint of all 1024 blocks and keep zero separate',()=>{
  for(let i=0;i<8;i++){
    assert.deepEqual(packedAddress(i,0),{block:i*128,prefix:0})
    for(let j=0;j<128;j++){
      const block=i*128+j
      assert.deepEqual(packedAddress(i,j*64+1),{block,prefix:1})
      assert.deepEqual(packedAddress(i,j*64+64),{block,prefix:64})
    }
  }
})
test('every bit plane expands back to the same monotone transition table',()=>{
  let count=0
  for(let profile=0;profile<8;profile++){
    let prev=24000
    for(let j=0;j<128;j++){
      const {slots,query:q}=view({...PACKED_DEFAULT,profile,width:j*64+1})
      assert.equal(q.base,prev)
      for(const r of slots){
        assert.equal(prev-r.limit,q.bias+r.extra)
        assert.equal(packedLookup(data,profile,r.width,r.limit).limit,r.limit)
        prev=r.limit
        count++
      }
    }
  }
  assert.equal(count,65536)
})
test('the boundary case splits 842 mV into 768 baseline and 74 weighted decrements',()=>{
  const {query:q,at}=base
  assert.equal(q.base,15603)
  assert.equal(q.bias*q.prefix,768)
  assert.deepEqual(q.items.map(r=>r.ones),[3,10,15,8,13,6,0,0])
  assert.equal(q.items.reduce((v,r)=>v+(r.ones<<r.plane),0),74)
  assert.equal(at.value,14773)
  assert.equal(q.limit,14761)
  assert(q.proved&&!view({...PACKED_DEFAULT,mv:14762}).query.proved)
})
test('one more tick changes block, prefix and pass result',()=>{
  const {query:q}=view('next')
  assert.equal(q.base,base.query.limit)
  assert.equal(q.prefix,1)
  assert.equal(q.limit,14748)
  assert(!q.proved&&!q.invalid)
  assert(q.items.filter(r=>r.quarter>0).every(r=>r.size===0&&r.masked===0))
})
test('a clipped block reaches the longest legal response and counts only the active prefix',()=>{
  const {query:q,cycles}=view('long')
  assert.equal(q.limit,23967)
  assert.equal(q.depth,6)
  assert.equal(q.latency,26)
  assert.deepEqual(q.items.slice(0,4).map(r=>r.size),[16,1,0,0])
  assert(cycles.slice(0,-1).every(r=>!r.ready&&!r.response&&!r.proved))
  assert(cycles.at(-1).ready&&cycles.at(-1).proved&&cycles.at(-1).response)
})
test('zero width and constant blocks require no residual reads',()=>{
  for(const width of [0,1,64]){
    const {query:q,at}=view({...PACKED_DEFAULT,width,mv:24000})
    assert(q.proved&&q.limit===24000&&q.items.length===0&&q.latency===1)
    assert.equal(at.tick,1)
  }
})
test('valid endpoints and invalid hardware words are distinct',()=>{
  assert.equal(view('last').query.limit,6712)
  assert(view('last').query.proved)
  for(const [w,v] of [[8193,0],[16383,24000],[0,24001],[0,32767]]){
    const {query:q,at}=view({...PACKED_DEFAULT,width:w,mv:v})
    assert(q.invalid&&at.rejected&&!q.proved)
    assert.equal(q.limit,0)
    assert.equal(q.latency,1)
  }
})
test('configuration names and integer bus widths are strict',()=>{
  assert.equal(PACKED_PROFILES.length,8)
  for(const patch of [{profile:8},{width:16384},{mv:32768},{cursor:27},{frame:512},{frame:'2'},{width:2.5},{other:0}]){
    assert.throws(()=>packedSettings({...PACKED_DEFAULT,...patch}))
  }
  assert.throws(()=>packedAddress(0,-1))
  assert.throws(()=>packedLookup(data,1,0,32768))
  assert.throws(()=>packedFrame(data,-1))
})
test('overlap packing preserves all subsequences, duplicate words and zero-length streams',()=>{
  const input=[[],['1000','2000','3000'],['3000','4000'],['2000'],['1000','2000','3000'],['4000','4000']]
  const {words,offsets}=overlapPack(input)
  for(const [i,seq] of input.entries())assert.deepEqual(words.slice(offsets[i],offsets[i]+seq.length),seq.map(v=>parseInt(v,16)))
  assert.equal(words.length,5)
})
test('shared words have a complete list of referring blocks',()=>{
  const refs=new Uint16Array(data.words.length)
  for(const b of data.blocks)for(let i=0;i<b.depth*4;i++)refs[b.offset+i]++
  assert.equal(Math.max(...refs),8)
  assert.equal(refs.filter(n=>n>1).length,809)
  const index=refs.indexOf(8)
  const block=data.blocks.findIndex(b=>b.offset<=index&&index<b.offset+4*b.depth)
  const sample=view({...PACKED_DEFAULT,profile:block>>7,width:64*(block%128)+64,cursor:3+index-data.blocks[block].offset})
  assert.equal(sample.reuse.length,8)
  assert(sample.reuse.includes(block))
})
test('the replay selector does not change the current query until loaded',()=>{
  const v=view({...PACKED_DEFAULT,frame:468})
  assert.deepEqual(v.query,base.query)
  const selected=packedFrame(data,468)
  assert.equal(selected.width,8192)
  assert.equal(selected.mv,6712)
  assert.equal(selected.profile,7)
  assert.equal(view(selected).at.value,6712)
})
test('all 512 packet records and TX pin transitions match the byte archive',()=>{
  const raw=readFileSync(new URL('../packed/expected.bin',import.meta.url))
  for(let j=0;j<512;j++){
    const fields=packedPacket(data,j)
    assert.deepEqual(fields,Array.from({length:8},(_,i)=>raw.readUInt16BE(16+16*j+2*i)))
  }
  assert.deepEqual(packedTransitions(raw),packedEdges())
  assert.throws(()=>packedTransitions(raw.subarray(1)))
})
test('CSV distinguishes post-edge ready from launch and carries the whole block',()=>{
  const lines=packedCsv(base).trim().split('\n').map(r=>r.split(','))
  assert.equal(lines.length,12)
  assert(lines.every(r=>r.length===23))
  assert.deepEqual(lines[1].slice(-5),['','0','0','0','0'])
  assert.deepEqual(lines.at(-1).slice(-5),['14761','1','1','0','1'])
  assert.equal(packedBlockCsv(base).trim().split('\n').length,65)
})
test('CLI keeps frame requests exclusive and reproduces the two CSV exports',()=>{
  assert.equal(run('--csv'),packedCsv(base))
  assert.equal(run('--csv','--block'),packedBlockCsv(base))
  assert.equal(JSON.parse(run('--frame','468')).query.limit,6712)
  for(const args of [['--block'],['--case','toString'],['--frame','1','--mv','0'],['--mv','01'],['--width','16384']])
    assert.equal(spawnSync(process.execPath,[cli,...args]).status,2)
})
test('revision 38 adds a clamped clock cursor without changing older project files',()=>{
  const d=lessonInputs(),old=blankProject(d,'en',PORT_FORMAT)
  assert.deepEqual(revisionFields(PACKED_FORMAT),[...revisionFields(PORT_FORMAT),'packed'])
  assert.deepEqual(projectSetup(old,d.paired),old)
  assert.throws(()=>projectSetup({...old,packed:PACKED_DEFAULT},d.paired))
  const setup={...old,section:'packedLab',format:PACKED_FORMAT,packed:PACKED_EXAMPLES.long}
  assert.deepEqual(projectSetup(setup,d.paired),setup)
  assert.throws(()=>projectSetup({...setup,packed:{...PACKED_DEFAULT,frame:512}},d.paired))
})

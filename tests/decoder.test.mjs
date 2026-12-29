import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {decoderSettings,decoderTable,decodeBounds,decoderAudit,decoderStream,DECODER_DEFAULT} from '../src/decoder.mjs'
import {decoderReading,decoderSequence,decoderStepsCsv,decoderFramesCsv} from '../src/decoder-study.mjs'
import {decoderFiles} from '../decoder/generate.mjs'
import {blankProject,lessonInputs} from '../tools/lessons.mjs'
import {projectSetup,DECODER_FORMAT,DUAL_FORMAT,revisionFields} from '../src/project.mjs'
const table=decoderTable()
const bytes=readFileSync(new URL('../decoder/expected.bin',import.meta.url))
const seq=decoderSequence(bytes)
const view=(first,second,stalls=0)=>decoderReading(table,seq,{first,second,stalls})
const cli=(...args)=>spawnSync(process.execPath,[fileURLToPath(new URL('../tools/decoder.mjs',import.meta.url)),...args],{encoding:'utf8'})

test('decoder accepts only complete unsigned codes and a bounded stall count',()=>{
  assert.deepEqual(decoderSettings(DECODER_DEFAULT),DECODER_DEFAULT)
  for(const input of [{},[],null,Object.create(DECODER_DEFAULT),{first:0,second:0}])
    assert.throws(()=>decoderSettings(input))
  for(const patch of [{first:'970'},{first:-1},{second:8192},{stalls:.5},{stalls:16},{pause:0}])
    assert.throws(()=>decoderSettings({...DECODER_DEFAULT,...patch}))
})

test('all three ROM sizes and bit layouts reproduce',()=>{
  const {out}=decoderFiles()
  for(const [name,length,limit] of [['short.hex',512,2**22],['long.hex',1024,2**22],['floor.hex',2048,65536]]){
    const words=out[name].toString().trim().split('\n').map(s=>Number.parseInt(s,16))
    assert.equal(words.length,length)
    assert.ok(words.every(n=>Number.isInteger(n)&&n>=0&&n<limit))
    const source=name==='floor.hex'?table.word:(name==='short.hex'?table.first:table.second).map(([[a,b]])=>a*2048+b)
    assert.deepEqual(words.slice(0,source.length),source)
    assert.ok(words.slice(source.length).every(n=>n===0))
  }
})

test('the finite input rectangle agrees with every continuous inverse and board byte',()=>{
  const result=decoderAudit(table)
  assert.deepEqual([result.accepted,result.tailCount,result.widest],[3636,6,322])
  assert.equal(result.falsePairs.length,14)
  assert.ok(result.extra<2/65536)
  assert.ok(bytes.equals(decoderStream(result.rows)))
})

test('rounding first would admit a pair separated by less than one fixed step',()=>{
  const r=view(711,1808)
  assert.deepEqual(r.roundedOnly,[48400,48401])
  assert.equal(r.status,3)
  assert.deepEqual(r.fixed,[0,0])
  assert.equal(r.frame,null)
  assert.ok(table.cuts[r.a[0]]>table.cuts[r.b[0][1]])
})

test('a long-pulse tail is the only compatible branch for six short observations',()=>{
  const tail=[]
  for(let first=625;first<=1025;first++){
    const r=view(first,1832)
    if(r.tail)tail.push(first)
  }
  assert.deepEqual(tail,[625,626,627,628,629,630])
  assert.deepEqual(view(625,1832).interval,[1209,1210])
  assert.deepEqual(view(625,1832).fixed,[52417,52429])
})

test('out-of-domain status prioritizes A and never produces a spurious position',()=>{
  for(const [first,second,status] of [[624,1023,1],[1026,1835,1],[625,1022,2],[625,1836,2],[8191,8191,1]]){
    const r=view(first,second)
    assert.equal(r.status,status)
    assert.deepEqual(r.fixed,[0,0])
    assert.equal(r.real,null)
    assert.equal(r.tail,false)
  }
})

test('rank versus fixed representation covers both endpoints of every accepted pair',()=>{
  let max=0
  for(const row of seq.rows){
    const r=decodeBounds(table,{first:row.first,second:row.second,stalls:0})
    assert.ok(row.lower<=65536*r.real[0]&&row.upper>=65536*r.real[1])
    assert.ok(row.lower+1>65536*r.real[0]&&row.upper-1<65536*r.real[1])
    max=Math.max(row.upper-row.lower,max)
  }
  assert.equal(max,322)
})

test('the response stays valid through a variable pause with ready inactive',()=>{
  for(let stalls=0;stalls<=15;stalls++){
    const r=view(970,1258,stalls)
    assert.equal(r.returnEdge,4+stalls)
    assert.equal(r.nextEdge,5+stalls)
    assert.deepEqual(r.steps.slice(0,4).map(s=>s.stage),['accept','join','lower','upper'])
    assert.equal(r.steps.filter(s=>s.response).length,stalls+1)
    for(const s of r.steps.filter(s=>s.response)){
      assert.equal(s.ready,false)
      assert.deepEqual([s.status,s.lower,s.upper],[0,19548,19748])
      assert.equal(s.take,s.edge===r.returnEdge)
    }
    assert.ok(r.steps.at(-1).ready)
    assert.equal(r.frame.tick,4042174)
  }
})

test('serial indexes cover only accepted words in scan order',()=>{
  assert.equal(seq.rows.length,3636)
  assert.deepEqual(seq.rows[0],{first:625,second:1832,lower:52417,upper:52429,id:0,slot:809,offset:8,tick:5015})
  assert.equal(seq.rows.at(-1).tick,5102055)
  for(let i=1;i<seq.rows.length;i++){
    const a=seq.rows[i-1],b=seq.rows[i]
    assert.ok(b.slot>a.slot)
    assert.equal(b.tick-a.tick,961+(b.slot-a.slot-1)*5)
  }
})

test('malformed headers, record order, domains and position bounds are rejected',()=>{
  assert.throws(()=>decoderSequence(bytes.subarray(8)))
  for(const index of [0,8,10,12,14]){
    const copy=Buffer.from(bytes)
    copy.writeUInt16BE(65535,index)
    assert.throws(()=>decoderSequence(copy))
  }
  const copy=Buffer.from(bytes)
  copy.copy(copy,16,8,16)
  assert.throws(()=>decoderSequence(copy))
})

test('a changed valid-looking output cannot replace the model result',()=>{
  const copy=Buffer.from(bytes)
  copy.writeUInt16BE(52416,12)
  const sequence=decoderSequence(copy)
  assert.throws(()=>decoderReading(table,sequence,{first:625,second:1832,stalls:0}))
})

test('decoder CLI emits the selected transaction or complete fixed replay',()=>{
  assert.equal(cli('--first','970','--second','1258','--stalls','5','--csv').stdout,decoderStepsCsv(view(970,1258,5)))
  assert.equal(cli('--frames','--csv').stdout,decoderFramesCsv(seq))
  assert.deepEqual(JSON.parse(cli().stdout).fixed,[53,375])
  for(const args of [['--frames'],['--stalls','16'],['--second','01'],['--frames','--first','800','--csv']])
    assert.equal(cli(...args).status,2)
})

test('decoder revision preserves older project shapes and validates playback',()=>{
  const data=lessonInputs(),old=blankProject(data,'en',DUAL_FORMAT)
  assert.deepEqual(revisionFields(DECODER_FORMAT),[...revisionFields(DUAL_FORMAT),'decoder'])
  assert.deepEqual(projectSetup(old,data.paired),old)
  const p={...old,section:'decoderLab',format:DECODER_FORMAT,decoder:{first:625,second:1832,stalls:15}}
  assert.deepEqual(projectSetup(p,data.paired),p)
  assert.throws(()=>projectSetup({...p,decoder:{...p.decoder,second:8192}},data.paired))
})

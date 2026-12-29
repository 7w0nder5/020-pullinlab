import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {readProofBundle,proofStimuli,checkProof,scanProofVcd} from '../tools/proof-files.mjs'
import {WITNESS_DEFAULT,WITNESS_LENGTHS,witnessStudy,witnessCsv,witnessSettings,parseWitness,witnessPredict} from '../src/witness.mjs'

const {report,evidence}=readProofBundle()
const data=proofStimuli(evidence)
const replay=(trace,edit=null)=>witnessStudy(data,{trace,edit,edge:WITNESS_LENGTHS[trace]})
const cli=(...args)=>execFileSync(process.execPath,[fileURLToPath(new URL('../tools/witness.mjs',import.meta.url)),...args],
  {encoding:'utf8',stdio:['ignore','pipe','pipe']})

test('formal inputs and post-edge outputs match the complete witness replay',()=>{
  assert.deepEqual(checkProof(report,evidence),{fullProofs:4,transitionClasses:11,witnessEdges:1042})
  for(const [name,hash] of Object.entries(report.sourceSha256)){
    const actual=createHash('sha256').update(readFileSync(new URL('../'+name,import.meta.url))).digest('hex')
    assert.equal(actual,hash)
  }
})
test('proof verification rejects damaged VCD, replay, cover and proof evidence',()=>{
  const bad=key=>({...evidence,[key]:'altered'})
  for(const name of ['cover_delay1.vcd','cover_delay511.stim','prove.log','mutation.log','replay_priority.log',
    'cover_index255.log'])assert.throws(()=>checkProof(report,bad(name)))
  const fake=structuredClone(report)
  fake.covers[0].targets[0]='cover_cut_lock'
  assert.throws(()=>checkProof(fake,evidence))
})
test('witness dialect checks signal widths, time order, unknown values and final empty times',()=>{
  const vcd=evidence['cover_delay1.vcd']
  const frames=scanProofVcd(vcd)
  assert.deepEqual(frames.map(f=>f.time),[0,2,3,4,5])
  assert.equal(frames[0].fields.get('reset'),1)
  assert.equal(frames.at(-1).fields.get('observe_cut_active'),1)
  for(const line of ['#2','xv42','b000 v56','1v4444'])assert.throws(()=>scanProofVcd(vcd+'\n'+line+'\n'))
})
test('the first reset is mandatory and row widths and codes are exact',()=>{
  for(const text of [data.delay1.slice(0,-1),data.delay1.replace(/^1/,'0'),data.delay1.replace(/^1/,'01'),
    data.delay1.replace(/^1/,'2'),data.delay1.replace(/^1/,'1 1'),data.delay1.replace(/^1/,'1.0')])
    assert.throws(()=>parseWitness(text,'delay1'))
  assert.throws(()=>witnessStudy({...data,delay1:data.delay1.trimEnd().slice(0,-1)+'0\n'},WITNESS_DEFAULT))
  assert.throws(()=>parseWitness(data.delay1,'delay511'))
  assert.throws(()=>parseWitness(data.delay1,'constructor'))
})
test('reset wins over arm, then arm captures configuration and ignores valid',()=>{
  const {path:[reset,arm,pause]}=replay('priority')
  assert.deepEqual([reset.reset,reset.arm,reset.valid],[1,1,1])
  assert.deepEqual([reset.activeThreshold,reset.activeN,reset.accepted],[1536,1,0])
  assert.deepEqual([arm.activeThreshold,arm.activeDelay,arm.accepted],[7,511,0])
  assert.deepEqual([pause.threshold,pause.delay_ticks,pause.activeThreshold,pause.activeDelay],[8,0,7,511])
})
test('all three delays use physical edges while accepted samples are paused',()=>{
  for(const d of [0,1,511]){
    const {path,fault}=replay('delay'+d)
    assert.equal(path.find(r=>r.first_trip).edge,3)
    assert.equal(path.find(r=>r.cut_active).edge,3+d)
    assert.equal(path.filter(r=>r.first_trip).length,1)
    assert.ok(path.slice(2).every(r=>r.accepted===1&&r.alarm===1))
    assert.deepEqual(fault,d?[3+d]:[])
  }
})
test('sample 256 can trip with index 255 while sample 257 raises overflow separately',()=>{
  const a=replay('index255').current,b=replay('overflow257').current
  assert.deepEqual([a.accepted,a.first_trip,a.first_index,a.overflow],[256,1,255,0])
  assert.deepEqual([b.accepted,b.first_trip,b.first_index,b.overflow],[257,0,0,1])
  const c=replay('overflow257',{edge:259,action:'high'}).current
  assert.deepEqual([c.accepted,c.first_trip,c.first_index,c.overflow],[257,1,255,1])
})
test('rearming or resetting even on the due edge cancels an outstanding cut',()=>{
  for(const action of ['arm','reset'])for(const edge of [4,89,513,514]){
    const {current,changed}=replay('delay511',{edge,action})
    assert.deepEqual([current.cut_active,current.alarm,current.due,current.accepted],[0,0,null,0])
    assert.equal(changed[0],edge)
    assert.equal(changed.at(-1),514)
  }
})
test('the fault is an extra clock on nonzero delays and does not suppress the latch',()=>{
  const src=parseWitness(data.delay1,'delay1')
  const path=witnessPredict([...src,src.at(-1),src.at(-1)])
  assert.deepEqual(path.map(r=>r.mutated),[0,0,0,0,1,1])
  const paused=replay('delay1',{edge:3,action:'pause'})
  assert.deepEqual(paused.changed,[3,4])
  assert.deepEqual(paused.fault,[])
  assert.deepEqual(replay('delay1',{edge:4,action:'pause'}).changed,[])
})
test('the hold limit is captured once and interrupted runs cannot issue a second alarm',()=>{
  const [reset,arm,hit,idle]=parseWitness(data.delay1,'delay1')
  const low={...hit,sample:0}
  const path=witnessPredict([reset,{...arm,hold_minus_one:15},...Array(15).fill(hit),idle,hit,hit,
    low,...Array(16).fill(hit)])
  assert.deepEqual(path.filter(r=>r.first_trip).map(r=>r.edge),[19])
  assert.equal(path[18].first_index,15)
  assert.equal(path[19].run_length,16)
  assert.equal(path[20].run_length,0)
  assert.equal(path.at(-1).alarm,1)
})
test('a saved edit is separate from the cursor and cannot modify the initial reset',()=>{
  const good={trace:'delay511',edge:1,edit:{edge:89,action:'low'}}
  assert.deepEqual(witnessSettings(good),good)
  for(const bad of [{trace:'Delay1'},{trace:'__proto__'},{edge:515},{edge:'4'},{extra:1},{edit:{edge:1,action:'arm'}},
    {edit:{edge:2,action:'HIGH'}},{edit:{edge:515,action:'low'}},{edit:{edge:2,action:'low',sample:0}}])
    assert.throws(()=>witnessSettings({...good,...bad}))
})
test('CLI keeps original outputs alongside edited values and rejects ambiguous edits',()=>{
  const edited=replay('delay511',{edge:89,action:'arm'})
  assert.equal(cli('--trace','delay511','--editEdge','89','--action','arm','--csv'),witnessCsv(edited))
  assert.equal(witnessCsv(edited).trim().split('\r\n').length,515)
  assert.deepEqual(JSON.parse(cli()).current,replay('delay1').current)
  for(const args of [['--editEdge','3'],['--action','reset'],['--edge','04'],['--edge','5'],['--csv','--edge','2']])
    assert.throws(()=>cli(...args))
})


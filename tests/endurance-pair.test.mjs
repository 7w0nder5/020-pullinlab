import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {stressArchive,inspectStress} from '../stress/evidence.mjs'
import {stressCommitted} from '../src/stress.mjs'
import {WITNESS_OUTPUTS,WITNESS_INPUTS} from '../src/witness.mjs'
import {endurancePreset,enduranceSettings,enduranceBlock,enduranceStudy,enduranceOffset,
  endurancePair,endurancePairCsv,enduranceFieldDiff,enduranceDelta,enduranceCoverage,enduranceMinutesCsv} from '../src/endurance.mjs'
import {enduranceInputs} from '../tools/endurance-files.mjs'
import {blankProject,lessonInputs} from '../tools/lessons.mjs'
import {CURRENT_FORMAT,projectSetup} from '../src/project.mjs'

const control=enduranceInputs('control'),main=enduranceInputs('main')
const cli=(...args)=>spawnSync(process.execPath,[fileURLToPath(new URL('../tools/endurance.mjs',import.meta.url)),...args],
  {encoding:'utf8',maxBuffer:4*1024*1024})
const delay=enduranceStudy(main,endurancePreset('main','delay'))
const pair=endurancePair(delay.block,control)

test('main run has six monotonically increasing progressions and one recorded restart',()=>{
  const evidence=inspectStress('main')
  assert.equal(evidence.log.length,540)
  assert.equal(evidence.gapSeconds,361)
  assert.deepEqual(evidence.log[0].threadBlocks,[919412,932703,914380,929022,914191,927856])
  assert.deepEqual(main.minutes.filter(r=>r.resumed).map(r=>r.minute),[11])
  assert.equal(main.minutes.reduce((sum,r)=>sum+r.increment,0),evidence.last.stats.cycles)
  assert.equal(evidence.scenarios.reduce((sum,n)=>sum+n,0),evidence.last.stats.blocks)
  assert.equal(main.wire.length,6668288*3)
  assert.equal(main.selections.length,3256)
  assert.equal(evidence.last.stats.blocks,3014455613)
  assert.equal(evidence.last.stats.cycles,6173605095424)
  assert.equal(evidence.cpu,193251.65625)
  assert.equal(evidence.last.activeWallSeconds,32400.05082)
  assert.equal(evidence.last.utc,'2026-12-29T01:31:41Z')
  assert.equal(main.minutes[10].utc,'2026-12-28T16:42:41Z')
  const archive=stressArchive('main')
  const rows=archive.raw.trimEnd().split(/\r?\n/)
  rows[200]=rows[199]
  assert.throws(()=>inspectStress('main',{...archive,raw:rows.join('\n')}))
  assert.throws(()=>inspectStress('main',{...archive,checkpoint:stressArchive('control').checkpoint}))
})

test('each minute endpoint belongs to its worker and is newly committed',()=>{
  for(const m of main.minutes)for(let t=0;t<6;t++){
    const offset=enduranceOffset(main,m.minute,t)
    assert.equal(offset%6,t)
    assert.equal(main.selections[16+(m.minute-1)*6+t],offset)
    assert.ok(stressCommitted(m.threadBlocks,offset))
    if(m.minute>1)assert.ok(!stressCommitted(main.minutes[m.minute-2].threadBlocks,offset))
  }
  for(const t of [0,1,2,3,4,5]){
    const offset=enduranceOffset(main,540,t)
    assert.ok(offset>2**31)
    const block=enduranceBlock(main,offset)
    assert.equal(block.thread,t)
    assert.equal(block.minute,540)
    assert.equal(block.matched,true)
    assert.equal(block.origin,String(2048n*BigInt(offset)))
    assert.throws(()=>enduranceSettings({profile:'main',offset:offset+6,tick:0}))
    assert.equal(endurancePair(block,control),null)
  }
  assert.throws(()=>enduranceOffset(main,541,0))
  assert.throws(()=>enduranceOffset(main,1,6))
  assert.throws(()=>endurancePairCsv(null))
})

test('cross-run comparison keeps differences distinct from RTL mismatches',()=>{
  assert.equal(pair.main.matched,true)
  assert.equal(pair.control.matched,true)
  assert.equal(pair.samples.length,2046)
  assert.equal(pair.changed.length,633)
  assert.deepEqual(pair.changed.slice(0,5),[3,5,9,11,14])
  assert.deepEqual(pair.differences,{run_length:628,alarm:0,first_trip:0,first_index:0,overflow:7,cut_active:0})
  assert.deepEqual(enduranceDelta(pair,2),{inputs:['hold_minus_one','threshold','delay_ticks'],outputs:[],prev:null,next:3})
  assert.deepEqual(enduranceDelta(pair,3).outputs,['run_length'])
  assert.equal(enduranceDelta(pair,2047).next,null)
  assert.deepEqual(enduranceFieldDiff(pair,'overflow'),[294,295,296,297,298,299,300])
  assert.deepEqual(enduranceFieldDiff(pair,'alarm'),[])
  assert.equal(delay.row.accepted,449)
  assert.equal(delay.rtl.cut_active,1)
  assert.equal(delay.counter,'4609')
  assert.equal(pair.control.rows[513].accepted,449)
  assert.deepEqual([pair.main.rows[3].sample,pair.control.rows[3].sample],[8157,1500])
  assert.throws(()=>enduranceFieldDiff(pair,'sample'))
  assert.throws(()=>enduranceDelta(pair,2048))
  assert.throws(()=>endurancePair(delay.block,main))
})

test('rearming removes all cross-run differences except the overflow interval',()=>{
  const b=endurancePair(enduranceBlock(control,7),main)
  assert.deepEqual(b.changed,Array.from({length:10},(_,i)=>291+i))
  assert.deepEqual(b.changed,enduranceFieldDiff(b,'overflow'))
  assert.equal(enduranceDelta(b,301).prev,300)
  assert.equal(enduranceDelta(b,290).next,291)
  assert.equal(b.main.rows[513].cut_active,0)
  assert.equal(b.control.rows[513].cut_active,0)
})

test('counts include overlapping field differences only once per tick',()=>{
  const b=endurancePair(enduranceBlock(main,10),control)
  assert.deepEqual(Object.values(b.differences),[1338,1349,2,2037,9,1280])
  assert.equal(b.changed.length,2041)
  assert.equal(b.samples[0],1)
  assert.equal(b.changed[0],5)
  const all=new Set(WITNESS_OUTPUTS.flatMap(k=>enduranceFieldDiff(b,k)))
  assert.deepEqual([...all].sort((x,y)=>x-y),b.changed)
})

test('pair CSV preserves both counter origins and recomputes all difference bits',()=>{
  const body=endurancePairCsv(pair)
  assert.equal(body,endurancePairCsv(endurancePair(pair.control,main)))
  const [header,...lines]=body.trimEnd().split('\n')
  assert.equal(lines.length,2048)
  const fields=header.split(',')
  assert.equal(new Set(fields).size,fields.length)
  for(const [i,line] of lines.entries()){
    const values=line.split(',')
    assert.equal(values.length,fields.length)
    const col=k=>values[fields.indexOf(k)]
    assert.equal(col('main_counter'),String(4096+i))
    assert.equal(col('control_counter'),String((1n<<63n)+4096n+BigInt(i)))
    const different=keys=>keys.some(k=>col('main_'+k)!==col('control_'+k))
    assert.equal(col('input_diff'),String(+different(WITNESS_INPUTS)))
    assert.equal(col('output_diff'),String(+different(WITNESS_OUTPUTS)))
    for(const p of ['control','main'])assert.equal(col(p+'_accepted'),String(pair[p].rows[i].accepted))
  }
})

test('a control tail can be committed in both runs yet only sampled by control',()=>{
  const offset=enduranceOffset(control,300,1)
  const b=endurancePair(enduranceBlock(control,offset),main)
  assert.ok(b.control.matched)
  assert.ok(!b.main.matched)
  assert.equal(b.main.values.length,0)
  assert.equal(endurancePair(enduranceBlock(main,555932098),control),null)
  assert.ok(endurancePair(enduranceBlock(main,555932099),control))
})

test('changing profile invalidates cached blocks, including at identical offsets',()=>{
  const a=enduranceStudy(control,endurancePreset('control','delay'),delay.block)
  assert.notEqual(a.block,delay.block)
  assert.equal(a.counter,'9223372036854780417')
  assert.equal(enduranceStudy(main,{...delay.settings,tick:3},delay.block).block,delay.block)
  assert.throws(()=>enduranceStudy(main,a.settings,delay.block))
  const changed={...main,wire:Buffer.from(main.wire)}
  changed.wire[2*6144+513*3+2]^=1
  assert.throws(()=>enduranceStudy(changed,delay.settings,delay.block),/block 2 tick 513/)
  assert.equal(enduranceBlock(main,2).values[513].cut_active,1)
})

test('preset selection and project validation use the actual profile bounds',()=>{
  const last=endurancePreset('main','last')
  assert.equal(last.offset,enduranceOffset(main,540,1))
  assert.equal(last.tick,2047)
  const data=lessonInputs()
  const setup={...blankProject(data,'en',CURRENT_FORMAT),section:'enduranceLab',endurance:last}
  assert.deepEqual(projectSetup(setup,data.paired),setup)
  assert.throws(()=>projectSetup({...setup,endurance:{...last,profile:'control'}},data.paired))
  for(const k of ['selftest','constructor',null,['main']])assert.throws(()=>endurancePreset(k,'delay'))
  assert.throws(()=>endurancePreset('main',['delay']))
})

test('CLI agrees with the pair, six-thread minute table and unshared-block errors',()=>{
  assert.equal(cli('--profile','main','--minutes','--csv').stdout,enduranceMinutesCsv(main))
  assert.equal(cli('--compare','--csv').stdout,endurancePairCsv(pair))
  const result=JSON.parse(cli('--compare','--profile','main','--tick','3').stdout)
  assert.deepEqual(result.delta,enduranceDelta(pair,3))
  assert.deepEqual(result.differences,pair.differences)
  for(const options of [['--profile','main','--case','last','--compare'],['--minutes','--csv','--compare'],
    ['--profile','selftest'],['--profile','main','--minute','540','--thread','6']])
    assert.equal(cli(...options).status,2)
})

test('shared offset arithmetic agrees with enumeration for uneven worker tails',()=>{
  for(let r=0;r<40;r++){
    const a={profile:'main',counts:Array.from({length:6},(_,i)=>(i*7+r*13)%31),wire:null}
    const b={profile:'control',counts:[r%17,(r*7)%29],wire:null}
    const lanes=Array(6).fill(0)
    for(let i=0;i<200;i++)if(stressCommitted(a.counts,i)&&stressCommitted(b.counts,i))lanes[i%6]++
    assert.deepEqual(enduranceCoverage(a,b).lanes,lanes)
    assert.equal(enduranceCoverage(a,b).neither,lanes.reduce((s,x)=>s+x,0))
  }
})

test('RTL overlap counts only the shared completed offsets, once each',()=>{
  const counts=enduranceCoverage(main,control)
  assert.deepEqual(counts,{shared:559808241,lanes:[92655350,93947398,92655350,93947397,92655349,93947397],
    both:16,mainOnly:588,controlOnly:600,neither:559807037})
  assert.deepEqual(JSON.parse(cli('--coverage').stdout),counts)
  assert.equal(cli('--coverage','--compare').status,2)
  assert.throws(()=>enduranceCoverage(control,main))
  assert.throws(()=>enduranceCoverage({...main,wire:main.wire.subarray(1)},control))
  assert.equal(enduranceCoverage({...main,wire:null},control).controlOnly,616)
  assert.equal(enduranceCoverage(main,{...control,wire:null}).mainOnly,604)
  const overlap=main.selections.filter(n=>control.selections.includes(n))
  assert.deepEqual(overlap,Array.from({length:16},(_,i)=>i))
})

// Cross-run differences are expected. Compare the changed ticks with the binary traces
// after each run has been checked against its own stored trace.
test('sixteen shared circuit samples independently reproduce every output difference',()=>{
  let ticks=0
  for(let offset=0;offset<16;offset++){
    const b=endurancePair(enduranceBlock(main,offset),control)
    assert.ok(b.main.matched&&b.control.matched)
    const observed=[]
    for(let i=0;i<2048;i++){
      const j=(offset*2048+i)*3
      if(main.wire.readUIntLE(j,3)!==control.wire.readUIntLE(j,3))observed.push(i)
    }
    assert.deepEqual(b.changed,observed)
    ticks+=observed.length
  }
  assert.equal(ticks,18611)
})

test('CLI help describes the two runs without opening any archive',()=>{
  const help=cli('--help')
  assert.equal(help.status,0)
  for(const word of ['--profile','--coverage','--compare','--minutes','--thread','--tick'])assert.ok(help.stdout.includes(word))
  assert.equal(cli('--help','--coverage').status,2)
})

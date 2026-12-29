import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {DEFAULTS} from '../src/lab.mjs'
import {prepareCutoff} from '../src/cutoff.mjs'
import {discharge} from '../src/discharge.mjs'
import {populationCase,populationIndex,populationRecord,populationScores,phaseCount,
  POPULATION_SIZE,POP_WORDS,POP_DELAYS,POP_LOADS,POP_SCENARIOS} from '../src/population.mjs'

test('every population id decodes to a distinct point in the factor grid',()=>{
  assert.equal(POPULATION_SIZE,32*32*256)
  for(let i=0;i<POPULATION_SIZE;i++){
    const {drive,config}=populationCase(i)
    const {voltagePct,dampingMilli,riseCycles}=config
    assert.ok(voltagePct>=85&&voltagePct<=116)
    assert.ok(dampingMilli>=0&&dampingMilli<=255)
    assert.ok(riseCycles>=0&&riseCycles<=7.75)
    assert.equal(drive,riseCycles===0?'step':'ramp')
    assert.equal(voltagePct-85+32*(dampingMilli+256*riseCycles*4),i)
  }
})

test('the two limiting ids retain the device settings',()=>{
  assert.deepEqual(populationCase(0),{drive:'step',config:{...DEFAULTS,voltagePct:85,dampingMilli:0,riseCycles:0}})
  assert.deepEqual(populationCase(262143),{drive:'ramp',config:{...DEFAULTS,voltagePct:116,dampingMilli:255,riseCycles:7.75}})
})

test('address fields do not silently wrap, round or coerce',()=>{
  for(const id of [-1,'1',.25,NaN,262144,Infinity,null])assert.throws(()=>populationCase(id))
  for(const args of [[4,0,0],[1.5,0,0],[0,1,0],[0,32,32],[0,'16',0]])
    assert.throws(()=>populationIndex(...args))
})

test('all control combinations have distinct output slots with shared alarm and cut slots',()=>{
  const alarm=new Set(),cut=new Set(),stop=new Set()
  for(let r=0;r<4;r++)for(const delay of POP_DELAYS)for(const load of POP_LOADS){
    const slot=populationIndex(r,delay,load)
    alarm.add(slot.alarm)
    cut.add(slot.cut)
    stop.add(slot.stop)
  }
  assert.deepEqual([alarm.size,cut.size,stop.size],[4,16,64])
  assert.equal(stop.size,POP_SCENARIOS)
  assert.deepEqual([0,...alarm,...cut,...stop],Array.from({length:POP_WORDS},(_,i)=>i))
})

test('mask counts include phase 31 and work for signed intermediate masks',()=>{
  for(let i=0;i<32;i++){
    assert.equal(phaseCount(1<<i),1)
    assert.equal(phaseCount(~(1<<i)),31)
  }
  for(const n of [0,-1,0xffff,0x33333333,0x55555555,0xffffffff,0xdeadbeef])
    assert.equal(phaseCount(n),(n>>>0).toString(2).replaceAll('0','').length)
})

test('intervention without a trip and a changed outcome without intervention are rejected',()=>{
  const r=new Uint32Array(POP_WORDS),s=populationIndex(0,0,0)
  r[s.cut]=1
  assert.throws(()=>populationScores(r,0,0,0))
  r[s.cut]=0
  r[s.stop]=0x80000000
  assert.throws(()=>populationScores(r,0,0,0))
  r[s.stop]=0x7fffffff
  r[0]=1
  assert.throws(()=>populationScores(r,0,0,0))
  for(const bad of [null,[],new Uint32Array(2),new Uint32Array(POP_WORDS).fill(2)])
    assert.throws(()=>populationScores(bad,0,0,0))
})

const witness=32*5+96-85
test('uncompressed full trajectories agree with packed phase flags for the RC witness',()=>{
  const {config,drive}=populationCase(witness)
  const {motion,replay}=prepareCutoff(config,drive)
  const record=populationRecord(witness)
  assert.equal(record[0],1)
  for(const phase of [0,3,16,31])for(const rule of [0,1,2,3])for(const delay of [0,16,32,64]){
    const trial=replay(phase,{rule,delay})
    for(const load of [0,4,16,64]){
      const slot=populationIndex(rule,delay,load)
      const hitUs=load?discharge(motion,trial,{rcTicks:load,shuntPct:25}).hitUs:trial.hitUs
      const bit=k=>Boolean((record[k]>>>phase)&1)
      assert.equal(bit(slot.alarm),trial.alarmUs!==null)
      assert.equal(bit(slot.cut),trial.cutUs!==null)
      assert.equal(bit(slot.stop),hitUs!==null)
    }
  }
})

test('zero delay at the trip is equivalent to immediate intervention for all 32 phases',()=>{
  const record=populationRecord(witness)
  for(let rule=0;rule<4;rule++){
    const {alarm,cut}=populationIndex(rule,0,0)
    assert.equal(record[alarm],record[cut])
  }
})

test('longer delays cannot create extra applicable cuts',()=>{
  for(const id of [0,witness,31,8192,262143]){
    const record=populationRecord(id)
    for(let r=0;r<4;r++){
      let previous=0xffffffff
      for(const d of POP_DELAYS){
        const mask=record[populationIndex(r,d,0).cut]
        assert.equal(mask & ~previous,0)
        previous=mask
        for(const load of POP_LOADS)populationScores(record,r,d,load)
      }
    }
  }
})

test('two resolutions preserve the packed results of selected step and ramp records',()=>{
  for(const id of [0,witness,31,8192,8192+32*100+15,262143])
    assert.deepEqual(populationRecord(id),populationRecord(id,2048))
})

test('CLI reconstructs a record by id without requiring a batch archive',()=>{
  const cli=fileURLToPath(new URL('../tools/population.mjs',import.meta.url))
  const result=JSON.parse(execFileSync(process.execPath,[cli,'--id',String(witness)]))
  assert.equal(result.id,witness)
  const r=populationRecord(witness)
  assert.deepEqual(result.record,[...r])
  assert.deepEqual(result.reference,populationScores(r,0,32,16))
})


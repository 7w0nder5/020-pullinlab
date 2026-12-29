import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {DEFAULTS,TRIP_CODE} from '../src/lab.mjs'
import {readout,readoutSetup} from '../src/readout.mjs'
import {FRONTS,pairedAudit,pairedCsv,pairedRows,pairedSetup,pairChange,recordRuns} from '../src/paired.mjs'

const read=name=>JSON.parse(readFileSync(new URL('../validation/'+name+'.json',import.meta.url)))
const study=read('paired')
const ideal=read('phases')

test('record runs retain later records, gaps and the last clock without inventing a sample',()=>{
  const samples=s=>Array.from(s,c=>({code:TRIP_CODE-(c==='0'?1:0)}))
  assert.deepEqual(recordRuns([]),[])
  assert.deepEqual(recordRuns(samples('000000')),[])
  assert.deepEqual(recordRuns(samples('0110110010111')),[1,2,10,3])
  assert.deepEqual(recordRuns(samples('1'.repeat(38))),[0,16])
})

test('every compressed front-end result is reproducible from the fixed study',()=>{
  const raw=execFileSync(process.execPath,['tools/paired.mjs'])
  assert.deepEqual(JSON.parse(raw),study)
  assert.deepEqual(study.defaults,DEFAULTS)
  assert.deepEqual(study.fronts,FRONTS)
  assert.equal(study.phases,32)
  assert.equal(study.traces.length,372)
})

test('all 761856 first trips agree with direct scans including the last available clock',()=>{
  const iterators=Array.from({length:16},(_,i)=>pairedRows(study,i+1))
  let decisions=0
  for(const trace of study.traces){
    const {voltagePct,dampingMilli,drive,hitUs}=trace
    const profiles=FRONTS.map(front=>readout({...DEFAULTS,voltagePct,dampingMilli},drive,front))
    for(const p of profiles) assert.equal(p.hitUs,hitUs)
    for(let phase=0;phase<32;phase++){
      const rows=iterators.map(it=>it.next().value)
      for(const row of rows){
        assert.equal(row.trace,trace)
        assert.equal(row.phase,phase)
      }
      profiles.forEach(({phases},i)=>{
        const times=Array(16).fill(null)
        let streak=0
        for(const {code,us} of phases[phase].samples) {
          streak=code>=1536?streak+1:0
          if(streak && streak<=16 && times[streak-1]===null) times[streak-1]=us
        }
        for(let j=0;j<16;j++){
          assert.equal(rows[j].times[i],times[j])
          if(hitUs!==null && times[j]!==null) assert.ok(times[j]<hitUs)
          decisions++
        }
      })
    }
  }
  assert.equal(decisions,761856)
  assert.ok(iterators.every(it=>it.next().done))
})

test('paired count identities and ideal archived marginals hold at every persistence',()=>{
  for(const {hold,misses,falseAlarms} of ideal.summary){
    const {hits,clears,stats}=pairedAudit(study,hold)
    assert.deepEqual([hits,clears],[5440,6464])
    assert.deepEqual([stats[0].misses,stats[0].falseAlarms],[misses,falseAlarms])
    for(const s of stats){
      assert.equal(s.misses,misses+s.newMiss-s.rescued)
      assert.equal(s.falseAlarms,falseAlarms+s.newFalse-s.suppressed)
      assert.equal(s.sharedHits,hits-misses-s.newMiss)
      assert.equal(s.newMiss+s.rescued+s.suppressed+s.newFalse+s.later+s.earlier+s.same,11904)
    }
  }
})

test('at N=4 filtering plus parasitics suppresses warnings but also causes misses',()=>{
  const {stats}=pairedAudit(study,4)
  assert.deepEqual(stats.map(x=>[x.misses,x.falseAlarms]),[[502,768],[1193,224],[2452,554],[3936,160]])
  const both=stats[3]
  assert.deepEqual([both.newMiss,both.suppressed,both.sharedHits],[3434,608,1504])
  assert.ok(Math.abs(both.meanDelayUs-3.04064162234)<1e-10)
})

test('reverse changes and missing clocks are not silently classed as delays',()=>{
  const kind=(hitUs,a,b)=>pairChange({trace:{hitUs},times:[a,b]},1)
  assert.equal(kind(4,null,0),'rescued')
  assert.equal(kind(4,0,null),'newMiss')
  assert.equal(kind(null,null,0),'newFalse')
  assert.equal(kind(null,0,null),'suppressed')
  assert.equal(kind(null,1,0),'same')
  assert.equal(kind(4,1,0),'earlier')
  assert.equal(kind(4,0,1),'later')
})

test('a paired witness replays in all four profiles with unchanged trajectory and phase',()=>{
  const witness=Array.from(pairedRows(study,4)).find(r=>pairChange(r,3)==='newMiss')
  FRONTS.forEach((_,i)=>{
    const input=readoutSetup(pairedSetup(study,witness,4,i))
    const {phases,hitUs}=readout(input.config,input.drive,input.front)
    assert.equal(hitUs,witness.trace.hitUs)
    assert.equal(phases[input.phase].alarmUs,witness.times[i])
  })
  assert.throws(()=>pairedSetup(study,witness,4,4))
  for(const n of [0,17,2.5,'4',NaN]) assert.throws(()=>pairedRows(study,n).next())
})

test('CSV contains one line per pair, and blanks for absent events',()=>{
  const csv=pairedCsv(study,4)
  const rows=csv.trimEnd().split('\r\n')
  assert.equal(rows.length,11905)
  assert.ok(rows.every(r=>r.split(',').length===18))
  assert.ok(!/undefined|null|NaN/.test(csv))
  assert.equal(rows[1].split(',')[5],'')
  assert.equal(rows.filter(r=>r.endsWith(',newMiss')).length,3434)
})

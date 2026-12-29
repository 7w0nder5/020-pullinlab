import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {readPacked} from '../packed/read.mjs'
import {gateEnergy} from '../gate/read.mjs'
import {gateStudy} from '../src/gate.mjs'
import {DURATION_DEFAULT,DURATION_EXAMPLES,DURATION_GROUPS,durationSettings,durationPairs,durationCheck,
  durationStudy,durationCount,durationCsv,durationRecord,durationScan,durationRank,durationCounts} from '../src/duration.mjs'
import {projectSetup,revisionFields,DURATION_FORMAT,GATE_FORMAT} from '../src/project.mjs'
import {lessonInputs,blankProject} from '../tools/lessons.mjs'

const data={...readPacked(),energy:gateEnergy()}
const view=s=>durationStudy(data,typeof s==='string'?DURATION_EXAMPLES[s]:s)
const first=view('first')
const cli=fileURLToPath(new URL('../tools/duration.mjs',import.meta.url))
const run=(...args)=>execFileSync(process.execPath,[cli,...args],{encoding:'utf8'})

test('all 8254 clock totals have the correct multiplicity on both clipped sides',()=>{
  let count=0
  for(let n=1;n<=8254;n++){
    for(let tail=0;tail<=63;tail++)if(n>tail&&n-tail<=8191)count++
    assert.equal(durationPairs(n),count)
  }
  assert.equal(durationPairs(-1),0)
  assert.equal(durationPairs(8255),8191*64)
  assert.throws(()=>durationPairs(2.5))
})
test('Euclidean moment sums agree with direct enumeration of short rows, including exact equality',()=>{
  for(let b=1;b<=13;b++)for(let a=0;a<=8*b+1;a+=3){
    let weak=0,strict=0
    for(let r=1;r<=17;r++){
      for(let n=1;n<=9*r;n++){
        const size=Math.min(64,n)
        if(n*b<=r*a)weak+=size
        if(n*b<r*a)strict+=size
      }
      assert.equal(durationCount(a,b,false,r),weak)
      assert.equal(durationCount(a,b,true,r),strict)
    }
  }
})
test('large slopes and all legal divisors agree with a direct prefix sum',()=>{
  for(const [a,b] of [[9,1],[8193,1024],[0,1],[1,16383],[131063,16383],[15889,7479],[7019,14579]]){
    let weak=0,strict=0
    for(let r=1;r<=16383;r++){
      weak+=durationPairs(Math.floor(a*r/b))
      strict+=durationPairs(Math.floor((a*r-1)/b))
    }
    assert.equal(durationCount(a,b),weak)
    assert.equal(durationCount(a,b,true),strict)
  }
})
test('duration counts reject unsafe ranges and ambiguous open endpoints',()=>{
  for(const args of [[-1,1],[1,0],[10,1],[1,16384],[1.5,1],[1,1,1],[1,1,false,0],[1,1,true,16384]])
    assert.throws(()=>durationCount(...args))
  for(const args of [[8201,1025],[0,1],[1,1025],[1,0],[1.2,2],[1,1.1],[16384,16384]])
    assert.throws(()=>durationCounts(...args))
  assert.equal(durationCounts(1,1024).width,1)
})
test('adjacent endpoints isolate the last passing duration for every admissible denominator',()=>{
  const [a,b,c,d]=first.bracket
  assert.deepEqual([a,b,c,d],[13838,13839,13839,13840])
  for(let r=1;r<=16383;r++)assert.equal(Math.floor(a*r/b),Math.floor((c*r-1)/d))
  assert.equal(first.counts.direct,6424627232)
  assert.equal(first.counts.ceiling,6422774304)
  assert.equal(first.counts.recovered,1852928)
  assert.equal(first.counts.floorExcess,0)
})
test('reject an unverified horizon, reversed verdict, wide gap and nonadjacent endpoints',()=>{
  for(const f of [[8,1,0,0],[1,1,16384,16383],[0,1,1,1],[13838,13839,1,1],
    [13838,13839,13839,13839],[1,2,0,0],[13837,13838,13838,13839]])
    assert.throws(()=>durationCheck(data.energy[0],0,14762,...f))
})
test('time tuples map to actual one-shot decisions for both kinds of rounding error',()=>{
  const exact=gateStudy(data,first.request),extra=view('extra'),loose=gateStudy(data,extra.request)
  assert.deepEqual([first.request.ticks,first.request.rc,first.request.tail],[1024,1025,0])
  assert.equal(exact.plan.high,0)
  assert.equal(exact.direct.floor,14773)
  assert.equal(extra.counts.floorExcess,2040231)
  assert.equal(durationRank(extra,127,128,0),832)
  assert.equal(durationRank(extra,127,127,0),null)
  assert.equal(loose.direct.floor,14662)
  assert.equal(loose.comparison[1].limit,14663)
  assert.equal(loose.plan.high,0)
})
test('zero-bin rejection and horizon overrun are distinct',()=>{
  const outside=view('outside'),zero=view('zero')
  assert.deepEqual(outside.bracket,[8,1,0,0])
  assert.deepEqual([outside.selected.total,outside.selected.tail,outside.counts.outside],[8201,10,210])
  assert.equal(outside.counts.floorExcess,0)
  assert.equal(gateStudy(data,outside.request).plan.status,3)
  assert.equal(zero.counts.zero,696200)
  const actual=gateStudy(data,zero.request)
  assert.equal(actual.plan.high,1)
  assert.equal(actual.comparison[1].limit,null)
})
test('all bins sum to whole-domain counts and identify the first tuple in each occupied bin',()=>{
  for(const f of Object.values(DURATION_EXAMPLES)){
    const s=view(f),scan=durationScan(s)
    assert.equal(scan.length,128)
    assert.equal(scan[127].end,16383)
    for(const k of DURATION_GROUPS)assert.equal(scan.reduce((n,r)=>n+r.bins[k],0),s.counts[k])
    for(const r of scan)if(r.bins[f.group]){
      const rank=r.prior[f.group]
      const {rc,ticks,tail}=view({...f,rank}).selected
      assert(rc>=r.start&&rc<=r.end)
      assert.equal(durationRank(s,rc,ticks,tail),rank)
    }
  }
})
test('tail ordering agrees with explicit enumeration, including the clipped lower edge',()=>{
  for(const name of ['outside','zero','first','risk','extra']){
    const s=view(name),{rc,first:lo,last,prior}=s.selected
    let j=prior
    for(let n=lo;n<=last;n++)for(let tail=0;tail<=63;tail++){
      if(n<=tail||n-tail>8191)continue
      assert.equal(durationRank(s,rc,n-tail,tail),j++)
    }
    assert(j>s.rank)
  }
})
test('last index and empty groups do not generate fabricated gate requests',()=>{
  assert.deepEqual(view('empty').bracket,[1,1,16384,16383])
  for(const k of ['rank','request','selected'])assert.equal(view('empty')[k],null)
  assert.equal(view({...DURATION_DEFAULT,rank:8588361791}).rank,1852927)
  assert.equal(view('most').selected.total,7711)
  assert.equal(view('risk').selected.total,7903)
  assert.equal(durationCounts(8,1).outside,210)
})
test('bad settings, invalid ranks and invalid time tuples are refused',()=>{
  for(const patch of [{group:'toString'},{rank:'0'},{rank:-1},{rank:8588361792},{profile:8},{mv:0},{mv:24001},{mv:2.5},{other:1}])
    assert.throws(()=>durationSettings({...DURATION_DEFAULT,...patch}))
  for(const args of [[0,1,0],[1,0,0],[1,8192,0],[1,1,64],[1,1,.5]])
    assert.throws(()=>durationRank(first,...args))
})
test('CSV covers each RC floor once, with all four differences reported',()=>{
  const rows=durationCsv(first).trim().split('\n').slice(1).map(r=>r.split(',').map(Number))
  assert.equal(rows.length,128)
  assert.equal(rows[0][2],1)
  for(let i=1;i<rows.length;i++)assert.equal(rows[i][2],rows[i-1][3]+1)
  assert.equal(rows.at(-1)[3],16383)
  for(const [i,k] of DURATION_GROUPS.entries())assert.equal(rows.reduce((s,r)=>s+r[i+4],0),first.counts[k])
})
test('record preserves both requested and effective rank',()=>{
  const rec=JSON.parse(durationRecord(view({...DURATION_EXAMPLES.outside,rank:210})))
  assert.equal(rec.format,'PullInLab-duration/1')
  assert.equal(rec.rank,209)
  assert.equal(rec.settings.rank,210)
  assert.equal(rec.request.tail,63)
})
test('CLI agrees with both exports and refuses noncanonical input',()=>{
  assert.equal(run('--csv'),durationCsv(first))
  assert.equal(run('--case','extra','--record'),durationRecord(view('extra')))
  assert.deepEqual(JSON.parse(run('--group','zero','--mv','24000')),view('zero'))
  for(const args of [['--case','constructor'],['--mv','01'],['--rank','1e2'],['--group','first'],['--csv','--record']])
    assert.equal(spawnSync(process.execPath,[cli,...args]).status,2)
})
test('revision 40 adds duration selection while keeping the gate project readable',()=>{
  const d=lessonInputs(),old=blankProject(d,'en',GATE_FORMAT)
  assert.deepEqual(revisionFields(DURATION_FORMAT),[...revisionFields(GATE_FORMAT),'duration'])
  assert.deepEqual(projectSetup(old,d.paired),old)
  assert.throws(()=>projectSetup({...old,duration:DURATION_DEFAULT},d.paired))
  const setup={...old,section:'durationLab',format:DURATION_FORMAT,duration:DURATION_EXAMPLES.risk}
  assert.deepEqual(projectSetup(setup,d.paired),setup)
  assert.throws(()=>projectSetup({...setup,duration:{...DURATION_DEFAULT,mv:0}},d.paired))
})

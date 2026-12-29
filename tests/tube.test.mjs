import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {TUBE_EXAMPLES,TUBE_DEFAULT,tubeSettings,tubeSummary,tubeStudy,tubeTicksCsv,tubeSamplesCsv} from '../src/tube.mjs'
import {tubeInputs} from '../tools/tube-files.mjs'
import {certifyRamp} from '../validation/tube-kernel.mjs'
import {blankProject,lessonInputs} from '../tools/lessons.mjs'
import {projectSetup,ENVELOPE_FORMAT,TUBE_FORMAT,revisionFields} from '../src/project.mjs'

const {orders,summary}=tubeInputs()
const read=name=>tubeStudy(summary,TUBE_EXAMPLES[name])
const cli=(...args)=>spawnSync(process.execPath,[fileURLToPath(new URL('../tools/tube.mjs',import.meta.url)),...args],
  {encoding:'utf8',maxBuffer:8*1024*1024})

test('peak controls bind the event index to its own pulse order',()=>{
  for(const s of Object.values(TUBE_EXAMPLES))assert.deepEqual(tubeSettings(s),s)
  for(const patch of [{order:'ab'},{cap:1.25},{cap:8000000001},{cap:'400'},{index:15},{order:'BA',index:11},{x:0}])
    assert.throws(()=>tubeSettings({...TUBE_DEFAULT,...patch}))
  for(const x of [null,{},Object.create(TUBE_DEFAULT)])assert.throws(()=>tubeSettings(x))
  assert.throws(()=>tubeStudy({AB:summary.BA}))
})

test('the default cap clears every edge but not the continuous ramp',()=>{
  const r=read('missed')
  assert.deepEqual(r.global,{edges:'within',peak:'over'})
  assert.deepEqual(r.local,r.global)
  assert.equal(r.count,15)
  assert.equal(r.peakTick,2082)
  assert.deepEqual(r.event.edges,[408303216,408303217])
  assert.deepEqual(r.event.peak,[408303536,408303537])
  assert.deepEqual([r.event.from,r.event.to],[10921,10923])
  assert.deepEqual(r.event.excess,[319,321])
})

test('a cap inside the peak bracket never yields a one-sided claim',()=>{
  const assess=cap=>tubeStudy(summary,{...TUBE_DEFAULT,cap}).global.peak
  assert.equal(assess(4083035359),'over')
  assert.equal(assess(4083035360),'boundary')
  assert.equal(assess(4083035365),'boundary')
  assert.equal(assess(4083035370),'within')
  assert.equal(read('limit').local.peak,'within')
})

test('changing pulse order changes the peak tick and the measured excess',()=>{
  const r=read('reverse')
  assert.equal(r.count,11)
  assert.equal(r.peakTick,2094)
  assert.deepEqual(r.event.peak,[408342849,408342850])
  assert.deepEqual(r.event.excess,[871,873])
  assert.deepEqual(r.global,{edges:'within',peak:'over'})
  assert.deepEqual([r.event.from,r.event.to],[42454,42455])
})

test('local and global threshold conclusions stay distinct',()=>{
  const largest=read('largest'),small=read('close')
  assert.equal(largest.event.tick,3368)
  assert.equal(largest.event.excess[0],2630)
  assert.equal(largest.local.edges,'within')
  assert.equal(largest.global.edges,'over')
  assert.equal(small.event.tick,2091)
  assert.deepEqual(small.event.excess,[2,4])
  const differences=Object.values(summary).flatMap(r=>r.events.map(e=>e.excess[0]))
  assert.equal(Math.min(...differences),small.event.excess[0])
  assert.equal(Math.max(...differences),largest.event.excess[0])
})

test('every peak bracket separates the interior from both endpoints',()=>{
  for(const run of Object.values(summary)){
    assert.ok(run.maxTravel<288000000000)
    for(const r of run.events){
      assert.ok(r.peak[0]>r.edges[1])
      assert.ok(r.from>0&&r.to<65536&&r.to-r.from<=2)
      assert.ok(r.samples.every(([lo,hi])=>lo<=hi&&lo<=r.peak[1]))
      assert.ok(Math.max(...r.samples.map(x=>x[0]))>r.edges[1])
      assert.ok(r.visits>1)
    }
  }
})

test('fresh interval arithmetic agrees across the first two resets in both orders',()=>{
  for(const order of ['AB','BA']){
    const r=certifyRamp(order,38,34)
    assert.deepEqual(r.steps,orders[order].steps.slice(0,34))
    assert.deepEqual(r.readings,orders[order].readings.filter(x=>x[0]<=34))
    assert.ok(r.steps.every(x=>x[7]>=0&&x[8]<=800000000000))
    assert.deepEqual(r.readings[0].slice(0,3),order==='AB'?[1,1,1024]:[29,29,1024])
  }
})

test('the certificate generator enforces a bounded request and fails on unresolved enclosures',()=>{
  for(const args of [['A',38,1],['AB',49,1],['AB',7,1],['BA',41,6145],['AB',30,0]])
    assert.throws(()=>certifyRamp(...args),RangeError)
  assert.throws(()=>certifyRamp('AB',8,4096),/Cannot certify|Picard inclusion/)
})

test('archive validation rejects damaged times, speeds, samples, travel and codes',()=>{
  for(const edit of [
    x=>x.steps[1][0]=-1,x=>x.steps[1][5]=65537,x=>x.steps[1][8]=800000000000,
    x=>x.steps[1].pop(),x=>x.readings[0][2]++,x=>x.readings[0][0]++,
    x=>x.readings[1][4]=2e12,x=>x.details[0].samples.pop(),x=>x.details[0].samples[1][0]=-1,
    x=>x.details[0].tick++,x=>x.ticks=300,x=>x.steps.pop()
  ]){
    const copy=structuredClone(orders.AB)
    edit(copy)
    assert.throws(()=>tubeSummary(copy))
  }
})

test('per-clock exports keep the sample at the closing edge',()=>{
  const rows=tubeTicksCsv(orders.AB).trimEnd().split('\n').map(l=>l.split(','))
  const header=rows.shift()
  assert.equal(rows.length,6144)
  assert.equal(rows.filter(r=>r[header.indexOf('code')]!=='').length,384)
  assert.ok(rows.every(r=>r.length===header.length))
  assert.equal(rows[0][header.indexOf('charge_ticks')],'1')
  assert.equal(rows[30][header.indexOf('charge_ticks')],'29')
  assert.equal(rows[31][header.indexOf('charge_ticks')],'')
})

test('detail exports preserve both endpoints of the chosen peak tick',()=>{
  const r=read('reverse')
  const rows=tubeSamplesCsv(r).trimEnd().split('\n').slice(1).map(l=>l.split(','))
  assert.equal(rows.length,129)
  assert.equal(rows[0][2],'0')
  assert.equal(rows[128][2],'128')
  assert.deepEqual(rows.map(row=>row.slice(3,5).map(Number)),r.event.samples)
  assert.ok(rows.every(row=>row[0]==='BA'&&row[1]==='2094'))
})

test('CLI returns exact clock CSV, detail CSV and threshold decisions',()=>{
  assert.equal(cli('--csv').stdout,tubeTicksCsv(orders.AB))
  assert.equal(cli('--case','largest','--samples','--csv').stdout,tubeSamplesCsv(read('largest')))
  assert.equal(JSON.parse(cli('--cap','4083035361').stdout).global.peak,'boundary')
  for(const args of [['--samples'],['--case','toString'],['--cap','0.1'],['--order','ab'],['--index','11','--order','BA']])
    assert.equal(cli(...args).status,2)
})

test('the velocity certificate opens as a separate revision with an exact cap',()=>{
  const data=lessonInputs(),old=blankProject(data,'en',ENVELOPE_FORMAT)
  assert.deepEqual(revisionFields(TUBE_FORMAT),[...revisionFields(ENVELOPE_FORMAT),'tube'])
  assert.deepEqual(projectSetup(old,data.paired),old)
  assert.throws(()=>projectSetup({...old,tube:TUBE_DEFAULT},data.paired))
  const setup={...old,section:'tubeLab',format:TUBE_FORMAT,tube:TUBE_EXAMPLES.boundary}
  assert.deepEqual(projectSetup(setup,data.paired),setup)
  assert.throws(()=>projectSetup({...setup,tube:{...TUBE_DEFAULT,cap:null}},data.paired))
})


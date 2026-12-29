import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {DEFAULTS,simulate,PERIODS,SAMPLE_RATE,TRIP_CODE} from '../src/lab.mjs'
import {IDEAL,PHASES,BANDWIDTHS,readout,readoutSetup,phaseCsv,clockCsv,explainSwitch,prepareReadout} from '../src/readout.mjs'

const example=JSON.parse(readFileSync('examples/readout.json','utf8'))
const data=JSON.parse(readFileSync('validation/phases.json','utf8'))
const run=(...args)=>execFileSync(process.execPath,['tools/run.mjs',...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']})

test('reusing the motion preserves results across analog changes, hold changes and caller edits',()=>{
  const settings={...example.config}
  const measure=prepareReadout(settings,'step')
  settings.holdSamples=1
  settings.voltagePct=0
  for(const front of [IDEAL,example.front,{parasiticPct:200,bandwidthRatio:16},IDEAL]){
    for(const holdSamples of [1,16,4]){
      const fresh=readout({...example.config,holdSamples},'step',front)
      const observed=measure(front,holdSamples)
      assert.deepEqual(observed,fresh)
      observed.phases[0].samples[0].code=0
    }
  }
  assert.deepEqual(measure(),readout(example.config,'step'))
  assert.throws(()=>measure(IDEAL,17))
})

test('the 32 interleaved clocks cover every RK node exactly once, excluding the stop',()=>{
  for(const config of [DEFAULTS,{...DEFAULTS,frequencyKHz:413,voltagePct:125},{...DEFAULTS,voltagePct:0}]){
    for(const drive of ['step','ramp']){
      const ref=simulate(config,drive)
      const {phases,hitUs}=readout(config,drive)
      assert.equal(hitUs,ref.hitUs)
      assert.equal(phases.length,32)
      const end=PERIODS*1000/config.frequencyKHz
      let total=0
      for(const p of phases){
        assert.equal(p.samples.length,hitUs===null?(p.phase===0?193:192):
          Math.ceil(hitUs*config.frequencyKHz*SAMPLE_RATE/1000-p.phase/PHASES))
        total+=p.samples.length
        for(const [i,s] of p.samples.entries()){
          assert.ok(Math.abs(s.us-(i+p.phase/PHASES)*1000/config.frequencyKHz/SAMPLE_RATE)<1e-10)
          if(hitUs!==null)assert.ok(s.us<hitUs)
          else assert.ok(s.us<=end+1e-10)
        }
      }
      if(hitUs===null) assert.equal(total,6145)
      assert.deepEqual(phases[0].samples.map(p=>p.code),ref.samples.map(p=>p.code))
      assert.equal(phases[0].longest,ref.longest)
    }
  }
})

test('fixed study is reproducible across all 372 traces, phases and persistence settings',()=>{
  execFileSync(process.execPath,['tools/phases.mjs','--check'])
  assert.equal(data.traces.length,372)
  assert.equal(data.count,PHASES)
  assert.deepEqual(data.summary[3],{hold:4,flips:38,hitFlips:33,falseAlarms:768,misses:502})
  const grid=JSON.parse(readFileSync('validation/study.json','utf8'))
  for(const [i,t] of data.traces.entries()){
    const row=grid.rows[i>>1]
    assert.equal(t.drive,i%2?'ramp':'step')
    assert.equal(t.voltagePct,row.voltagePct)
    assert.equal(t.dampingMilli,row.dampingMilli)
    assert.equal(t.hit,row[t.drive+'HitUs']!==null)
    assert.equal(t.longest[0],row[t.drive+'Longest'])
  }
  for(const r of data.summary){
    const votes=data.traces.map(t=>t.longest.map(x=>x>=r.hold))
    const changes=votes.map(v=>new Set(v).size===2)
    assert.equal(changes.filter(Boolean).length,r.flips)
    assert.equal(changes.filter((c,i)=>c&&data.traces[i].hit).length,r.hitFlips)
    for (const hit of [false,true]) {
      const count=votes.filter((v,i)=>data.traces[i].hit===hit).flat().filter(v=>v!==hit).length
      assert.equal(count,hit?r.misses:r.falseAlarms)
    }
  }
})

test('the close call changes by one phase slot with unchanged mechanical motion',()=>{
  const {config,front,drive}=readoutSetup(example)
  const {phases,hitUs}=readout(config,drive,front)
  assert.equal(hitUs,simulate(config,drive).hitUs)
  assert.deepEqual(phases.filter(p=>p.alarmUs!==null).map(p=>p.phase),[10,11,12,13,14,15,16,17])
  assert.equal(phases[9].alarmUs,null)
  assert.equal(phases[9].leadUs,null)
  assert.equal(phases[10].alarmUs,8.3203125)
  assert.equal(phases[10].leadUs,hitUs-8.3203125)
  assert.deepEqual(phases[10].samples.slice(-4).map(p=>p.code),[1538,1662,1830,2148])
  assert.equal(phases[10].samples.at(-5).code<TRIP_CODE,true)
})

test('a stationary plate stays at code 1024 under every filter setting',()=>{
  for(const bandwidthRatio of BANDWIDTHS){
    const r=readout({...DEFAULTS,voltagePct:0},'step',{bandwidthRatio,parasiticPct:200})
    for(const p of r.phases){
      assert.ok(p.samples.every(s=>s.code===1024&&!s.alarm))
      assert.equal(p.longest,0)
      assert.equal(p.leadUs,null)
    }
  }
})

test('switch explanation distinguishes a below-threshold clock from a clock lost at the stop',()=>{
  const {phases}=readout(example.config,example.drive,example.front)
  const early=explainSwitch(phases,10,4)
  assert.equal(early.other,9)
  assert.deepEqual(early.clocks.filter(c=>c.breaks).map(c=>[c.index,c.trip.code,c.quiet.code]),[[10,1538,1535]])
  const late=explainSwitch(phases,18,4)
  assert.equal(late.other,17)
  assert.deepEqual(late.clocks.filter(c=>c.breaks).map(c=>[c.index,c.trip.code,c.quiet]),[[13,2287,null]])
  assert.equal(explainSwitch(readout(DEFAULTS,'step').phases,0,2),null)
})

test('the parasitic is normalized to total rest capacitance and leaves arrival unchanged',()=>{
  const r=simulate(DEFAULTS,'step')
  const measured=readout(DEFAULTS,'step',{bandwidthRatio:0,parasiticPct:100})
  assert.equal(measured.hitUs,r.hitUs)
  for(const [i,p] of measured.phases[0].samples.entries()){
    assert.equal(p.code,Math.round(512*(1+1/(1-r.points[i*8].u))))
  }
})

test('refining RK and filter by 4x preserves the sampled codes for both drives and all bandwidths',()=>{
  for(const bandwidthRatio of BANDWIDTHS)for(const drive of ['step','ramp']){
    for(const voltagePct of [96,98,110,125]){
      const [a,b]=[512,2048].map(resolution=>readout({...DEFAULTS,voltagePct},drive,
        {bandwidthRatio,parasiticPct:25},resolution))
      for(const p of a.phases)assert.deepEqual(p.samples,b.phases[p.phase].samples)
    }
  }
})

test('new experiment files and front-end bounds are strict and distinct from the old schema',()=>{
  for(const bad of [null,{},DEFAULTS,{...example,other:0},{...example,phase:32},
    {...example,phase:-1},{...example,phase:1.25},{...example,drive:'Step'},
    {...example,front:{...IDEAL,parasiticPct:201}},{...example,front:{...IDEAL,bandwidthRatio:-1}},
    {...example,front:{...IDEAL,parasiticPct:'10'}},{...example,front:{...IDEAL,extra:1}},
    {...example,front:{bandwidthRatio:0}},{...example,config:{...DEFAULTS,phase:0}}])
      assert.throws(()=>readoutSetup(bad))
  assert.throws(()=>readout(DEFAULTS,'step',IDEAL,256))
  assert.throws(()=>run('examples/step.json','--clocks'))
  assert.throws(()=>run('examples/readout.json','--sensor'))
})

test('CLI and UI share both CSVs and support previous settings for the ideal phase sweep',()=>{
  assert.equal(run('examples/step.json','--phases'),phaseCsv(DEFAULTS))
  const phases=run('examples/readout.json','--phases')
  assert.equal(phases,phaseCsv(example.config,example.front))
  assert.equal(phases.trim().split('\r\n').length,65)
  const clocks=run('examples/readout.json','--clocks')
  assert.equal(clocks,clockCsv(example))
  assert.equal(clocks.trim().split('\r\n').length,15)
  assert.ok(clocks.endsWith('8.3203125,4091,2148,4,1,1\r\n'))
})

test('independent SI solution matches all reference codes, stop times and alarm indices',()=>{
  const ref=JSON.parse(readFileSync('validation/readout.json','utf8'))
  const rtl=JSON.parse(readFileSync('validation/readout-rtl.json','utf8'))
  assert.equal(ref.sequences,640)
  assert.equal(ref.rows.length*PHASES,ref.sequences)
  assert.equal(ref.changedCodes,0)
  let clocks=0
  for(const row of ref.rows){
    const {hitUs,phases}=readout(row.config,row.drive,row.front)
    assert.equal(hitUs===null,row.hitUs===null)
    if(hitUs!==null)assert.ok(Math.abs(row.hitUs-hitUs)<1e-5)
    const bytes=Buffer.alloc(row.clocks*2)
    let count=0
    for(const p of phases){
      const index=p.samples.findIndex(s=>s.alarm)
      assert.equal(index<0?null:index,row.firstAlarmIndices[p.phase])
      p.samples.forEach((s,i)=>{
        bytes.writeUInt16LE(s.code,(i*PHASES+p.phase)*2)
        count++
      })
    }
    assert.equal(count,row.clocks)
    assert.equal(createHash('sha256').update(bytes).digest('hex'),row.referenceCodesSha256)
    clocks+=count
  }
  assert.equal(clocks,ref.clocks)
  assert.equal(rtl.trajectorySamples,clocks)
  assert.equal(rtl.frames,ref.sequences)
  assert.equal(rtl.mismatches,0)
})

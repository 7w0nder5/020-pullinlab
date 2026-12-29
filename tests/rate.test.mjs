import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {cycle,phaseErrorNs,compareEdges,replay} from '../fpga/rate/deadlines.mjs'
import {buildTiming} from '../fpga/rate/timing.mjs'

const file=path=>readFileSync(new URL('../'+path,import.meta.url))
const gen=JSON.parse(file('fpga/generation.json'))

test('the fractional enable never accumulates drift or skips a sample phase',()=>{
  let steps=0,accumulator=64,max=0
  for(let clock=0;clock<135*4096;clock++){
    if(accumulator>=128){accumulator-=128;continue}
    assert.equal(cycle(steps),clock)
    assert.equal(cycle(steps+128)-clock,135)
    assert.ok([33,34].includes(cycle(steps+32)-clock))
    max=Math.max(max,Math.abs(phaseErrorNs(steps)))
    accumulator+=7
    steps++
  }
  assert.equal(steps,128*4096)
  assert.equal(max,500/54)
  assert.equal(accumulator,64)
})

test('every window agrees with the original pre-cut data and declared control delays',()=>{
  const {frames,alarms,cuts,worst}=replay()
  assert.deepEqual([frames.length,alarms,cuts],[5120,3800,2252])
  assert.deepEqual(worst.map(r=>[r.id,r.cut,r.scheduledNs.toFixed(3)]),
    [[9,457,'13.984'],[171,407,'11.365'],[173,371,'17.062'],[23248,779,'2.675']])
  const last=worst[3]
  assert.deepEqual([last.phase,last.rule,last.delay,cycle(last.cut)],[11,1,64,822])
  assert.ok(last.idealNs>10 && last.scheduledNs<3)
  for(const [alarm,cut] of frames){
    if(cut===null)continue
    assert.ok(alarm!==null)
    assert.ok(Math.abs((cycle(cut)-cycle(alarm))/54-(cut-alarm)/51.2)<1/54)
  }
  const stream=file('fpga/expected.bin')
  for(const index of [0,8,12,13,15,19,21]){
    const altered=Buffer.from(stream)
    altered[index]^=index===21?8:1
    assert.throws(()=>compareEdges(altered,gen))
  }
  assert.throws(()=>compareEdges(stream.subarray(0,-1),gen))
})

test('offline clock and cutoff view is regenerated from the exact reference stream',()=>{
  const html=buildTiming()
  assert.equal(file('docs/rate.html').toString(),html)
  assert.ok(!html.includes('/*REPLAY*/null'))
})

test('every routed board passes its independently propagated PLL constraint',()=>{
  const evidence=JSON.parse(file('fpga/rate/results.json'))
  const expectedFiles=file('tools/distribution.txt').toString().split(/\r?\n/)
  for(const path of ['fpga/rate/rate_engine.sv','fpga/rate/rate_board.sv','fpga/rate/rate_uart_tb.sv',
    'fpga/rate/rate_engine_tb.sv','fpga/rate/flow.py','fpga/expected.bin','fpga/icebreaker.pcf']){
    assert.ok(Object.hasOwn(evidence.sourcesSha256,path),path)
  }
  for(const [name,hash] of Object.entries(evidence.sourcesSha256)){
    assert.ok(expectedFiles.includes(name),name)
    assert.equal(createHash('sha256').update(file(name)).digest('hex'),hash,name)
  }
  assert.equal(evidence.physicalBoardTested,false)
  assert.equal(evidence.externalSamplingTested,false)
  assert.equal(evidence.pllAnalogTested,false)
  assert.equal(evidence.windowOnly,true)
  assert.deepEqual([evidence.inputMHz,evidence.pllMHz,evidence.steps,evidence.clocks],[12,54,128,135])
  assert.equal(evidence.pllMHz*1e6*evidence.steps/evidence.clocks,51200000)
  assert.equal(evidence.pllMHz*1e6/evidence.uartClocksPerBit,evidence.uartBaud)
  assert.deepEqual(evidence.routes.map(r=>r.seed),[1,2,3])
  for(const r of evidence.routes){
    assert.equal(r.utilization.ICESTORM_PLL.used,1)
    assert.ok(r.constraintMHz>=54 && r.constraintMHz<54.1 && r.achievedMHz>=r.constraintMHz)
    assert.ok(r.bitstreamBytes>0)
    for(const ext of ['bin','asc','json','log'])
      assert.match(evidence.artifactsSha256['route'+r.seed+'.'+ext],/^[0-9a-f]{64}$/)
  }
  assert.equal(evidence.rtl,'uart bytes=81928 frames=5120 clocks_per_bit=54 mismatches=0')
  assert.equal(evidence.genericNetlist,evidence.rtl)
  const count=gen.cases.reduce((n,c)=>n+c.observationTicks,0)*32*4*10
  assert.equal(evidence.engine,'frames=5120 steps='+count+' pauses=140800 samples=80720 peak128=64 mismatches=0')
})

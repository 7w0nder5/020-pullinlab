import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {runInNewContext} from 'node:vm'

const read = p => readFileSync(new URL('../'+p,import.meta.url))
const evidence = JSON.parse(read('fpga/uniform/results.json'))
const digest = b => createHash('sha256').update(b).digest('hex')

test('external sample clock and timing closure on both physical tops',()=>{
  const files = new Set(read('tools/distribution.txt').toString().split(/\r?\n/))
  for(const [p,d] of Object.entries(evidence.sourcesSha256)) {
    assert.ok(files.has(p),p)
    assert.equal(digest(read(p)),d,p)
  }
  assert.equal(evidence.externalClockHz,51200000)
  assert.equal(evidence.periodFs*evidence.externalClockHz,1e15)
  assert.ok(evidence.tools.nextpnr.includes('nextpnr-ice40'))
  for(const [mode,counts] of [['sweep',[414,8]],['live',[237,0]]]){
    const r=evidence.results[mode]
    assert.deepEqual(r.routes.map(v=>v.seed),[1,2,3])
    for(const {timing,utilization:u} of r.routes){
      assert.ok(timing.constraint>=51.2 && timing.constraint<51.21 && timing.achieved>=timing.constraint)
      assert.equal(u.ICESTORM_PLL.used,0)
      assert.deepEqual([u.ICESTORM_LC.used,u.ICESTORM_RAM.used],counts)
    }
    assert.equal(r.net,r.rtl)
    assert.match(r.net,/overruns=0 mismatches=0$/)
  }
})

test('independent packet encoder reproduces all RTL and netlist bytes',()=>{
  function encode(x){
    let crc=0
    for(let i=23;i>=0;i--){
      const tap=(x>>i ^ crc>>3)&1
      crc=((crc<<1)&15)^(tap?3:0)
    }
    return [128|(x>>>17),(x>>>10)&127,(x>>>3)&127,((x&7)<<4)|crc]
  }
  const sweep=[],live=[],src=read('fpga/expected.bin')
  for(let k=0;k<5120;k++){
    const p=8+k*16
    const alarm=src.readUInt16BE(p+8)!==65535
    const cut=src.readUInt16BE(p+10)!==65535
    sweep.push(...encode(k*1024+512*alarm+256*cut+32*src[p+12]+src[p+14]))
  }
  for(let i=0;i<512;i++)
    live.push(...encode(2**23+i*1024+(i<=508?512+i+3:0)))
  for(const [mode,raw] of Object.entries({sweep,live})){
    for(const stage of ['rtl','net'])
      assert.equal(digest(Buffer.from(raw)),evidence.artifactsSha256[mode+'/'+stage+'.bin'])
  }
})

test('window budget includes preparation and the one-cycle rearm',()=>{
  const text=read('docs/uniform.html').toString()
  const begin=text.indexOf('function budget(')
  const end=text.indexOf('const en=',begin)
  assert.ok(begin>=0 && end>begin)
  const budget=runInNewContext(text.slice(begin,end)+';budget')
  for(const n of [366,367,368,369,372,408,458,512,780])for(const bytes of [4,8,16])for(const baud of [1,3,6]){
    const r=budget(n,bytes,baud)
    assert.equal(r.wire,Math.ceil(bytes*512/baud))
    assert.equal(r.slack,n-r.wire-26)
  }
  assert.equal(budget(372,4,6).slack,4)
  assert.equal(budget(512,4,6).slack,144)
  assert.ok(budget(372,4,3).slack<0)
})

test('scope keeps send, busy and latched overrun aligned with the wave_tb rising edges',()=>{
  const html=read('docs/uniform.html').toString()
  const {sample,trigger}=runInNewContext(
    html.slice(html.indexOf('function budget('),html.indexOf('const en='))+';({sample,trigger})')
  // Post-edge transitions from fpga/uniform/wave_tb.sv. Count the initial
  // high state at 0. Rejection keeps overrun set until the next reset.
  for(const [gap,busy,overrun] of [
    [367,[0,367],[367]],
    [368,[0,367,368,735],[]],
    [372,[0,367,372,739],[]]
  ]){
    const changes={send:[],busy:[],overrun:[]}
    let prev={send:0,busy:0,overrun:0}
    for(let cycle=0;cycle<760;cycle++){
      const next=sample(gap,cycle)
      for(const key of Object.keys(changes)){
        assert.ok(next[key]===0 || next[key]===1)
        if(next[key]!==prev[key])changes[key].push(cycle)
      }
      prev=next
    }
    assert.deepEqual(changes,{send:[0,1,gap,gap+1],busy,overrun})
  }
  for(let i=504;i<512;i++)assert.equal(trigger(i),i<=508?i+3:null)
})

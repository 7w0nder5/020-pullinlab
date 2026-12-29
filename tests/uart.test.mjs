import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {UART_CASES,UART_LENGTH,UART_DEFAULT,uartSettings,uartFrame,uartFrameIndex,unpackTx,receiveTx,txProbe,txCsv} from '../src/uart.mjs'
import {populationCase,populationIndex,populationRecord,POP_DELAYS} from '../src/population.mjs'
import {prepareCutoff,CUT_DELAYS} from '../src/cutoff.mjs'
import {NOISE_RULES} from '../src/noise.mjs'

const read=path=>readFileSync(new URL('../'+path,import.meta.url))
const raw=gunzipSync(read('validation/uart-edges.gz'))
const capture=unpackTx(raw)
const nominal=receiveTx(capture)
const slow=receiveTx(capture,{...UART_DEFAULT,errorPpm:-43751})
const fast=receiveTx(capture,{...UART_DEFAULT,errorPpm:55556})
const reference=JSON.parse(read('validation/uart-reference.json'))
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const cli=(...args)=>execFileSync(process.execPath,[fileURLToPath(new URL('../tools/uart.mjs',import.meta.url)),...args],
  {encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:8*1024*1024})

test('TX transitions alone recover the exact stream without looking up the expected bytes',()=>{
  assert.equal(capture.edges.length,315088)
  assert.deepEqual(Buffer.from(capture.bytes),read('fpga/expected.bin'))
  assert.equal(capture.starts[0],9)
  assert.equal(capture.starts.at(-1),12439427)
  assert.equal(capture.edges.at(-1),12439535)
  assert.equal(capture.starts[8],970)
  assert.equal(capture.starts[24]-capture.starts[8],2383)
  for(let j=9;j<UART_LENGTH;j++)if((j-8)%16)assert.equal(capture.starts[j]-capture.starts[j-1],120)
})

test('timing provenance includes both the source testbench and the recorded netlist',()=>{
  const props=JSON.parse(read('validation/uart.json'))
  const board=JSON.parse(read('fpga/implementation.json'))
  assert.equal(props.netlistSha256,board.results.synthesis.netlistSha256)
  assert.equal(props.edgeSha256,sha(raw))
  assert.equal(props.tickDifferences,0)
  for(const map of [props.sourceSha256,reference.sourcesSha256])
    for(const [name,hash] of Object.entries(map))assert.equal(sha(read(name)),hash,name)
})

test('an odd edge count, premature end, zero delay and a displaced data edge are rejected',()=>{
  for(const bad of [null,[],new Uint8Array(),raw.subarray(0,-2),raw.subarray(0,-4)])assert.throws(()=>unpackTx(bad))
  for(const delta of [0,1,-1]){
    const bad=Buffer.from(raw)
    bad.writeUInt16LE(delta?bad.readUInt16LE(2)+delta:0,2)
    assert.throws(()=>unpackTx(bad))
  }
})

test('the frame directory has exactly one slot per case, phase, rule and delay',()=>{
  let index=0
  for(const id of UART_CASES)for(let phase=0;phase<32;phase++)for(let rule=0;rule<4;rule++)for(const delay of CUT_DELAYS){
    const frame=uartFrame(capture.bytes,index)
    assert.equal(uartFrameIndex(id,phase,rule,delay),index)
    assert.deepEqual([frame.id,frame.phase,frame.rule,frame.delay,frame.offset],[id,phase,rule,delay,index*16+8])
    index++
  }
  assert.equal(index,5120)
  for(const args of [[0,0,1,0],[9,32,0,0],[9,0,-1,0],[171,0,3,1]])assert.throws(()=>uartFrameIndex(...args))
})

test('5,120 records match direct consecutive counts and physical deadlines',()=>{
  let alarms=0,cuts=0
  for(const id of UART_CASES){
    const {config,drive}=populationCase(id)
    const {motion,series}=prepareCutoff(config,drive)
    const record=populationRecord(id)
    for(const {phase,samples} of series.phases)for(const [rule,[threshold,n]] of NOISE_RULES.entries()){
      let run=0,trip=null
      for(const [i,{code}] of samples.entries()){
        run=code>=threshold?Math.min(n,run+1):0
        if(run===n&&trip===null)trip=i*32+phase
      }
      for(const delay of CUT_DELAYS){
        const f=uartFrame(capture.bytes,uartFrameIndex(id,phase,rule,delay))
        const cut=trip!==null&&trip+delay<motion.positions.length?trip+delay:null
        assert.deepEqual([f.run,f.trip,f.cut,f.samples,f.index],[run,trip,cut,samples.length,trip===null?0:trip>>5])
        if(trip!==null)alarms++
        if(cut!==null)cuts++
        if(POP_DELAYS.includes(delay)){
          const slot=populationIndex(rule,delay,0)
          assert.equal(!!(record[slot.alarm]&(1<<phase)),trip!==null)
          assert.equal(!!(record[slot.cut]&(1<<phase)),cut!==null)
        }
      }
    }
  }
  assert.deepEqual([alarms,cuts],[3800,2252])
})

test('frame validation distinguishes absent events and rejects inconsistent fields',()=>{
  assert.equal(uartFrame(capture.bytes,183).cut,null)
  for(const [offset,value] of [[3,8],[4,1],[5,3],[7,16],[9,2],[11,12],[12,2],[13,29],[14,2],[15,0]]){
    const copy=capture.bytes.slice()
    copy[8+offset]=value
    assert.throws(()=>uartFrame(copy,0),undefined,String(offset))
  }
  assert.throws(()=>uartFrame(capture.bytes,5120))
  assert.throws(()=>uartFrame(capture.bytes.subarray(1),1))
})

test('receiver settings are exact integers and byte numbers count from the header',()=>{
  for(const bad of [null,{},...['0',0.25,100001,-100001].map(errorPpm=>({...UART_DEFAULT,errorPpm})),
    {...UART_DEFAULT,phase:16},{...UART_DEFAULT,byte:81928},{...UART_DEFAULT,baud:1}])
    assert.throws(()=>uartSettings(bad))
  assert.equal(txProbe(capture,nominal,7).field,'header')
  assert.equal(txProbe(capture,nominal,8).field,'id')
  assert.equal(txProbe(capture,nominal,81927).field,'samples')
  assert.throws(()=>txProbe(capture,nominal,-1))
})

test('at matched clocks, a header start exactly on a receiver tick uses the new low level',()=>{
  assert.equal(nominal.good,81928)
  assert.equal(nominal.first,null)
  const p=txProbe(capture,nominal)
  assert.equal(p.original,0x50)
  assert.deepEqual(p.samples.map(s=>s.x),[6,18,30,42,54,66,78,90,102,114])
  assert.ok(p.samples.every(s=>s.inside&&s.expected===s.value))
})

test('every integer clock phase is clean at the two analytic baud boundaries',()=>{
  for(const errorPpm of [-43750,55555])for(let phase=0;phase<16;phase++){
    const r=receiveTx(capture,{errorPpm,phase,byte:0})
    assert.equal(r.good,UART_LENGTH)
    assert.equal(r.extra,0)
  }
})

test('one ppm past the slow bound, the stop sample lands in the next start bit',()=>{
  assert.deepEqual([slow.good,slow.badData,slow.badStop,slow.missed,slow.extra,slow.first],[81902,0,9,17,10,129])
  const p=txProbe(capture,slow,129)
  assert.equal(p.field,'trip')
  assert.equal(p.original,p.received)
  assert.equal(p.stop,false)
  assert.ok(p.samples[9].x>=120)
  assert.equal(p.samples[9].inside,false)
  assert.equal(p.samples[9].value,0)
  assert.equal(capture.starts[130]-p.start,120)
})

test('a missed start is not reported as a corrupt data byte',()=>{
  const p=txProbe(capture,slow,130)
  assert.equal(p.received,-1)
  assert.deepEqual(p.samples,[])
})

test('one ppm above the fast bound, the stop sample still sees the MSB',()=>{
  assert.deepEqual([fast.good,fast.badStop,fast.missed,fast.first],[81925,3,0,2939])
  const p=txProbe(capture,fast,2939)
  assert.ok(p.samples[9].x<108)
  assert.equal(p.samples[9].value,0)
  assert.equal(p.original,9)
  assert.equal(p.received,9)
})

test('a high stop bit does not guarantee intact data',()=>{
  const run=receiveTx(capture,{errorPpm:75000,phase:0,byte:83})
  const p=txProbe(capture,run)
  assert.equal(p.stop,true)
  assert.notEqual(p.original,p.received)
  assert.equal(run.badData,5641)
  assert.ok(p.samples.some(s=>s.expected!==s.value))
})

test('the edge-driven receiver matches a clock-by-clock reference at all 5,243,392 byte positions',()=>{
  assert.equal(reference.rows.length,64)
  const raw=Buffer.alloc(2*UART_LENGTH)
  for(const row of reference.rows){
    const {errorPpm,phase}=row
    const r=receiveTx(capture,{errorPpm,phase,byte:0})
    const {good,badData,badStop,missed,extra,first}=r
    for(let k=0;k<UART_LENGTH;k++)raw.writeUInt16LE(r.received[k]===-1?65535:r.received[k]+256*r.stop[k],k*2)
    assert.deepEqual({errorPpm,phase,good,badData,badStop,missed,extra,first,sha256:sha(raw)},row)
  }
})

test('the CLI preserves signs, empty results and assignment conflicts',()=>{
  assert.equal(JSON.parse(cli('--first')).detail,null)
  const result=JSON.parse(cli('--errorPpm','-43751','--first'))
  assert.equal(result.detail.byte,129)
  assert.deepEqual(result,JSON.parse(cli('--errorPpm=-43751','--first')))
  assert.throws(()=>cli('--errorPpm','-043751'))
  assert.throws(()=>cli('--first','--byte','8'))
  assert.throws(()=>cli('--byte','8','--csv'))
})

test('CSV uses source byte positions even when the receiver loses a start',()=>{
  const csv=txCsv(capture,slow)
  assert.equal(cli('--errorPpm=-43751','--csv'),csv)
  const lines=csv.trimEnd().split('\r\n')
  assert.equal(lines.length,81929)
  assert.match(lines[130],/^129,7,trip,\d+,96,96,stop,-43751,0$/)
  assert.match(lines[131],/^130,7,cut,\d+,\d+,,missed,-43751,0$/)
})


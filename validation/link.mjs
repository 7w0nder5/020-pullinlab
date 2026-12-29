import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {gzipSync,gunzipSync} from 'node:zlib'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {LINK_SCENARIOS,linkReplay} from '../src/link.mjs'
import {unpackTx,UART_TICKS} from '../src/uart.mjs'

const root=new URL('../',import.meta.url)
const read=file=>readFileSync(new URL(file,root))
const sha=data=>createHash('sha256').update(data).digest('hex')
const sources=['fpga/expected.bin','fpga/generation.json','fpga/implementation.json','fpga/README.md','fpga/board.sv',
  'src/uart.mjs','validation/uart.cpp','validation/uart.py','validation/uart.json','validation/uart-edges.gz',
  'validation/uart-reference.json','validation/uart_trace_tb.sv','validation/uart_capture.py',
  'link/uart_rx_12x.sv','link/pl20_parser.sv','link/link_top.sv','link/link_tb.sv','link/formal.ys',
  'link/synth.ys','link/README.md','link/run.py']
const artifacts=['formal.log','synthesis.log','netlist.v',
  ...LINK_SCENARIOS.flatMap(name=>['rtl_'+name+'.log','netlist_'+name+'.log'])]
const timing=['validation/link_pulses.sv','validation/link_pulses.py']
const attachment='validation/link-artifacts.gz'
const reportName='validation/link.json'
const pulseName='validation/link-pulses.gz'
const filesHash=names=>Object.fromEntries(names.map(n=>[n,sha(read(n))]))

function verifyCase(signal,result,logs){
  const {events,rows,stimulus:s}=signal
  const captured=s.scenario==='captured'
  const hex=Array.from(captured?s.edges:s.bytes,n=>n.toString(16).padStart(captured?8:2,'0')+'\n').join('')
  assert.equal(sha(hex),result.stimulusSha256)
  assert.equal(sha(s.bytes),result.inputSha256)
  assert.equal(s.bytes.length,result.streamBytes)
  for(const k of ['stopFaultByte','gapAfterByte','startGlitchBeforeByte'])assert.equal(s[k],result[k])
  for(const event of events)assert.ok(event.every((x,i)=>i===0||Number.isInteger(x)))
  for(const stage of ['rtl','netlist']){
    const log=logs[stage+'_'+s.scenario+'.log']
    assert.equal(sha(log),result[stage+'LogSha256'])
    assert.equal(sha(log),result.eventSha256)
    const lines=log.toString('ascii').trimEnd().split(/\r?\n/)
    assert.match(lines.pop(),/^link\/link_tb\.sv:132: \$finish called at \d+ \(1ps\)$/)
    assert.equal(lines.length,events.length)
    for(let i=0;i<lines.length;i++)assert.equal(lines[i],events[i].join(' '),s.scenario+' '+stage+' '+i)
  }
  assert.equal(result.rtlNetlistMismatches,0)
  assert.equal(result.fieldMismatches,0)
  assert.equal(result.frames,signal.frames)
  assert.equal(result.receivedBytes,signal.received)
  assert.equal(result.syncEvents,signal.syncs)
  assert.equal(result.completeEvents,signal.completions)
  const only=key=>events.filter(e=>e[0]===key).map(e=>e.slice(1))
  assert.deepEqual(result.syncPositions,only('SYNC').flat())
  assert.deepEqual(result.completionPositions,only('COMPLETE'))
  assert.deepEqual(result.errorEvents,only('ERROR'))
  const errors={}
  for(const [code] of result.errorEvents)errors[code]=(errors[code]??0)+1
  assert.deepEqual(errors,result.errorsByCode)
  if(signal.errors){
    assert.deepEqual(events,result.orderedEvents)
    assert.deepEqual(result.firstRecoveredFrame,only('FRAME').at(-1))
    assert.equal(signal.frames,1)
    assert.equal(signal.syncs,s.scenario==='bad_stop'||s.scenario==='dropped_byte'?2:1)
    assert.equal(signal.errors,1)
    assert.equal(signal.completions,0)
  }else{
    assert.equal(signal.frames,5120)
    assert.equal(signal.completions,1)
    assert.equal(signal.syncs,1)
    assert.equal(signal.received,81928)
    assert.equal(result.firstRecoveredFrame,null)
    assert.ok(!Object.hasOwn(result,'orderedEvents'))
  }
  const pulses=[s.scenario]
  for(const r of rows){
    pulses.push(['R',r.rxTick,r.uartError===1?4:r.uartError===2?2:1,r.byte??0].join(' '))
    if(r.flags)pulses.push(['P',r.parserTick,r.flags,Number(r.synced),r.received,r.latched,r.code].join(' '))
  }
  return {record:pulses.join('\n')+'\n',outputs:pulses.length-1}
}

export function verifyLink(){
  const report=JSON.parse(read(reportName))
  assert.equal(report.schema,'pullinlab-link-receiver-v2')
  assert.deepEqual(report.sourceSha256,filesHash(sources))
  assert.deepEqual(report.pulses.sources,filesHash(timing))
  assert.equal(report.pulses.name,pulseName)
  assert.equal(report.artifacts.name,attachment)
  const zip=read(attachment)
  assert.equal(sha(zip),report.artifacts.sha256)
  const data=JSON.parse(gunzipSync(zip))
  assert.deepEqual(Object.keys(data),artifacts)
  const logs=Object.fromEntries(artifacts.map(name=>[name,Buffer.from(data[name],'base64')]))
  assert.equal(sha(logs['netlist.v']),report.synthesis.netlistSha256)
  assert.equal(report.formal.successes,4)
  assert.equal(logs['formal.log'].toString().split('SAT proof finished - no model found: SUCCESS!').length-1,4)
  assert.equal(report.synthesis.cells,358)
  assert.match(logs['synthesis.log'].toString(),/^\s+358 cells$/m)
  assert.equal(report.selfTest.rejected,74)
  assert.equal(report.selfTest.mutations.length,74)
  assert.equal(new Set(report.selfTest.mutations).size,74)
  assert.deepEqual(report.results.map(r=>r.name),LINK_SCENARIOS)
  assert.equal(report.protocol.clockHz,12000000)
  assert.equal(report.protocol.baud,1000000)
  assert.equal(report.protocol.header,'PL20v001')
  assert.equal(report.protocol.recordBytes,16)
  const deltas=gunzipSync(read('validation/uart-edges.gz'))
  const capture=unpackTx(deltas)
  assert.deepEqual(Buffer.from(capture.bytes),read('fpga/expected.bin'))
  const {edges,starts,bytes}=capture,c=report.results[1].capture
  const gaps=Array.from(starts.subarray(1),(value,i)=>value-starts[i]-120)
  const edgeSha256=sha(deltas)
  assert.deepEqual(c,{format:'PullInLab/TX/1',ticks:UART_TICKS,transitions:edges.length,bytes:bytes.length,
    firstStart:starts[0],lastStart:starts.at(-1),lastEdge:edges.at(-1),maxGap:edges.reduce((n,x,i)=>Math.max(n,x-(edges[i-1]??0)),0),
    tickDifferences:0,source:'validation/uart-edges.gz',compressedSha256:sha(read('validation/uart-edges.gz')),
    edgeSha256,decodedSha256:sha(bytes),decodedByteMismatches:0,interByteIdleTicks:gaps.reduce((a,b)=>a+b,0),
    maxInterByteIdleTicks:gaps.reduce((a,b)=>Math.max(a,b),0),tailIdleTicks:UART_TICKS-starts.at(-1)-120,
    rtlObservedEdgeSha256:edgeSha256,netlistObservedEdgeSha256:edgeSha256})
  const parts=[]
  let linkPulses=0,linkFrames=0,linkErrors=0
  for(const result of report.results){
    const signal=linkReplay(capture,result.name)
    const {record,outputs}=verifyCase(signal,result,logs)
    parts.push(record)
    linkPulses+=outputs
    linkFrames+=signal.frames
    linkErrors+=signal.errors
  }
  const gold=gunzipSync(read(pulseName))
  assert.equal(report.pulses.sha256,sha(gold))
  assert.equal(sha(gold),'316001c183f32b8fed4735fd11c4f3443e75088f9e93d2a10aa6acf1cfb2483d')
  assert.ok(Buffer.from(parts.join('')).equals(gold),'RX and parser clock mismatch')
  return {linkPulses,linkFrames,linkErrors,linkEdges:edges.length,linkProofs:report.formal.successes}
}
function collect(){
  const result=JSON.parse(read('out/link/result.json'))
  const body=Object.fromEntries(artifacts.map(f=>[f,read('out/link/'+f).toString('base64')]))
  const packed=gzipSync(JSON.stringify(body),{level:9})
  result.artifacts={name:attachment,sha256:sha(packed)}
  result.pulses={name:pulseName,sources:filesHash(timing),sha256:sha(gunzipSync(read(pulseName)))}
  writeFileSync(new URL(attachment,root),packed)
  writeFileSync(new URL(reportName,root),JSON.stringify(result,null,2)+'\n')
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2)
  if(args.length>1||args.length&&args[0]!=='--archive')throw Error('Usage: node validation/link.mjs [--archive]')
  if(args.length)collect()
  console.log(JSON.stringify(verifyLink()))
}

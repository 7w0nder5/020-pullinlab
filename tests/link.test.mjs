import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {fileURLToPath} from 'node:url'
import {unpackTx,uartFrame,UART_LENGTH,UART_FRAMES} from '../src/uart.mjs'
import {linkSettings,linkReplay,linkRecord,linkParse,linkProbe,linkCsv,linkDemodulate,LINK_SCENARIOS,LINK_DEFAULT} from '../src/link.mjs'
import {LINK_FORMAT,RECOVERY_FORMAT,projectSetup,projectFragment,parseFragment} from '../src/project.mjs'
import {lessonInputs,blankProject} from '../tools/lessons.mjs'
import {verifyLink} from '../validation/link.mjs'
const cli=fileURLToPath(new URL('../tools/link.mjs',import.meta.url))
const read=path=>readFileSync(new URL('../'+path,import.meta.url))
const capture=unpackTx(gunzipSync(read('validation/uart-edges.gz')))
const replay=s=>linkReplay(capture,s)
const captured=replay('captured')
const accepted=bytes=>Array.from(bytes,(byte,i)=>({start:i*120,rxTick:i*120+116,byte,uartError:0}))

test('link scenarios require exact keys and address receiver pulses including discarded bytes',()=>{
  const max=[81927,81927,47,47,31,24]
  for(const [i,scenario] of LINK_SCENARIOS.entries()){
    const value={scenario,pulse:max[i]}
    assert.deepEqual(linkSettings(value),value)
    assert.notEqual(linkSettings(value),value)
    for(const pulse of [max[i]+1,-1,NaN,1.5,'8',null])assert.throws(()=>linkSettings({scenario,pulse}))
    assert.throws(()=>linkSettings({...value,byte:0}))
  }
  for(const scenario of ['Clean','clean ','__proto__',[],undefined])assert.throws(()=>linkSettings({scenario,pulse:0}))
  for(const v of [null,[],{...LINK_DEFAULT,Pulse:0},Object.create(LINK_DEFAULT)])assert.throws(()=>linkSettings(v))
})
test('pin samples, registered words and parser pulses occupy distinct clocks',()=>{
  const p=linkProbe(captured,0)
  assert.equal(p.row.start,9)
  assert.equal(p.row.rxTick,125)
  assert.equal(p.row.byte,80)
  assert.equal(p.row.parserTick,126)
  assert.deepEqual(p.samples.map(x=>x.level),[0,0,0,0,0,1,0,1,0,1])
  for(const [i,x] of p.samples.entries()){
    assert.equal(x.tick,15+i*12)
    assert.equal(x.logicTick,x.tick+2)
    assert.equal(p.levels[x.tick-p.first],x.level)
  }
  assert.equal(captured.rows[7].parserTick,966)
  assert.equal(captured.rows[23].parserTick,2887)
  assert.equal(captured.rows.at(-1).parserTick,12439544)
  assert.throws(()=>linkProbe(captured,UART_LENGTH))
})
test('all emitted record coordinates and fields match the transmitter protocol',()=>{
  assert.deepEqual(captured.events[0],['SYNC',8])
  for(let i=0;i<UART_FRAMES;i++){
    const p=uartFrame(capture.bytes,i)
    const j=23+16*i,r=captured.rows[j]
    assert.deepEqual(r.fields,[i,p.id,p.phase,p.rule,p.delay,p.trip??65535,p.cut??65535,p.run,p.flags,p.index,p.samples])
    assert.equal(r.received,j+1)
    assert.equal(r.flags,i===5119?12:4)
    assert.equal(r.synced,i!==5119)
  }
  assert.deepEqual(captured.events.slice(-2),[['COMPLETE',5119,81928],['SUMMARY',5120,0,1,1,81928]])
})
test('original idle gaps change output times and preserve all 81,928 bytes',()=>{
  const clean=replay('clean')
  assert.equal(clean.rows[23].parserTick,2902)
  assert.deepEqual(clean.events,captured.events)
  let idle=0
  for(let i=0;i<clean.rows.length;i++){
    const a=clean.rows[i],b=captured.rows[i]
    assert.equal(a.start,25+120*i)
    assert.equal(b.start,capture.starts[i])
    assert.equal(a.byte,b.byte)
    assert.equal(b.byte,capture.bytes[i])
    if(i)idle+=b.start-captured.rows[i-1].start-120
    assert.equal(b.parserTick-a.parserTick,idle-16)
  }
  assert.equal(idle,2608178)
})
test('framing and field faults distinguish the pre-event byte count from the post-event count',()=>{
  for(const [scenario,i,code,before,after,sync] of [
    ['bad_stop',8,2,8,8,31],['dropped_byte',23,4,23,24,32],
    ['false_start',0,1,0,0,8],['header_interference',3,3,3,4,16]]){
    const trace=replay(scenario),row=trace.rows[i]
    assert.equal(row.code,code)
    assert.equal(row.before,before)
    assert.equal(row.received,after)
    assert.equal(row.synced,false)
    assert.equal(row.byte===null,code<=2)
    assert.deepEqual(trace.events.slice(-4,-2),[['ERROR',code,before],['SYNC',sync]])
    assert.deepEqual(trace.events.at(-2),captured.events[1])
    assert.equal(trace.completions,0)
  }
})
test('short start and low stop act on different sample points',()=>{
  const bad=linkProbe(replay('bad_stop'),8),short=linkProbe(replay('false_start'),0)
  assert.equal(bad.samples.length,10)
  assert.equal(bad.samples.at(-1).level,0)
  assert.equal(bad.row.rxTick,1101)
  assert.equal(short.samples.length,1)
  assert.equal(short.samples[0].level,1)
  assert.equal(short.row.rxTick,33)
  assert.equal(short.row.parserTick,34)
  assert.deepEqual(short.levels.slice(5,10),[1,0,0,0,1])
})
test('partial bytes, persistent low, exact boundary samples and malformed edge order',()=>{
  const rx=(a,n)=>linkDemodulate(Uint32Array.from(a),n)
  assert.deepEqual(rx([],200),[])
  assert.deepEqual(rx([3],9),[])
  assert.deepEqual(rx([3,9],10),[{start:3,rxTick:11,uartError:1,byte:null}])
  assert.deepEqual(rx([0,18],114),[])
  assert.deepEqual(rx([0,18],115),[{start:0,rxTick:116,uartError:0,byte:255}])
  assert.deepEqual(rx([1],400),[{start:1,rxTick:117,uartError:2,byte:null}])
  assert.deepEqual(rx([1,150,151,169],400).map(r=>r.byte),[null,255])
  for(const a of [[4,4],[9,8],[0,300]])assert.throws(()=>rx(a,300))
  assert.throws(()=>linkDemodulate([],300))
  assert.throws(()=>rx([0],0))
})
test('an overlapping P restarts header search and arbitrary extra bytes cannot create a record',()=>{
  const p=capture.bytes
  const run=linkParse(accepted([1,2,3,80,76,...p.slice(0,24)]))
  assert.deepEqual(run.events.slice(0,2),[['ERROR',3,5],['SYNC',13]])
  assert.equal(run.frames,1)
  assert.equal(run.rows[5].header,1)
  assert.equal(linkParse(accepted(p.slice(8,24))).frames,0)
  assert.equal(linkParse(accepted(p.slice(0,23))).frames,0)
})
test('field rejection has priority over order rejection',()=>{
  const second=capture.bytes.slice(24,40)
  assert.equal(linkRecord(second,0).error,5)
  assert.equal(linkRecord(second,1).error,0)
  const wrong=linkParse(accepted([...capture.bytes.slice(0,8),...second]))
  assert.deepEqual(wrong.events,[['SYNC',8],['ERROR',5,23],['SUMMARY',0,1,1,0,24]])
  for(const [offset,value] of [[0,1],[4,32],[5,4],[6,2],[8,15],[10,15],[12,32],[13,255],[14,44],[15,0],[15,33]]){
    const bad=second.slice()
    bad[offset]=value
    assert.equal(linkRecord(bad,0).error,4)
  }
  assert.throws(()=>linkRecord(second.subarray(1),0))
  assert.throws(()=>linkRecord(second,-1))
})
test('a record can pass structural checks with a different but admissible sample count',()=>{
  const word=capture.bytes.slice(8,24)
  assert.equal(word[15],15)
  word[15]=14
  const result=linkRecord(word,0)
  assert.equal(result.error,0)
  assert.equal(result.fields.at(-1),14)
  assert.notDeepEqual(result.fields,captured.rows[23].fields)
})
test('every receiver and parser pulse and both levels of event logs survive offline checks',()=>{
  assert.deepEqual(verifyLink(),{linkPulses:174265,linkFrames:10244,linkErrors:4,linkEdges:315088,linkProofs:4})
})
test('CLI and CSV retain invalid word slots and exact header repair positions',()=>{
  const call=(...args)=>execFileSync(process.execPath,[cli,...args],{encoding:'utf8'})
  const output=call('--scenario','bad_stop','--csv')
  assert.equal(output,linkCsv(replay('bad_stop')))
  const lines=output.trimEnd().split('\r\n').map(r=>r.split(','))
  assert.equal(lines.length,49)
  assert.ok(lines.every(r=>r.length===29))
  assert.equal(lines[9][5],'')
  assert.equal(lines[9][6],'2')
  assert.equal(lines[9][15],'2')
  assert.equal(lines[32][14],'1')
  const record=JSON.parse(call('--scenario','dropped_byte','--pulse','23'))
  assert.equal(record.probe.row.code,4)
  assert.equal(record.probe.row.received,24)
  for(const args of [['--pulse','-1'],['--pulse','2.0'],['--scenario','Clean'],['--pulse','1','--csv']])
    assert.equal(spawnSync(process.execPath,[cli,...args]).status,2)
})
test('link project v18 retains a short-start pulse and enforces the old v17 boundary',()=>{
  const d=lessonInputs(),p={...blankProject(d,'zh-CN',LINK_FORMAT),section:'linkLab',link:{scenario:'false_start',pulse:24}}
  assert.equal(p.format,LINK_FORMAT)
  assert.deepEqual(parseFragment(projectFragment(p,d.paired),d.paired),p)
  assert.throws(()=>projectSetup({...p,link:{...p.link,pulse:25}},d.paired))
  const {link,...old}=p
  assert.throws(()=>projectSetup(old,d.paired))
  old.format=RECOVERY_FORMAT
  old.section='recovery'
  assert.deepEqual(projectSetup(old,d.paired),old)
  assert.throws(()=>projectSetup({...old,link},d.paired))
})

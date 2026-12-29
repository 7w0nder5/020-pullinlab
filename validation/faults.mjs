import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {gunzipSync} from 'node:zlib'
import {unpackTx,UART_TICKS} from '../src/uart.mjs'
import {linkDemodulate,linkParse} from '../src/link.mjs'
import {faultGrid,groupDifference} from '../src/faults.mjs'

const root=new URL('../',import.meta.url)
const bytes=path=>readFileSync(new URL(path,root))
const sha=data=>createHash('sha256').update(data).digest('hex')
const hashes=names=>Object.fromEntries(names.map(n=>[n,sha(bytes(n))]))
const inputs=['link/uart_rx_12x.sv','link/pl20_parser.sv','link/link_top.sv',
  'integrity/consistency.sv','integrity/checked_link.sv','integrity/pin_tb.sv','integrity/consistency_proof.sv',
  'integrity/consistency.ys','integrity/build.ys','integrity/check.py','fpga/expected.bin','validation/uart-edges.gz']

function* stimuli(capture){
  yield ['original',capture.edges,UART_TICKS]
  const group=capture.bytes.slice(0,168)
  const xor=(...edits)=>{
    const raw=group.slice()
    for(const [slot,offset] of edits)raw[8+16*slot+offset]^=1
    return raw
  }
  const cases={
    baseline:group,
    first_run:xor([0,12]),
    last_samples:xor([9,15]),
    combined:xor([2,12],[7,15]),
    common:xor(...Array.from({length:10},(_,i)=>[i,15])),
    restart_field:[...xor([9,0]),...group],
    restart_order:[...group.slice(0,152),...group.slice(8,24),...group]
  }
  for(const [key,data] of Object.entries(cases)){
    const times=[]
    let previous=1,tick=24
    for(const byte of data){
      const word=(byte<<1)|512
      for(let bit=0;bit<10;bit++){
        const current=(word>>bit)&1
        if(current!==previous)times.push(tick)
        previous=current
        tick+=12
      }
    }
    yield [key,Uint32Array.from(times),tick+200]
  }
}
function expectedLog(edges,ticks){
  const run=linkParse(linkDemodulate(edges,ticks))
  let groups=0,alerts=0,prior,mask=0,first=0
  const log=[]
  for(const r of run.rows){
    const t=r.parserTick
    if(r.flags&1)log.push(['S',t,r.received])
    if(r.code)log.push(['E',t,r.code,r.before])
    if(!r.fields)continue
    const index=r.fields[0],slot=index%10
    log.push(['R',t,index,r.received,Number(!!(r.flags&8))])
    if(!slot){mask=first=0}
    else{
      // Use changes between neighbors, independent of the RTL first-record reference.
      mask|=groupDifference(prior,r.fields)
      if(!first&&mask){
        first=slot
        alerts++
        log.push(['M',t+1,index,first])
      }
      if(slot===9){
        groups++
        log.push(['G',t+1,index,mask,first])
      }
    }
    prior=r.fields
  }
  log.push(['END',run.syncs,run.frames,groups,run.errors,alerts,run.received])
  return {lines:log.map(e=>e.join(' ')),summary:log.at(-1)}
}
export function verifyFaults(){
  const capture=unpackTx(gunzipSync(bytes('validation/uart-edges.gz')))
  const report=JSON.parse(bytes('validation/faults.json'))
  assert.equal(report.format,'PullInLab/Faults/1')
  assert.equal(report.frames,5120)
  assert.equal(report.mutations,655360)
  assert.deepEqual(report.sourceSha256,hashes(['link/pl20_parser.sv','integrity/consistency.sv',
    'integrity/fault_tb.sv','integrity/faults.py','fpga/expected.bin']))
  const grid=faultGrid(capture.bytes)
  assert.deepEqual(grid.totals,{fields:614556,order:17384,mismatch:23420,consistent:0})
  assert.equal(report.accepted,grid.totals.mismatch)
  assert.equal(report.disagreements,grid.totals.mismatch)
  assert.equal(report.rejected,grid.totals.fields+grid.totals.order)
  const raw=gunzipSync(bytes('validation/faults.gz'))
  assert.equal(report.sha256,'9adc5e910b465aa07a6066684e798a7a9a12bf2f5bfa106795bbb42e59d3a4a7')
  assert.equal(sha(raw),report.sha256)
  assert.ok(raw.equals(grid.results),'Record mutation outcome mismatch')
  const evidence=JSON.parse(bytes('validation/consistency.json'))
  const files=JSON.parse(gunzipSync(bytes('validation/consistency.gz')))
  assert.equal(evidence.format,'PullInLab/Consistency/1')
  assert.deepEqual(evidence.sources,hashes(inputs))
  assert.equal(evidence.cells,394)
  assert.match(files['build.log'],/^\s+394 cells$/m)
  assert.equal(files['proof.log'].split('SAT proof finished - no model found: SUCCESS!').length-1,2)
  assert.deepEqual(evidence.digests,Object.fromEntries(Object.entries(files).map(([k,v])=>[k,sha(v)])))
  const names=[]
  let events=0
  for(const [key,edges,ticks] of stimuli(capture)){
    names.push(key)
    const r=evidence.results[key],body=files[key+'.log']
    assert.equal(r.ticks,ticks)
    assert.equal(r.edges,edges.length)
    assert.equal(r.stimulusSha256,sha(Array.from(edges,x=>x.toString(16).padStart(8,'0')+'\n').join('')))
    assert.equal(sha(body),r.rtlSha256)
    assert.equal(sha(body),r.netlistSha256)
    const {lines,summary}=expectedLog(edges,ticks)
    const records=body.trimEnd().split(/\r?\n/)
    assert.match(records.pop(),/^integrity\/pin_tb\.sv:\d+: \$finish called at \d+ \(1ps\)$/)
    assert.deepEqual(r.summary,summary)
    assert.equal(records.length,lines.length)
    for(const [i,line] of lines.entries())assert.equal(records[i],line,key+' event '+i)
    events+=lines.length-1
  }
  assert.deepEqual(names,Object.keys(evidence.results))
  assert.deepEqual(Object.keys(files).sort(),['netlist.v','proof.log','build.log',...names.map(n=>n+'.log')].sort())
  return {faultBits:report.mutations,groupDisagreements:report.disagreements,
    consistencyCases:names.length,consistencyEvents:events}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(JSON.stringify(verifyFaults()))

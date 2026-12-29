// Replay frozen ADC words. Shift the output edge on the clock grid without
// pretending to acquire a new analog sample or recompute the mechanical path.
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'

export const cycle = tick => Math.floor((135*tick+64)/128)
export const phaseErrorNs = tick => (128*cycle(tick)-135*tick)*1000/(128*54)

export function compareEdges(stream,gen) {
  assert.equal(stream.subarray(0,8).toString('ascii'),'PL20v001')
  assert.equal(stream.length,8+16*gen.frameCount)
  const frames=[], worst=[], cases=[]
  let alarms=0,cuts=0
  for(const group of gen.cases){
    let min=null
    cases.push({id:group.id,stop:group.hitUs*1000,length:group.observationTicks})
    for(let phase=0;phase<gen.phases;phase++)for(let rule=0;rule<gen.rules.length;rule++){
      for(const delay of gen.delays){
        const at=8+frames.length*16
        assert.deepEqual([stream.readUInt32BE(at),stream[at+4],stream[at+5],stream.readUInt16BE(at+6)],
          [group.id,phase,rule,delay])
        const alarm=stream.readUInt16BE(at+8),cut=stream.readUInt16BE(at+10)
        const seen=alarm!==65535, sent=cut!==65535
        assert.equal(Boolean(stream[at+13]&1),seen)
        assert.equal(Boolean(stream[at+13]&8),sent)
        if(seen){
          assert.equal(alarm%32,phase)
          assert.ok(alarm<group.observationTicks)
          alarms++
        }
        assert.equal(sent,seen && alarm+delay<group.observationTicks)
        if(sent){
          assert.equal(cut,alarm+delay)
          const idealNs=group.hitUs*1000-cut*1000/51.2
          const scheduledNs=group.hitUs*1000-cycle(cut)*1000/54
          if(!min || min.scheduledNs>scheduledNs)
            min={id:group.id,phase,rule,delay,cut,idealNs,scheduledNs}
          cuts++
        }
        frames.push([seen?alarm:null,sent?cut:null])
      }
    }
    worst.push(min)
  }
  assert.equal(frames.length,gen.frameCount)
  return {cases,rules:gen.rules,delays:gen.delays,frames,alarms,cuts,worst}
}

export function replay() {
  const read=name=>readFileSync(new URL('../'+name,import.meta.url))
  return compareEdges(read('expected.bin'),JSON.parse(read('generation.json')))
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  const {frames,alarms,cuts,worst}=replay()
  console.log(JSON.stringify({frames:frames.length,alarms,cuts,worst},null,2))
}

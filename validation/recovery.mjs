import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {DEFAULTS} from '../src/lab.mjs'
import {SUPPLY_DEFAULT} from '../src/supply.mjs'
import {RC_TICKS,SHUNT_PCT} from '../src/discharge.mjs'
import {prepareRecovery,recoverySchedule} from '../src/recovery.mjs'

const bytes=name=>readFileSync(new URL(name,import.meta.url))
const hash=b=>createHash('sha256').update(b).digest('hex')
const outcomes=['clear','hit','late','pending','noTrip']
export function verifyRecovery(resolution=1024){
  const study=JSON.parse(bytes('recovery.json'))
  assert.deepEqual(study.resolution,[2048,4096])
  assert.equal(study.protocol,1)
  assert.deepEqual(study.inputs,[[96,25,0],[98,5,0],[102,25,0],[125,0,0],[101,214,2],
    [105,100,1],[102,25,16],[125,500,32],[100,0,8]])
  assert.deepEqual(study.flags,['-std=c++17','-O3','-Wall','-Wextra','-Wpedantic','-ffp-contract=off'])
  assert.equal(study.actionsSha256,'17b654df957f95838b97393134e10c7649bdd580c792b0f8002afa4c0bfbcc8c')
  assert.equal(study.recordsSha256,'166fc52b2b1d4f12238a2680716dc40577910f360237d6699e48f49e6718796d')
  assert.deepEqual(study.levels,RC_TICKS)
  assert.deepEqual(study.shunts,SHUNT_PCT)
  assert.deepEqual(Object.keys(study.sources),['recovery.cpp','recovery.py'])
  for(const name of Object.keys(study.sources))assert.equal(hash(bytes(name)),study.sources[name])
  const raw=gunzipSync(bytes('recovery.gz'))
  assert.equal(hash(raw),study.recordsSha256)
  assert.equal(raw.length,study.bytes)
  const kinds={boundAtCut:0,boundLater:0,hit:0,window:0}
  const counts=outcomes.map(()=>0),actions=createHash('sha256')
  const buffer=Buffer.alloc(512)
  let offset=0,paths=0,switches=0,reentries=0,adc=0,tripRows=0,allPhase=0
  const word=()=>{const x=raw.readUInt16LE(offset);offset+=2;return x}
  for(const [voltagePct,dampingMilli,quarters] of study.inputs){
    const config={...DEFAULTS,voltagePct,dampingMilli,riseCycles:quarters/4}
    for(const shuntPct of study.shunts)for(const sourceTicks of study.levels){
      const drive=quarters?'ramp':'step'
      const prepare=prepareRecovery(config,drive,{...SUPPLY_DEFAULT,sourceTicks,shuntPct},resolution)
      const openHit=raw[offset++],length=word(),codes=Array.from({length},word),alarms=Array.from({length:128},word)
      adc+=length
      for(const drainTicks of study.levels){
        const line=prepare(drainTicks)
        const label=[voltagePct,dampingMilli,quarters,shuntPct,sourceTicks,drainTicks].join('/')
        assert.equal(Number(line.run.hitUs!==null),openHit,label+' drive')
        assert.equal(line.cells.length,length,label+' tick count')
        if(drainTicks===study.levels[0]){
          for(let i=0;i<codes.length;i++)if(codes[i]!==line.codes[i])
            assert.fail(label+' ADC tick '+i+' got '+line.codes[i]+' expected '+codes[i])
        }
        if(line.intervals.length>2)reentries++
        for(const [k,v] of Object.entries(line.counts))kinds[k]+=v
        for(const cell of line.cells){
          const expected=raw[offset++]
          if(Number(cell.kind==='hit')!==expected)
            assert.fail(label+' switch '+cell.tick+' got '+cell.kind+' expected '+expected)
        }
        switches+=length
        for(const s of recoverySchedule(line)){
          if(s.prefix>=0)allPhase++
          for(const row of s.rows){
            const k=s.rule*32+row.phase
            assert.equal(row.tripTick??65535,alarms[k],label+' clock '+k)
            let next=0
            for(const {key,first,last} of row.intervals){
              const code=outcomes.indexOf(key)
              assert.ok(code>=0&&next===first&&first<=last)
              next=last+1
              buffer.fill(code,first,next)
              counts[code]+=next-first
            }
            assert.equal(next,512)
            actions.update(buffer)
            tripRows++
          }
        }
      }
      paths++
    }
  }
  assert.equal(offset,raw.length)
  assert.equal(paths,study.paths)
  assert.equal(paths,216)
  assert.equal(tripRows*512,study.actions)
  assert.deepEqual(counts,study.counts)
  const actionsSha256=actions.digest('hex')
  assert.equal(actionsSha256,study.actionsSha256)
  return {resolution,paths,adc,switches,kinds,reentries,allPhase,tripRows,actions:study.actions,
    outcomes:Object.fromEntries(outcomes.map((name,i)=>[name,counts[i]])),actionsSha256}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2)
  if(args.length>1||args.length===1&&args[0]!=='--refine')throw Error('Use --refine for two JS step sizes')
  for(const resolution of args.length?[1024,2048]:[1024])console.log(JSON.stringify(verifyRecovery(resolution)))
}

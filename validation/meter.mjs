import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {METER_CHOICES,METER_DEFAULT,meterCurve,meterCode} from '../src/meter.mjs'
import {STOP} from '../src/lab.mjs'
import {PHASES} from '../src/readout.mjs'

const bytes=name=>readFileSync(new URL(name,import.meta.url))
export function verifyMeter(){
  const data=JSON.parse(bytes('meter.json'))
  const hash=()=>createHash('sha256')
  assert.equal(data.source,hash().update(bytes('meter.py')).digest('hex'))
  assert.equal(data.codes,'18e455567d18d908a0cb6d39982b6632ff85287523c18ed0f277f147e7f8cb1c')
  assert.equal(data.edges,'3151d29f023997cb57c0bc451e71af78802b538c7e5ed4811df7f6999e5cfe86')
  const codes=hash(),edges=hash(),samples=Buffer.alloc(801*2)
  let positions=0,cuts=0,total=0,shared=0,index=0,worst=0
  const counts={falling:0,rising:0,folded:0,resolved:0}
  for(let trackTicks=1;trackTicks<PHASES;trackTicks++)
    for(const senseTicks of METER_CHOICES.senseTicks)
      for(const holdRatio of METER_CHOICES.holdRatio)
        for(const parasiticPct of METER_CHOICES.parasiticPct){
          const curve=meterCurve({...METER_DEFAULT,trackTicks,senseTicks,holdRatio,parasiticPct})
          const [peak,top,last,highest]=data.rows[index++]
          assert.ok(Math.abs(curve.peak-peak)<1e-11&&Math.abs(curve.top-top)<5e-10)
          assert.equal(curve.maxCode,highest)
          assert.equal(meterCode(curve.end),last)
          counts[curve.peak===0?'falling':curve.peak===STOP?'rising':'folded']++
          if(curve.sharedCount)counts.resolved++
          for(let i=0;i<=800;i++)samples.writeUInt16LE(meterCode(curve.rawAt(i/1000)),2*i)
          positions+=801
          codes.update(samples)
          // Sort by physical position so both open and closed sides of each boundary are checked.
          const cells=[]
          let ambiguous=0
          for(let code=curve.minCode;code<=curve.maxCode;code++){
            const row=curve.inverse(code)
            if(row.cells.length===2)ambiguous++
            else assert.equal(row.cells.length,1)
            for(const {left,right,leftClosed,rightClosed} of row.cells){
              assert.ok(left>=0&&left<right&&right<=STOP)
              assert.equal(meterCode(curve.rawAt((left+right)/2)),code)
              cells.push({left,right,leftClosed,rightClosed,code})
            }
          }
          cells.sort((a,b)=>a.left-b.left)
          assert.equal(cells[0].left,0)
          assert.equal(cells.at(-1).right,STOP)
          assert.ok(cells[0].leftClosed&&cells.at(-1).rightClosed)
          assert.equal(curve.sharedCount,ambiguous)
          const table=Buffer.alloc((cells.length-1)*12)
          for(let i=0;i<cells.length-1;i++){
            const a=cells[i],b=cells[i+1]
            assert.equal(a.right,b.left)
            assert.equal(a.rightClosed,!b.leftClosed)
            assert.equal(b.code-a.code,b.leftClosed?1:-1)
            const lower=Math.min(a.code,b.code)
            worst=Math.max(worst,Math.abs(curve.rawAt(b.left)-lower-0.5))
            table.writeUInt32LE(lower,i*12)
            table.writeUInt32LE(+b.leftClosed,i*12+4)
            table.writeUInt32LE(Math.round(1e6*b.left),i*12+8)
          }
          edges.update(table)
          total+=curve.count
          cuts+=cells.length-1
          shared+=ambiguous
        }
  assert.equal(index,3906)
  assert.equal(index,data.rows.length)
  assert.deepEqual(counts,data.counts)
  for(const [key,value] of Object.entries({positions,total,cuts,shared}))assert.equal(value,data[key])
  assert.equal(codes.digest('hex'),data.codes)
  assert.equal(edges.digest('hex'),data.edges)
  assert.ok(worst<1e-9)
  return {meterCurves:index,meterPositions:positions,meterCuts:cuts,meterDistinct:total,meterAmbiguous:shared,
    meterCounts:counts,meterMaxResidual:worst}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(verifyMeter())


// Stream the exact section-07 holdout waveforms without using its scoring code.
import {readFileSync} from 'node:fs'
import {DEFAULTS} from '../src/lab.mjs'
import {prepareReadout} from '../src/readout.mjs'
import {designCases, DESIGN_RESOLUTION} from '../src/design.mjs'

const design=JSON.parse(readFileSync(new URL('./design.json',import.meta.url),'utf8'))
if(design.resolution!==DESIGN_RESOLUTION || design.phases!==32)
  throw Error('Design archive resolution or phase count differs from source')
if(JSON.stringify(design.defaults)!==JSON.stringify(DEFAULTS))
  throw Error('Design archive defaults differ from the numerical core')
const profile=3
const front=design.fronts[profile]
if(!front || front.parasiticPct!==25 || front.bandwidthRatio!==1)
  throw Error('Section-07 profile 3 is not the dual-factor front end')

for(const item of designCases('holdout')) {
  const config={...DEFAULTS,dampingMilli:item.dampingMilli,voltagePct:item.voltagePct}
  const result=prepareReadout(config,item.drive,DESIGN_RESOLUTION)(front)
  process.stdout.write(JSON.stringify({
    ...item,
    hitUs:result.hitUs,
    phases:result.phases.map(p=>p.samples.map(s=>[s.us,s.code]))
  })+'\n')
}

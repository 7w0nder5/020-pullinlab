import {readFileSync} from 'node:fs'
import {DEFAULTS, simulate} from '../src/lab.mjs'
import {PHASES, readout} from '../src/readout.mjs'

const grid = JSON.parse(readFileSync(new URL('../validation/study.json',import.meta.url),'utf8'))
const traces = []
for (const row of grid.rows) {
  for (const drive of ['step','ramp']) {
    const {voltagePct,dampingMilli} = row
    const config = {...DEFAULTS,voltagePct,dampingMilli}
    const {phases,hitUs} = readout(config,drive)
    const original = simulate(config,drive)
    if (phases[0].longest !== row[drive+'Longest'] ||
        (hitUs===null)!==(row[drive+'HitUs']===null) ||
        phases[0].samples.length !== original.samples.length ||
        phases[0].samples.some((p,i)=>p.code!==original.samples[i].code || Math.abs(p.us-original.samples[i].us)>1e-9))
      throw Error('Zero-phase mismatch at '+[voltagePct,dampingMilli,drive])
    traces.push({voltagePct,dampingMilli,drive,hit:hitUs!==null,longest:phases.map(p=>p.longest)})
  }
}
const summary = Array.from({length:16},(_,i)=>{
  const hold = i+1
  let flips = 0, falseAlarms = 0, misses = 0, hitFlips = 0
  for (const trace of traces) {
    const alarms = trace.longest.filter(n=>n>=hold).length
    if (alarms && alarms<PHASES) {
      flips++
      if (trace.hit) hitFlips++
    }
    if (trace.hit) misses += PHASES-alarms
    else falseAlarms += alarms
  }
  return {hold,flips,hitFlips,falseAlarms,misses}
})
const body = JSON.stringify({count:PHASES,summary,traces})+'\n'
const args = process.argv.slice(2)
if (!args.length) process.stdout.write(body)
else if (args.length===1 && args[0]==='--check') {
  const saved = readFileSync(new URL('../validation/phases.json',import.meta.url),'utf8')
  if (saved.trim()!==body.trim()) throw Error('Phase study differs from validation/phases.json')
  console.table(summary)
} else throw Error('Usage: node tools/phases.mjs [--check]')

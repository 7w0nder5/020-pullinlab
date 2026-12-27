import { DEFAULTS, experiment, PERIODS, STOP } from '../src/lab.mjs'

// Fixed grid, not a bisection: a finite-time hit decision need not be monotone in all parameters.
const rows = []
const summary = []
for (const dampingMilli of [0, 10, 25, 50, 100, 200]) {
  const group = []
  for (let voltagePct=80; voltagePct<=110; voltagePct++) {
    const config = {...DEFAULTS, dampingMilli, voltagePct}
    const { step, ramp } = experiment(config)
    const row = {
      voltagePct, dampingMilli,
      stepHitUs: step.hitUs, rampHitUs: ramp.hitUs,
      stepAlarmUs: step.alarmUs, rampAlarmUs: ramp.alarmUs,
      stepLongest: step.longest, rampLongest: ramp.longest
    }
    group.push(row)
    rows.push(row)
  }
  summary.push({
    dampingMilli,
    firstStepHitPct: group.find(r=>r.stepHitUs!==null)?.voltagePct ?? null,
    firstRampHitPct: group.find(r=>r.rampHitUs!==null)?.voltagePct ?? null,
    warningWithoutStepHit: group.filter(r=>r.stepAlarmUs!==null && r.stepHitUs===null).length,
    stepHitWithoutWarning: group.filter(r=>r.stepAlarmUs===null && r.stepHitUs!==null).length
  })
}
console.log(JSON.stringify({defaults:DEFAULTS, cycles:PERIODS, stopFraction:STOP, summary, rows},null,2))

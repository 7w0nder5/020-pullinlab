// A voltage-driven, single-mode MEMS actuator. Time in the ODE is ω₀t.
// Internal displacement u = x/g. Velocity is du/d(ω₀t).
export const EPSILON = 8.8541878128e-12
export const STOP = 0.8
export const PERIODS = 12
export const SAMPLE_RATE = 16
export const TRIP_CODE = 1536
export const LOSSLESS_LIMIT = Math.sqrt(27 / 32)
export const DEFAULTS = Object.freeze({
  voltagePct: 96, dampingMilli: 25, riseCycles: 4,
  gapUm: 2, areaUm2: 10000, springNpm: 1, frequencyKHz: 100, holdSamples: 2
})
// All user controls occupy discrete grids. Quarter-cycle ramps end on an integrator sample.
export const RANGES = Object.freeze({
  voltagePct: [0, 125, 1], dampingMilli: [0, 500, 1], riseCycles: [0, 8, 0.25],
  gapUm: [0.5, 8, 0.05], areaUm2: [1000, 50000, 100], springNpm: [0.1, 10, 0.05],
  frequencyKHz: [10, 500, 1], holdSamples: [1, 16, 1]
})
export const CASES = Object.freeze({
  split: DEFAULTS,
  warning: {...DEFAULTS, voltagePct: 91, dampingMilli: 0},
  damped: {...DEFAULTS, dampingMilli: 200},
  over: {...DEFAULTS, voltagePct: 106}
})
const TAU = 2 * Math.PI
export function validate(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config) ||
      Object.keys(config).length !== Object.keys(RANGES).length)
    throw new TypeError('Expected one complete PullInLab configuration')
  const clean = {}
  for (const [key, [lo, hi, step]] of Object.entries(RANGES)) {
    const value = config[key]
    const ticks = (value - lo) / step
    if (!Object.hasOwn(config, key) || !Number.isFinite(value) || value < lo || value > hi ||
        Math.abs(ticks - Math.round(ticks)) > 1e-9) throw new RangeError('Invalid ' + key)
    clean[key] = value
  }
  return clean
}

export function device(config) {
  const p = validate(config)
  const g = p.gapUm * 1e-6, k = p.springNpm, area = p.areaUm2 * 1e-12
  const omega = TAU * p.frequencyKHz * 1e3
  const vpi = Math.sqrt(8 * k * g ** 3 / (27 * EPSILON * area))
  return {
    ...p, vpi, voltage: vpi * p.voltagePct / 100, c0fF: EPSILON * area / g * 1e15,
    massKg: k / omega ** 2, energyPJ: k * g ** 2 * 1e12, periodUs: 1000 / p.frequencyKHz,
    zeta: p.dampingMilli / 1000, lambda: 4 / 27 * (p.voltagePct / 100) ** 2
  }
}
export function capacitance(d, u) {
  if (!Number.isFinite(u) || u >= 1) throw new RangeError('Nonpositive plate separation')
  return d.c0fF / (1 - u)
}
export function potential(u, lambda) {
  if (!Number.isFinite(u) || u >= 1 || !Number.isFinite(lambda) || lambda < 0)
    throw new RangeError('Invalid potential coordinate')
  return u * u / 2 - lambda / (1 - u)
}
export function equilibria(pct) {
  if (!Number.isInteger(pct) || pct < 0 || pct > 125) throw new RangeError('Invalid voltagePct')
  const lambda = (4 / 27) * (pct / 100) ** 2
  function root(u) {
    const curvature = 1 - 2 * lambda / (1 - u) ** 3
    const kind = Math.abs(curvature) < 1e-12 ? 'fold' : curvature > 0 ? 'stable' : 'unstable'
    return { u, kind, curvature, energy: potential(u, lambda) }
  }
  if (pct === 0) return [root(0)]
  if (pct > 100) return []
  if (pct === 100) return [root(1 / 3)]
  // On each side of the fold, u(1-u)^2 is monotone.
  function bisect(lo, hi, increasing) {
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2
      if ((mid * (1 - mid) ** 2 < lambda) === increasing) lo = mid
      else hi = mid
    }
    return root((lo + hi) / 2)
  }
  return [bisect(0, 1 / 3, true), bisect(1 / 3, 1, false)]
}
export function monitor(samples, hold) {
  const codes = samples.map(({us, u}) => {
    if (!Number.isFinite(us) || us < 0 || !Number.isFinite(u) || u >= 1)
      throw new RangeError('Invalid sensor reading')
    const code = Math.min(8191, Math.max(0, Math.round(1024 / (1 - u))))
    return {us, code}
  })
  return replayCodes(codes, hold)
}

export function replayCodes(samples, hold) {
  if (!Number.isInteger(hold) || hold < 1 || hold > 16) throw new RangeError('Invalid holdSamples')
  let streak = 0, longest = 0, alarmUs = null, previous = -1
  const readings = samples.map(({us,code}) => {
    if (!Number.isFinite(us) || us < 0 || us <= previous || !Number.isInteger(code) || code < 0 || code > 8191)
      throw new RangeError('Invalid clock or sample code')
    previous = us
    streak = code >= TRIP_CODE ? streak + 1 : 0
    longest = Math.max(longest, streak)
    const count = Math.min(streak,hold)
    if (count === hold && alarmUs === null) alarmUs = us
    return { us, code, count, alarm: alarmUs !== null }
  })
  return { samples: readings, alarmUs, longest }
}

export function tripAudit(rows, hold) {
  if (!Number.isInteger(hold) || hold < 1 || hold > 16) throw new RangeError('Invalid holdSamples')
  const falseAlarms = [], misses = []
  let hits = 0, clears = 0
  for (const row of rows) for (const drive of ['step','ramp']) {
    const hit = row[drive+'HitUs'] !== null, longest = row[drive+'Longest']
    if (!Number.isInteger(longest) || longest < 0) throw new Error('Invalid streak')
    const example = {voltagePct:row.voltagePct, dampingMilli:row.dampingMilli, drive, longest}
    if (hit) {
      hits++
      if (longest < hold) misses.push(example)
    } else {
      clears++
      if (longest >= hold) falseAlarms.push(example)
    }
  }
  return {hold, hits, clears, falseAlarms, misses}
}

// One fourth-order Runge-Kutta step, with work and dissipation evaluated at
// the same four stages. Ramp and hold stages are never mixed across a corner.
function advance(y, s, h, d, rise, onRamp) {
  function slope(time, u, v) {
    const r = onRamp ? time / rise : 1
    const l = d.lambda * r * r
    const dl = onRamp ? 2 * d.lambda * r / rise : 0
    return [v, l / (1-u) ** 2 - u - 2 * d.zeta * v, 2 * d.zeta * v * v, -dl / (1-u)]
  }
  const [u, v] = y
  const a = slope(s, u, v)
  const b = slope(s + h/2, u + h*a[0]/2, v + h*a[1]/2)
  const c = slope(s + h/2, u + h*b[0]/2, v + h*b[1]/2)
  const e = slope(s + h, u + h*c[0], v + h*c[1])
  return y.map((value, i) => value + h/6 * (a[i] + 2*b[i] + 2*c[i] + e[i]))
}

export function simulate(config, drive, resolution = 512, observe = null) {
  const d = device(config)
  if (drive !== 'step' && drive !== 'ramp') throw new RangeError('Invalid drive')
  if (![128, 256, 512, 1024, 2048].includes(resolution)) throw new RangeError('Invalid resolution')
  const cycles = drive === 'step' ? 0 : d.riseCycles
  const rise = TAU * cycles, h = TAU / resolution
  const initial = rise === 0 ? -d.lambda : 0
  let y = [0, 0, 0, 0], peak = 0, hitUs = null, largestResidual = 0
  const points = [], readings = []
  function record(s, tick) {
    const [u, v, loss, work] = y
    const r = rise > 0 ? Math.min(s / rise, 1) : 1
    const us = s / TAU * d.periodUs
    const energy = potential(u, d.lambda * r ** 2) + v * v / 2
    const residual = energy - initial + loss - work
    largestResidual = Math.max(largestResidual, Math.abs(residual))
    if (tick) readings.push({us, u})
    points.push({us, u, v, voltage: d.voltage * r, capacitanceFf: capacitance(d, u),
                 energy, loss, work, residual})
  }
  record(0, true)
  if (observe) observe(0, 0, 0)
  for (let i = 0; i < PERIODS * resolution; i++) {
    const s = i*h, onRamp = i < cycles * resolution
    const next = advance(y, s, h, d, rise, onRamp)
    if (!next.every(Number.isFinite)) throw new Error('Integrator left the finite domain')
    if (next[0] >= STOP) {
      let lo = 0, hi = h
      for (let j = 0; j < 36; j++) {
        const mid = (lo + hi) / 2
        if (advance(y, s, mid, d, rise, onRamp)[0] < STOP) lo = mid
        else hi = mid
      }
      y = advance(y, s, hi, d, rise, onRamp)
      y[0] = peak = STOP
      // The terminal event is not a new ADC clock.
      record(s + hi, false)
      hitUs = points.at(-1).us
      break
    }
    y = next
    if (observe) observe(i+1, y[0], y[1])
    peak = Math.max(peak, y[0])
    if ((i+1) % (resolution / 128) === 0) record((i + 1)*h, (i+1) % (resolution/SAMPLE_RATE) === 0)
  }
  return {drive, hitUs, peak, ...monitor(readings, d.holdSamples), points, largestResidual}
}
export function experiment(config, resolution = 512) {
  const d = device(config)
  return { device: d, roots: equilibria(d.voltagePct),
           step: simulate(config, 'step', resolution), ramp: simulate(config, 'ramp', resolution) }
}
export function summary(result) {
  const brief = r => ({
    hitUs: r.hitUs, peakGapFraction: r.peak, alarmUs: r.alarmUs,
    sampleCount: r.samples.length, longestStreak: r.longest, peakCapacitanceFf: capacitance(result.device, r.peak),
    maxDimensionlessEnergyResidual: r.largestResidual
  })
  const d = result.device
  return {config: validate(Object.fromEntries(Object.keys(DEFAULTS).map(k => [k, d[k]]))),
          staticLimitV: d.vpi, losslessStepLimitV: d.vpi * LOSSLESS_LIMIT,
          voltageV: d.voltage, restCapacitanceFf: d.c0fF, massKg: d.massKg,
          observationUs: PERIODS*d.periodUs, stopFraction: STOP,
          equilibria: result.roots, step: brief(result.step), ramp: brief(result.ramp)}
}
export function csv(result, view = 'travel') {
  if (view === 'sensor') {
    const rows = ['drive,time_us,code_C_over_C0_Q10,hold_samples,consecutive_saturated,latched,first_alarm']
    for (const r of [result.step,result.ramp]) for (const p of r.samples) {
      rows.push([r.drive,p.us,p.code,result.device.holdSamples,p.count,Number(p.alarm),Number(r.alarmUs===p.us)].join(','))
    }
    return rows.join('\r\n') + '\r\n'
  }
  if (view === 'branch') {
    const rows = ['voltage_pct,voltage_V,selected,kind,x_over_gap,displacement_um,inside_stop,curvature_over_k,potential_pJ']
    const d = result.device
    for(let pct=0;pct<=125;pct++) {
      const roots=equilibria(pct)
      const prefix=[pct,d.vpi*pct/100,Number(d.voltagePct===pct)]
      if(!roots.length)rows.push([...prefix,'none','','','','',''].join(','))
      for (const r of roots) {
        rows.push([...prefix,r.kind,r.u,r.u*d.gapUm,Number(r.u<=STOP),r.curvature,r.energy*d.energyPJ].join(','))
      }
    }
    return rows.join('\r\n') + '\r\n'
  }
  if (view !== 'travel') throw new RangeError('Invalid CSV view')
  const rows = ['drive,time_us,voltage_V,x_over_gap,displacement_um,capacitance_fF,du_ds,energy_pJ,dissipation_pJ,drive_work_pJ,energy_residual_pJ,stop']
  for (const r of [result.step, result.ramp]) {
    for (const p of r.points) {
      const d = result.device
      rows.push([r.drive, p.us, p.voltage, p.u, p.u*d.gapUm, p.capacitanceFf, p.v,
        p.energy*d.energyPJ, p.loss*d.energyPJ, p.work*d.energyPJ,
        p.residual*d.energyPJ, Number(p.us === r.hitUs)].join(','))
    }
  }
  return rows.join('\r\n') + '\r\n'
}

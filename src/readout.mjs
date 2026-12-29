import { simulate, device, validate, replayCodes, SAMPLE_RATE, TRIP_CODE } from './lab.mjs'

export const PHASES = 32
export const IDEAL = Object.freeze({parasiticPct:0, bandwidthRatio:0})
export const BANDWIDTHS = Object.freeze([0, 0.25, 0.5, 1, 2, 4, 8, 16])

export function validateFront(front) {
  if (!front || typeof front !== 'object' || Array.isArray(front) ||
      Object.keys(front).length !== 2 || !Object.hasOwn(front,'bandwidthRatio') ||
      !Object.hasOwn(front,'parasiticPct')) throw new TypeError('Invalid readout settings')
  const {parasiticPct, bandwidthRatio} = front
  if (!Number.isInteger(parasiticPct) || parasiticPct < 0 || parasiticPct > 200)
    throw new RangeError('Invalid parasiticPct')
  if (!BANDWIDTHS.includes(bandwidthRatio)) throw new RangeError('Invalid bandwidthRatio')
  return {parasiticPct, bandwidthRatio}
}

// Integrate the pole's exponential kernel against the cubic Hermite interpolant
// of the capacitance. Precompute the four basis weights once per trace.
function poleWeights(q) {
  let area=0, end=0, slope0=0, slope1=0
  for (const sign of [-1,1]) {
    const node=Math.sqrt((3+sign*2*Math.sqrt(6/5))/7)
    const weight=(18-sign*Math.sqrt(30))/72
    for (const t of [(1-node)/2,(1+node)/2]) {
      const w=weight*Math.exp(-q*(1-t))
      area+=w
      end+=w*t*t*(3-2*t)
      slope0+=w*t*(1-t)**2
      slope1+=w*t*t*(t-1)
    }
  }
  return [end/area,slope0/area,slope1/area]
}

export function readout(config, drive, front = IDEAL, resolution = 512) {
  return prepareReadout(config,drive,resolution)(front)
}

// Keep the mechanical solution local to a single experiment. Exploring another
// front end or persistence value never changes the stored motion.
export function prepareReadout(config, drive, resolution = 512) {
  const {periodUs,holdSamples} = device(config)
  const stride = resolution / (SAMPLE_RATE * PHASES)
  if (!Number.isInteger(stride) || stride < 1) throw new RangeError('Insufficient phase resolution')
  const values=[], slopes=[]
  const {hitUs} = simulate(config, drive, resolution, (tick,u,v) => {
    values.push(1/(1-u))
    slopes.push(2*Math.PI/resolution * v / (1-u)**2)
  })
  return function measure(front = IDEAL, hold = holdSamples) {
    const clocks=sampleFront(values,slopes,resolution,stride,periodUs,validateFront(front))
    const phases = clocks.map((clock,phase) => {
      const verdict = replayCodes(clock, hold)
      const leadUs = hitUs === null || verdict.alarmUs === null ? null : hitUs - verdict.alarmUs
      return {phase, ...verdict, leadUs}
    })
    return {drive, hitUs, phases}
  }
}

// The pole starts at the parasitic-inclusive resting capacitance.
function sampleFront(values,slopes,resolution,stride,periodUs,{parasiticPct,bandwidthRatio}) {
  const cp = parasiticPct / 100
  const q = 2 * Math.PI * bandwidthRatio / resolution
  const weight = -Math.expm1(-q)
  const [end,slope0,slope1] = poleWeights(q)
  const clocks = Array.from({length:PHASES},()=>[])
  let filtered = 1, previous = 1, lastSlope = 0
  for(let tick=0;tick<values.length;tick++) {
    const target = (values[tick] + cp) / (1+cp)
    if (q) {
      const slope = slopes[tick] / (1+cp)
      filtered += weight * (previous-filtered + end*(target-previous) + slope0*lastSlope + slope1*slope)
      lastSlope = slope
    } else filtered = target
    previous = target
    if (tick % stride) continue
    const phase = tick / stride % PHASES
    const us = tick/resolution * periodUs
    const code = Math.min(8191, Math.max(0, Math.round(1024*filtered)))
    clocks[phase].push({us,code})
  }
  return clocks
}

export function phaseCsv(config, front = IDEAL) {
  const settings = validate(config)
  const rows = [[...Object.keys(settings), 'parasiticPct','bandwidthRatio','drive',
    'phase_32','sample_count','longest','alarm_us','stop_us','lead_us'].join(',')]
  for (const drive of ['step','ramp']) {
    const {hitUs,phases} = readout(config, drive, front)
    for (const p of phases) {
      rows.push([...Object.values(settings), front.parasiticPct, front.bandwidthRatio,
        drive,p.phase,p.samples.length,p.longest,p.alarmUs,hitUs,p.leadUs].join(','))
    }
  }
  return rows.join('\r\n')+'\r\n'
}

export function readoutSetup(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data) ||
      Object.keys(data).length!==4 || !['config','front','drive','phase'].every(k=>Object.hasOwn(data,k)) ||
      !['step','ramp'].includes(data.drive) ||
      !Number.isInteger(data.phase) || data.phase<0 || data.phase>=PHASES)
    throw new TypeError('Invalid readout experiment')
  return {config:validate(data.config),front:validateFront(data.front),drive:data.drive,phase:data.phase}
}

// Align by clock number after arming. An absent clock has no code.
export function explainSwitch(phases, phase, hold) {
  const current = phases[phase]
  const other = phases.filter(p=>(p.alarmUs===null)!==(current.alarmUs===null))
    .sort((a,b)=>Math.abs(a.phase-phase)-Math.abs(b.phase-phase))[0]
  if (!other) return null
  const [trip,quiet] = current.alarmUs===null ? [other,current] : [current,other]
  const last = trip.samples.findIndex(p=>p.alarm)
  const clocks = []
  for (let i=last-hold+1;i<=last;i++){
    const a = trip.samples[i], b = quiet.samples[i]??null
    clocks.push({index:i,trip:a,quiet:b,breaks:!b||b.code<TRIP_CODE})
  }
  return {trip:trip.phase,quiet:quiet.phase,other:other.phase,clocks}
}

export function clockCsv(data) {
  const {config,front,drive,phase} = readoutSetup(data)
  const measure = prepareReadout(config,drive)
  const baseline = measure().phases[phase]
  const actual = measure(front).phases[phase]
  const rows = ['drive,phase_32,parasiticPct,bandwidthRatio,holdSamples,time_us,ideal_code,code,consecutive_saturated,latched,first_alarm']
  actual.samples.forEach((p,i)=>rows.push([drive,phase,front.parasiticPct,front.bandwidthRatio,
    config.holdSamples,p.us,baseline.samples[i].code,p.code,p.count,+p.alarm,+(p.us===actual.alarmUs)].join(',')))
  return rows.join('\r\n')+'\r\n'
}

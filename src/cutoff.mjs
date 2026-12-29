import {DEFAULTS,PERIODS,SAMPLE_RATE,STOP,device,simulate} from './lab.mjs'
import {PHASES,prepareReadout} from './readout.mjs'
import {FRONTS} from './paired.mjs'
import {DESIGN_RESOLUTION,designCases,designReplay} from './design.mjs'
import {NOISE_RULES} from './noise.mjs'

export const CUT_RATE=SAMPLE_RATE*PHASES
export const CUT_DELAYS=Object.freeze([0,8,16,24,32,48,64,96,128,256])
export const CUT_OUTCOMES=Object.freeze(['noAlarm','lateCommand','coastHit','averted',
  'quiet','pending','unneeded','induced'])
export const DEFAULT_CUTOFF=Object.freeze({rule:0,delay:32})
const CUT_TAU=2*Math.PI

export function cutoffSettings(value){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==2||
    !Object.hasOwn(value,'rule')||!Object.hasOwn(value,'delay')||
    !Number.isInteger(value.rule)||value.rule<0||value.rule>=NOISE_RULES.length||
    !CUT_DELAYS.includes(value.delay))throw new RangeError('Invalid cut-off setup')
  return {rule:value.rule,delay:value.delay}
}

// Free motion after an ideal, instantaneous voltage cut. Time is in radians
// of the undamped oscillator. No displacement or velocity jump occurs.
export function freeMotion(u,v,zeta){
  if(![u,v,zeta].every(Number.isFinite)||u>=STOP||zeta<0||zeta>=1)
    throw new RangeError('Invalid free response')
  const beta=Math.sqrt(1-zeta*zeta)
  const b=(v+zeta*u)/beta
  const c=(u+zeta*v)/beta
  const theta=Math.atan2(v,c)
  const firstPeak=(theta<0?theta+CUT_TAU:theta)/beta
  function state(s){
    if(!Number.isFinite(s)||s<0)throw new RangeError('Invalid elapsed time')
    const decay=Math.exp(-zeta*s),cos=Math.cos(beta*s),sin=Math.sin(beta*s)
    return {u:decay*(u*cos+b*sin),v:decay*(v*cos-c*sin)}
  }
  function summarize(end){
    const terminal=state(end)
    const t=Math.min(end,firstPeak)
    const peak=t===end?terminal.u:state(t).u
    // Subsequent maxima decay. If starting on the falling branch, bracket
    // the first rising crossing from the preceding minimum, never from a later cycle.
    let hit=null
    if(peak>=STOP){
      let lo=Math.max(0,t-Math.PI/beta),hi=t
      for(let i=0;i<52;i++){
        const mid=(lo+hi)/2
        if(state(mid).u>=STOP)hi=mid
        else lo=mid
      }
      hit=hi
    }
    return {hit,peak:Math.max(u,peak),peakTime:u>=peak?0:t}
  }
  return {state,summarize,firstPeak}
}

export function cutoffMotion(config,drive,resolution=DESIGN_RESOLUTION){
  const d=device(config)
  if(![512,1024,2048].includes(resolution))throw new RangeError('Invalid cut-off resolution')
  const positions=[],velocities=[]
  const stride=resolution/CUT_RATE
  const open=simulate(config,drive,resolution,(tick,u,v)=>{
    if(tick%stride===0){
      positions.push(u)
      velocities.push(v)
    }
  })
  const endUs=PERIODS*d.periodUs
  const usAt=tick=>tick/CUT_RATE*d.periodUs
  const evaluate=(alarmTick,delay)=>{
    if(!Number.isInteger(delay)||delay<0||delay>PERIODS*CUT_RATE)throw new RangeError('Invalid delay')
    const stop=open.hitUs
    if(alarmTick===null)return {alarmUs:null,commandUs:null,cutUs:null,hitUs:stop,
      outcome:stop===null?'quiet':'noAlarm'}
    if(!Number.isInteger(alarmTick)||alarmTick<0||alarmTick>=positions.length)
      throw new RangeError('Alarm outside observation window')
    const tick=alarmTick+delay
    const alarmUs=usAt(alarmTick), commandUs=usAt(tick)
    if(tick>=positions.length)return {alarmUs,commandUs,cutUs:null,hitUs:stop,
      outcome:stop===null?'pending':'lateCommand'}
    const u=positions[tick],v=velocities[tick]
    const duration=(PERIODS*CUT_RATE-tick)*CUT_TAU/CUT_RATE
    const coast=freeMotion(u,v,d.zeta).summarize(duration)
    const hitUs=coast.hit===null?null:commandUs+coast.hit/CUT_TAU*d.periodUs
    const outcome=stop===null?(hitUs===null?'unneeded':'induced'):(hitUs===null?'averted':'coastHit')
    return {alarmUs,commandUs,cutUs:commandUs,u,v,hitUs,outcome,
      coastPeak:hitUs===null?coast.peak:STOP,
      coastPeakUs:hitUs??(commandUs+coast.peakTime/CUT_TAU*d.periodUs)}
  }
  return {open,d,positions,velocities,endUs,evaluate,usAt}
}

export function cutoffAlarm(series,phase,rule){
  const [threshold,n]=NOISE_RULES[rule]
  const {clock}=designReplay(series.phases[phase].samples,series.hitUs,threshold,n,0)
  return clock<0?null:clock*PHASES+phase
}

export function prepareCutoff(config,drive,resolution=DESIGN_RESOLUTION){
  const motion=cutoffMotion(config,drive,resolution)
  const series=prepareReadout(config,drive,resolution)(FRONTS[3])
  if(motion.open.hitUs!==series.hitUs)throw Error('Mismatched observation window')
  const replay=(phase,settings)=>{
    const {rule,delay}=cutoffSettings(settings)
    if(!Number.isInteger(phase)||phase<0||phase>=PHASES)throw new RangeError('Invalid phase')
    return motion.evaluate(cutoffAlarm(series,phase,rule),delay)
  }
  return {motion,series,replay}
}

export function cutoffPoints(motion,trial){
  const {positions,velocities,usAt,d,endUs,open}=motion
  const original=positions.map((u,i)=>({us:usAt(i),u,v:velocities[i]}))
  if(open.hitUs!==null){
    const terminal=open.points.at(-1)
    original.push({us:terminal.us,u:terminal.u,v:terminal.v})
  }
  if(trial.cutUs===null)return {original,controlled:original}
  const controlled=original.filter(p=>p.us<=trial.cutUs)
  const free=freeMotion(trial.u,trial.v,d.zeta)
  const end=trial.hitUs??endUs
  for(let i=controlled.length;i<=PERIODS*CUT_RATE && usAt(i)<end;i++){
    const us=usAt(i)
    controlled.push({us,...free.state((us-trial.cutUs)/d.periodUs*CUT_TAU)})
  }
  if(controlled.at(-1).us<end){
    const p=free.state((end-trial.cutUs)/d.periodUs*CUT_TAU)
    controlled.push({us:end,u:trial.hitUs===null?p.u:STOP,v:p.v})
  }
  return {original,controlled}
}

export function cutoffCsv(motion,trial){
  // Fixed units on disk keep platform-specific trig roundoff out of the example.
  const field=value=>typeof value==='number'?Number(value.toFixed(12)):value
  const rows=['drive,alarm_us,command_us,cut_us,open_stop_us,controlled_stop_us,outcome,path,time_us,u,du_domega_t']
  for(const [name,points] of Object.entries(cutoffPoints(motion,trial)))for(const {us,u,v} of points)
    rows.push([motion.open.drive,trial.alarmUs,trial.commandUs,trial.cutUs,motion.open.hitUs,
      trial.hitUs,trial.outcome,name,us,u,v].map(field).join(','))
  return rows.join('\r\n')+'\r\n'
}

export function cutoffStudy(group='holdout',resolution=DESIGN_RESOLUTION){
  const rows=NOISE_RULES.map(([threshold,n])=>CUT_DELAYS.map(delay=>({
    threshold,n,delay,...Object.fromEntries(CUT_OUTCOMES.map(key=>[key,0])),examples:{}
  })))
  let hits=0,clears=0
  for(const {drive,dampingMilli,voltagePct} of designCases(group)){
    const {motion,series}=prepareCutoff({...DEFAULTS,dampingMilli,voltagePct},drive,resolution)
    if(series.hitUs===null)clears+=PHASES
    else hits+=PHASES
    for(let phase=0;phase<PHASES;phase++)for(const [rule,byDelay] of rows.entries()){
      const tick=cutoffAlarm(series,phase,rule)
      for(const row of byDelay){
        const trial=motion.evaluate(tick,row.delay)
        const outcome=trial.outcome
        row[outcome]++
        if(!row.examples[outcome])row.examples[outcome]={drive,dampingMilli,voltagePct,phase}
      }
    }
  }
  return {group,hits,clears,rate:CUT_RATE,rows}
}

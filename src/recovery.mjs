import {PERIODS,STOP} from './lab.mjs'
import {PHASES} from './readout.mjs'
import {CUT_RATE} from './cutoff.mjs'
import {NOISE_RULES} from './noise.mjs'
import {simulateSupply,SUPPLY_DEFAULT,supplySettings} from './supply.mjs'

export const RECOVERY_DELAYS=512
export const RECOVERY_DEFAULT=Object.freeze({rule:0,phase:0,delay:32})
export function recoverySettings(x){
  if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==3||
    !Object.keys(RECOVERY_DEFAULT).every(k=>Object.hasOwn(x,k)))throw new TypeError('Invalid recovery fields')
  const {rule,phase,delay}=x
  if(![rule,phase,delay].every(Number.isInteger)||rule<0||rule>=NOISE_RULES.length||
    phase<0||phase>=PHASES||delay<0||delay>=RECOVERY_DELAYS)throw new RangeError('Invalid recovery policy')
  return {rule,phase,delay}
}
const RECOVERY_LAST=PERIODS*CUT_RATE
const RECOVERY_K=4/27
const RECOVERY_STEP=2*Math.PI/CUT_RATE

// Compare the energy with that of the stopped plate at the SAME charge.
// Factored differences reduce subtraction error in the final gap.
// Along passive motion below the stop, the margin is nondecreasing.
export function recoveryMargin(u,v,q,p){
  if(![u,v,q,p].every(Number.isFinite)||u>STOP||q<0||p<0)
    throw new RangeError('Invalid passive state')
  return (STOP-u)*((STOP+u)/2-RECOVERY_K*q*q/((1+p*(1-u))*(1+p*(1-STOP))))-v*v/2
}

// An energy margin can exclude a stop. Nonpositive margin alone never
// establishes a hit. Advance undecided states with the drain connected.
function recoveryDrain(point,d,settings,resolution){
  const {tick}=point
  const p=settings.shuntPct/100,q0=point.chargeFc/(d.c0fF*d.vpi)
  const startMargin=recoveryMargin(point.u,point.v,q0,p)
  const guard=1e-7
  if(startMargin>guard)return {tick,startMargin,kind:'boundAtCut',until:tick}
  const ticks=settings.drainTicks,tau=RECOVERY_STEP*ticks
  const parts=resolution/1024*Math.max(2,64/ticks)
  const dt=RECOVERY_STEP/parts
  const length=(RECOVERY_LAST-tick)*parts
  let u=point.u,v=point.v,z=0
  const k1=[0,0,0],k2=[0,0,0],k3=[0,0,0],k4=[0,0,0],next=[0,0,0]
  function rhs(x,speed,log,k){
    const gap=1-x,den=1+p*gap
    const field=q0*Math.exp(log)/den
    k[0]=speed
    k[1]=RECOVERY_K*field*field-x-2*d.zeta*speed
    k[2]=-gap/(den*tau)
  }
  function step(h){
    const t=h/2
    rhs(u,v,z,k1)
    rhs(u+t*k1[0],v+t*k1[1],z+t*k1[2],k2)
    rhs(u+t*k2[0],v+t*k2[1],z+t*k2[2],k3)
    rhs(u+h*k3[0],v+h*k3[1],z+h*k3[2],k4)
    const advance=i=>h/6*(k1[i]+2*k2[i]+2*k3[i]+k4[i])
    next[0]=u+advance(0)
    next[1]=v+advance(1)
    next[2]=z+advance(2)
  }
  function locate(hi,peak){
    let lo=0
    for(let k=0;k<42;k++){
      const mid=(lo+hi)/2
      step(mid)
      if(peak?next[1]<=0:next[0]>=STOP)hi=mid
      else lo=mid
    }
    step(hi)
    return hi
  }
  for(let j=0;j<length;j++){
    step(dt)
    const turning=v>0&&next[1]<=0
    const high=turning?locate(dt,true):dt
    if(next[0]>=STOP){
      const span=locate(high,false)
      return {tick,startMargin,kind:'hit',until:tick+(j+span/dt)/parts}
    }
    if(turning)step(dt)
    u=next[0]
    v=next[1]
    z=next[2]
    if(recoveryMargin(u,v,q0*Math.exp(z),p)>guard)
      return {tick,startMargin,kind:'boundLater',until:tick+(j+1)/parts}
  }
  return {tick,startMargin,kind:'window',until:RECOVERY_LAST}
}
export function recoveryIntervals(values,select=x=>x){
  const runs=[]
  for(let i=0;i<values.length;i++){
    const key=select(values[i])
    if(i===0||runs.at(-1).key!==key)runs.push({first:i,last:i,key})
    else runs.at(-1).last=i
  }
  return runs
}
export function recoveryTimeline(config,drive,settings=SUPPLY_DEFAULT,resolution=1024){
  return prepareRecovery(config,drive,settings,resolution)(settings.drainTicks)
}
export function prepareRecovery(config,drive,settings=SUPPLY_DEFAULT,resolution=1024){
  const run=simulateSupply(config,drive,settings,'sustain',{resolution})
  return drainTicks=>timelineFromRun({...run,settings:supplySettings({...run.settings,drainTicks})})
}
function timelineFromRun(run){
  const {resolution}=run
  const {points,device:d}=run
  const cells=[],codes=[]
  const counts={boundAtCut:0,boundLater:0,hit:0,window:0}
  for(const pt of points){
    if(pt.tick===null)break
    const row=recoveryDrain(pt,d,run.settings,resolution)
    cells.push(row)
    counts[row.kind]++
    codes.push(Math.max(0,Math.min(8191,Math.round(pt.sensed*1024))))
  }
  const intervals=recoveryIntervals(cells,c=>c.kind==='hit'?'hit':'clear')
  return {run,cells,codes,counts,intervals}
}

export function recoveryAction(timeline,tripTick,delay){
  if(!Number.isInteger(delay)||delay<0||delay>=RECOVERY_DELAYS)throw new RangeError('Invalid hardware delay')
  if(tripTick===null)return 'noTrip'
  if(!Number.isInteger(tripTick)||tripTick<0||tripTick>=timeline.cells.length)throw new RangeError('Invalid trip tick')
  const next=timeline.cells[tripTick+delay]
  if(!next)return timeline.run.hitUs===null?'pending':'late'
  return next.kind==='hit'?'hit':'clear'
}

// Enumerate inclusive integer ranges. A later clear island does not
// extend a guarantee that must hold at every shorter delay.
export function recoveryBudget(timeline,tripTick){
  const counts={clear:0,hit:0,late:0,pending:0,noTrip:0}
  let prefix=-1,lastClear=-1
  const intervals=[]
  for(let delay=0;delay<RECOVERY_DELAYS;delay++){
    const action=recoveryAction(timeline,tripTick,delay)
    counts[action]++
    if(!delay||intervals.at(-1).key!==action)intervals.push({key:action,first:delay,last:delay})
    else intervals.at(-1).last=delay
    if(action==='clear'){
      if(delay===prefix+1)prefix=delay
      lastClear=delay
    }
  }
  return {tripTick,prefix,lastClear,counts,intervals}
}

export function recoverySchedule(timeline){
  return NOISE_RULES.map(([threshold,n],rule)=>{
    const rows=Array.from({length:PHASES},(_,phase)=>{
      let count=0,tripTick=null
      for(let i=phase;i<timeline.codes.length;i+=PHASES){
        count=timeline.codes[i]>=threshold?count+1:0
        if(count===n){tripTick=i;break}
      }
      return {phase,...recoveryBudget(timeline,tripTick)}
    })
    const prefix=Math.min(...rows.map(r=>r.prefix))
    return {rule,threshold,n,rows,prefix,missed:rows.filter(r=>r.tripTick===null).length}
  })
}
export function recoveryReading(timeline,schedule,settings){
  const {rule,phase,delay}=recoverySettings(settings)
  const {prefix,rows,missed}=schedule[rule],row=rows[phase]
  const {tripTick}=row
  const dueTick=tripTick===null?null:tripTick+delay
  const selected=dueTick===null?null:timeline.cells[dueTick]??null
  const action=recoveryAction(timeline,tripTick,delay)
  const coverage=rows.filter(r=>recoveryAction(timeline,r.tripTick,delay)==='clear').length
  return {rule,phase,delay,tripTick,dueTick,selected,action,coverage,missed,
    phaseMax:row.prefix,allMax:prefix,firstLimitingPhase:rows.find(r=>r.prefix===prefix).phase}
}
export function recoveryCsv(timeline){
  const rows=['cut_tick,cut_us,travel_over_gap,velocity_over_omega_gap,terminal_v,charge_fc,margin_over_kg2,classification,decision_us']
  for(const {tick,startMargin,kind,until} of timeline.cells){
    const p=timeline.run.points[tick]
    rows.push([tick,p.us,p.u,p.v,p.terminalV,p.chargeFc,startMargin,kind,
      until*timeline.run.device.periodUs/CUT_RATE].join(','))
  }
  return rows.join('\r\n')+'\r\n'
}
export function recoveryPolicyCsv(timeline){
  const rows=['rule,threshold,n,phase,trip_tick,clear_prefix_max,last_clear_delay,delay_min,delay_max,outcome']
  for(const {rule,threshold,n,rows:phases} of recoverySchedule(timeline))
    for(const {phase,tripTick,prefix,lastClear,intervals} of phases)
      for(const {first,last,key} of intervals)
        rows.push([rule,threshold,n,phase,tripTick,prefix<0?null:prefix,lastClear<0?null:lastClear,first,last,key].join(','))
  return rows.join('\r\n')+'\r\n'
}

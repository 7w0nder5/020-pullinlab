import {DEFAULTS,STOP,PERIODS} from './lab.mjs'
import {PHASES} from './readout.mjs'
import {DESIGN_RESOLUTION,designCases} from './design.mjs'
import {CUT_RATE,prepareCutoff,cutoffAlarm} from './cutoff.mjs'

// R*C0 in units of T0/512. The shunt is across the actuator terminals,
// independent of the 25% added capacitance assumed for the sensing chain.
export const RC_TICKS=Object.freeze([4,8,16,32,64,128,256,512])
export const SHUNT_PCT=Object.freeze([0,25,100])
export const DEFAULT_DISCHARGE=Object.freeze({rcTicks:32,shuntPct:25})
const RC_CYCLE=2*Math.PI
const RC_SCALE=4/27

export function dischargeSettings(input){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==2||
      !Object.hasOwn(input,'rcTicks')||!Object.hasOwn(input,'shuntPct')||
      !RC_TICKS.includes(input.rcTicks)||!SHUNT_PCT.includes(input.shuntPct))
    throw new RangeError('Invalid discharge settings')
  const {rcTicks,shuntPct}=input
  return {rcTicks,shuntPct}
}

export function dischargeInitial(motion,trial,settings){
  const {rcTicks,shuntPct}=dischargeSettings(settings)
  if(trial.cutUs===null)return null
  const {d,open}=motion
  const {cutUs,u,v}=trial
  const p=shuntPct/100
  const rcUs=rcTicks*d.periodUs/CUT_RATE
  const rise=open.drive==='step'?0:d.periodUs*d.riseCycles
  const voltageRatio=d.voltagePct/100*(rise===0?1:Math.min(1,cutUs/rise))
  const q0=voltageRatio*(1/(1-u)+p)
  const energy=(u*u+v*v)/2+RC_SCALE*q0*voltageRatio
  return {p,rcUs,resistanceMohm:rcUs*1000/d.c0fF,voltageRatio,q0,energy,u,v,cutUs}
}

// Passive discharge through a resistor. The state is [u,v,log(q/q0),
// mechanical loss, resistor loss]. This avoids cancellation when plate
// motion changes the voltage and keeps charge nonnegative at fast decay.
export function discharge(motion,trial,settings,{resolution=DESIGN_RESOLUTION,summaryOnly=false}={}){
  if(![1024,2048].includes(resolution))throw new RangeError('Invalid discharge resolution')
  const initial=dischargeInitial(motion,trial,settings)
  if(!initial)return {initial,hitUs:trial.hitUs,points:[]}
  const {d}=motion
  const {p,q0,cutUs,energy}=initial
  const tau=RC_CYCLE*settings.rcTicks/CUT_RATE
  const end=RC_CYCLE*((PERIODS*CUT_RATE-Math.round(cutUs/d.periodUs*CUT_RATE))/CUT_RATE)
  const h=RC_CYCLE/resolution
  const fine=Math.min(h,tau/24*1024/resolution)
  const z2=2*d.zeta
  const state=[initial.u,initial.v,0,0,0]
  const next=Array(5),a=Array(5),b=Array(5),c=Array(5),e=Array(5)
  const points=[]
  let hitUs=null,peak=initial.u,peakUs=cutUs,worstBalance=0
  function slope(out,u,v,log){
    const gap=1-u,den=1+p*gap
    const field=q0*Math.exp(log)/den
    const voltage=field*gap
    out[0]=v
    out[1]=RC_SCALE*field*field-u-z2*v
    out[2]=-gap/(tau*den)
    out[3]=z2*v*v
    out[4]=2*RC_SCALE*voltage*voltage/tau
  }
  function step(dt){
    const u=state[0],v=state[1],log=state[2],half=dt/2
    slope(a,u,v,log)
    slope(b,u+half*a[0],v+half*a[1],log+half*a[2])
    slope(c,u+half*b[0],v+half*b[1],log+half*b[2])
    slope(e,u+dt*c[0],v+dt*c[1],log+dt*c[2])
    for(let i=0;i<5;i++)next[i]=state[i]+dt/6*(a[i]+2*b[i]+2*c[i]+e[i])
  }
  function root(limit,velocity){
    let low=0,high=limit
    for(let j=0;j<44;j++){
      const t=(low+high)/2
      step(t)
      if(velocity?next[1]<=0:next[0]>=STOP)high=t
      else low=t
    }
    step(high)
    return high
  }
  const time=s=>s===end?motion.endUs:cutUs+s/RC_CYCLE*d.periodUs
  function record(s){
    const [u,v,log,damping,resistor]=state
    const q=q0*Math.exp(log)
    const voltage=q*(1-u)/(1+p*(1-u))
    const electric=RC_SCALE*q*voltage
    const kinetic=v*v/2,spring=u*u/2
    const balance=kinetic+spring+electric+damping+resistor-energy
    worstBalance=Math.max(worstBalance,Math.abs(balance))
    points.push({us:time(s),u,v,voltageV:voltage*d.vpi,chargeFc:q*d.c0fF*d.vpi,
      kinetic,spring,electric,damping,resistor,balance})
  }
  let s=0,i=0
  if(!summaryOnly)record(0)
  while(s<end){
    if(summaryOnly){
      // In a passive circuit, reaching STOP requires at least this spring
      // energy. Keep a margin and continue the numerical solve near grazing.
      const gap=1-state[0]
      const total=(state[0]**2+state[1]**2)/2+RC_SCALE*(q0*Math.exp(state[2]))**2*gap/(1+p*gap)
      if(total<STOP**2/2-1e-7)break
    }
    const stepSize=state[2]>-24?fine:h
    // Absorb accumulated roundoff on the final step instead of emitting
    // two virtually identical timestamps for the end of the window.
    const last=end-s<=stepSize+1e-10
    const dt=last?end-s:stepSize
    step(dt)
    let limit=dt
    const turning=state[1]>0 && next[1]<=0
    if(turning)limit=root(dt,true)
    if(next[0]>=STOP){
      s+=root(limit,false)
      hitUs=time(s)
      peakUs=hitUs
      next[0]=peak=STOP
    }else{
      if(!summaryOnly&&next[0]>peak){
        peak=next[0]
        peakUs=time(s+limit)
      }
      if(turning)step(dt)
      s=last?end:s+dt
    }
    for(let k=0;k<5;k++)state[k]=next[k]
    if(!Number.isFinite(state[0]+state[1]+state[2]))throw Error('Discharge left the finite domain')
    i++
    if(!summaryOnly && (hitUs!==null||s===end||i%Math.max(1,resolution/512)===0))record(s)
    if(hitUs!==null)break
  }
  if(summaryOnly)return {hitUs}
  return {initial,hitUs,peak,peakUs,worstBalance,points}
}

export function dischargeCsv(motion,trial,settings){
  const run=discharge(motion,trial,settings)
  if(!run.initial)throw Error('No switch-off during observation')
  const rows=['rc_ticks,shunt_pct,cut_us,ideal_stop_us,rc_stop_us,time_us,u,du_domega_t,voltage_V,charge_fC,kinetic_pJ,spring_pJ,electric_pJ,damping_pJ,resistor_pJ,balance_pJ']
  for(const pt of run.points){
    const energies=['kinetic','spring','electric','damping','resistor','balance'].map(k=>pt[k]*motion.d.energyPJ)
    rows.push([settings.rcTicks,settings.shuntPct,trial.cutUs,trial.hitUs,run.hitUs,pt.us,
      pt.u,pt.v,pt.voltageV,pt.chargeFc,...energies].map(x=>x===null?'':Number(x.toFixed(9))).join(','))
  }
  return rows.join('\r\n')+'\r\n'
}

// Control group fixed before varying RC. Retain the first physical witness
// for every transition, including stops absent from the ideal cut.
export function dischargeStudy(resolution=DESIGN_RESOLUTION,observe=null){
  const rule=0,delay=32
  const rows=SHUNT_PCT.map(shuntPct=>RC_TICKS.map(rcTicks=>({
    rcTicks,shuntPct,stillAvoided:0,lost:0,recovered:0,bothHit:0,clearHit:0,clearSafe:0,examples:{}
  })))
  let cuts=0,unchanged=0
  for(const {dampingMilli,voltagePct,drive} of designCases('holdout')){
    const {motion,series}=prepareCutoff({...DEFAULTS,dampingMilli,voltagePct},drive,resolution)
    for(let phase=0;phase<PHASES;phase++){
      const trial=motion.evaluate(cutoffAlarm(series,phase,rule),delay)
      if(trial.cutUs===null){unchanged++;continue}
      cuts++
      for(const table of rows)for(const row of table){
        const {rcTicks,shuntPct}=row
        const hit=discharge(motion,trial,{rcTicks,shuntPct},{summaryOnly:true,resolution}).hitUs!==null
        if(observe)observe(hit)
        const key=motion.open.hitUs===null?(hit?'clearHit':'clearSafe'):
          trial.hitUs===null?(hit?'lost':'stillAvoided'):(hit?'bothHit':'recovered')
        row[key]++
        row.examples[key]??={dampingMilli,voltagePct,drive,phase}
      }
    }
  }
  return {rule,delay,cuts,unchanged,rows}
}


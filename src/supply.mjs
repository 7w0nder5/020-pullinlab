import {device,PERIODS,STOP,DEFAULTS} from './lab.mjs'
import {PHASES} from './readout.mjs'
import {FRONTS} from './paired.mjs'
import {NOISE_RULES} from './noise.mjs'
import {CUT_RATE,cutoffSettings} from './cutoff.mjs'
import {RC_TICKS,dischargeSettings} from './discharge.mjs'

// Drive and drain time constants use the zero-travel plate capacitance.
// The shunt is present on the common terminal on both sides of switch-off.
export const SUPPLY_DEFAULT=Object.freeze({sourceTicks:32,drainTicks:16,shuntPct:25,rule:0,delay:32,phase:0})
export function supplySettings(input){
  const fields=Object.keys(SUPPLY_DEFAULT)
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==fields.length||
    !fields.every(key=>Object.hasOwn(input,key)))throw new TypeError('Invalid supply fields')
  const {sourceTicks,drainTicks,shuntPct,rule,delay,phase}=input
  if(!RC_TICKS.includes(sourceTicks)||!Number.isInteger(phase)||phase<0||phase>=PHASES)
    throw new RangeError('Invalid drive resistance or clock phase')
  cutoffSettings({rule,delay})
  dischargeSettings({rcTicks:drainTicks,shuntPct})
  return {sourceTicks,drainTicks,shuntPct,rule,delay,phase}
}
const SUPPLY_RAD=2*Math.PI/CUT_RATE
const SUPPLY_SCALE=4/27

// Independent displacement readout with the same sensor front end as 09.
// Integrate q=Q/(C0 Vpi) rather than terminal voltage. Position, velocity,
// charge, the sensor pole and energy integrals stay continuous at the cut.
export function simulateSupply(config,drive,input=SUPPLY_DEFAULT,mode='protect',
  {resolution=1024,trace=true}={}){
  const d=device(config),settings=supplySettings(input)
  if(!['step','ramp'].includes(drive)||!['sustain','protect'].includes(mode)||
    ![1024,2048,4096].includes(resolution)||typeof trace!=='boolean')
    throw new RangeError('Invalid supply protocol')
  const {sourceTicks,drainTicks,shuntPct,rule,delay,phase}=settings
  const [threshold,n]=NOISE_RULES[rule]
  const rise=drive==='step'?0:d.riseCycles*CUT_RATE
  const ratio=d.voltagePct/100,p=shuntPct/100
  const cp=FRONTS[3].parasiticPct/100,pole=FRONTS[3].bandwidthRatio
  const resistance=ticks=>ticks*d.periodUs/CUT_RATE*1000/d.c0fF
  const sourceMohm=resistance(sourceTicks),drainMohm=resistance(drainTicks)
  const sourceAt=tick=>rise&&tick<rise?ratio*tick/rise:ratio
  const time=tick=>tick*d.periodUs/CUT_RATE
  const subdivisions=ticks=>resolution/1024*Math.max(2,64/ticks)
  const last=PERIODS*CUT_RATE
  const y=[0,0,0,1,0,0,0,0]
  const buffer=()=>new Float64Array(y.length)
  const k1=buffer(),k2=buffer(),k3=buffer(),k4=buffer(),next=buffer()
  const points=[],samples=[]
  let streak=0,tripTick=null,dueTick=null,cutTick=null,hitUs=null
  let peak=0,peakUs=0,maxBalance=0,margin=null
  let tau=sourceTicks*SUPPLY_RAD,steps=subdivisions(sourceTicks)
  let endState,cutState=null
  function slope(out,tick,u,v,q,z){
    const gap=1-u,field=q/(1+p*gap),terminal=field*gap
    const a=cutTick===null?sourceAt(tick):0
    const current=(a-terminal)/tau,heat=2*SUPPLY_SCALE*tau*current*current
    out[0]=v
    out[1]=SUPPLY_SCALE*field*field-u-2*d.zeta*v
    out[2]=current
    out[3]=pole*((1/gap+cp)/(1+cp)-z)
    out[4]=2*SUPPLY_SCALE*a*current
    out[5]=cutTick===null?heat:0
    out[6]=cutTick===null?0:heat
    out[7]=2*d.zeta*v*v
  }
  function stage(k,t,h,prev){
    slope(k,t,y[0]+h*prev[0],y[1]+h*prev[1],y[2]+h*prev[2],y[3]+h*prev[3])
  }
  function step(t,dt){
    const h=SUPPLY_RAD*dt
    slope(k1,t,y[0],y[1],y[2],y[3])
    stage(k2,t+dt/2,h/2,k1)
    stage(k3,t+dt/2,h/2,k2)
    stage(k4,t+dt,h,k3)
    for(let i=0;i<y.length;i++)next[i]=y[i]+h/6*(k1[i]+2*k2[i]+2*k3[i]+k4[i])
  }
  function root(start,limit,turn){
    let lo=0,hi=limit
    for(let i=0;i<44;i++){
      const mid=(lo+hi)/2
      step(start,mid)
      if(turn?next[1]<=0:next[0]>=STOP)hi=mid
      else lo=mid
    }
    step(start,hi)
    return hi
  }
  function record(t,terminal=false){
    const [u,v,q,z,work,driveHeat,drainHeat,loss]=y
    const gap=1-u,voltage=q*gap/(1+p*gap),command=sourceAt(t)
    const current=((cutTick===null?command:0)-voltage)/tau
    const electric=SUPPLY_SCALE*q*voltage,kinetic=v*v/2,spring=u*u/2
    const residual=electric+kinetic+spring+driveHeat+drainHeat+loss-work
    if(!Number.isFinite(residual+z))throw Error('Nonfinite supply state')
    maxBalance=Math.max(maxBalance,Math.abs(residual))
    if(!trace&&!terminal&&t!==last&&t!==cutTick)return
    endState={tick:terminal?null:t,us:time(t),u,v,commandV:command*d.vpi,
      terminalV:voltage*d.vpi,chargeFc:q*d.c0fF*d.vpi,
      currentNa:current*d.c0fF*d.vpi*2*Math.PI/d.periodUs,
      sensed:z,disconnected:cutTick!==null,kinetic,spring,electric,work,driveHeat,drainHeat,loss,residual}
    if(t===cutTick)cutState=endState
    if(trace)points.push(endState)
  }
  for(let tick=0;tick<=last;tick++){
    if(tick%PHASES===phase){
      const raw=1024*y[3]
      const code=Math.min(8191,Math.max(0,Math.round(raw)))
      const distance=Math.abs(raw-Math.floor(raw)-0.5)
      if(margin===null||distance<margin)margin=distance
      streak=code>=threshold?Math.min(n,streak+1):0
      if(streak===n&&tripTick===null){
        tripTick=tick
        dueTick=tick+delay
      }
      samples.push({tick,us:time(tick),code,streak})
    }
    // A zero-delay trip acts on this edge. No ADC sample is synthesized at
    // an interpolated stop, even when it falls just before the next tick.
    if(mode==='protect'&&tick===dueTick){
      cutTick=tick
      tau=drainTicks*SUPPLY_RAD
      steps=subdivisions(drainTicks)
    }
    record(tick)
    if(tick===last)break
    const dt=1/steps
    for(let j=0;j<steps;j++){
      const start=tick+j*dt
      step(start,dt)
      const turning=y[1]>0&&next[1]<=0
      const limit=turning?root(start,dt,true):dt
      if(next[0]>=STOP){
        const t=start+root(start,limit,false)
        for(let i=0;i<y.length;i++)y[i]=next[i]
        y[0]=peak=STOP
        hitUs=peakUs=time(t)
        record(t,true)
        break
      }
      if(next[0]>peak){peak=next[0];peakUs=time(start+limit)}
      if(turning)step(start,dt)
      for(let i=0;i<y.length;i++)y[i]=next[i]
    }
    if(hitUs!==null)break
  }
  return {device:d,drive,settings,mode,resolution,sourceMohm,drainMohm,threshold,n,tripTick,dueTick,
    cutTick,hitUs,peak,peakUs,margin,maxBalance,points,samples,endState,cutState}
}
export function supplyPair(config,drive,settings=SUPPLY_DEFAULT,options={}){
  const sustain=simulateSupply(config,drive,settings,'sustain',options)
  const protect=simulateSupply(config,drive,settings,'protect',options)
  if(sustain.tripTick!==protect.tripTick)throw Error('Supply trials diverged before trip')
  return {sustain,protect}
}

export const SUPPLY_CASES=Object.freeze({
  residual:{voltagePct:102,sourceTicks:4},safe:{voltagePct:102,sourceTicks:8},
  returnFlow:{voltagePct:96,sourceTicks:32},slow:{voltagePct:102,sourceTicks:256}
})
export function supplyCase(name){
  if(typeof name!=='string'||!Object.hasOwn(SUPPLY_CASES,name))throw new RangeError('Unknown supply experiment')
  const {voltagePct,sourceTicks}=SUPPLY_CASES[name]
  return {config:{...DEFAULTS,voltagePct,holdSamples:1},drive:'step',supply:{...SUPPLY_DEFAULT,sourceTicks}}
}

export function supplySweep(config,drive,input=SUPPLY_DEFAULT){
  const settings=supplySettings(input)
  return RC_TICKS.map(sourceTicks=>{
    const {sustain,protect}=supplyPair(config,drive,{...settings,sourceTicks},{trace:false})
    return {sourceTicks,sourceMohm:sustain.sourceMohm,tripTick:sustain.tripTick,cutTick:protect.cutTick,
      sustainHitUs:sustain.hitUs,protectHitUs:protect.hitUs,sustainPeak:sustain.peak,protectPeak:protect.peak}
  })
}
export function supplyCsv(pair){
  const rows=['mode,tick,time_us,drive,voltage_pct,damping_milli,rise_cycles,frequency_khz,area_um2,gap_um,spring_npm,'+
    'source_ticks,drain_ticks,shunt_pct,source_mohm,drain_mohm,phase,threshold,n,delay_ticks,'+
    'command_v,terminal_v,charge_fc,current_na,travel_over_gap,velocity_over_omega_gap,filtered_ratio,'+
    'adc_code,streak,first_trip,disconnected,stop,net_work_pj,kinetic_pj,spring_pj,electric_pj,'+
    'source_heat_pj,drain_heat_pj,mechanical_loss_pj,residual_pj']
  for(const r of [pair.sustain,pair.protect]){
    const {device:d,settings:s}=r
    if(!r.points.length)throw Error('Trace required for supply CSV')
    const adc=new Map(r.samples.map(p=>[p.tick,p]))
    for(const p of r.points){
      const clock=adc.get(p.tick)
      const energies=[p.work,p.kinetic,p.spring,p.electric,p.driveHeat,p.drainHeat,p.loss,p.residual]
      rows.push([r.mode,p.tick,p.us,r.drive,d.voltagePct,d.dampingMilli,d.riseCycles,d.frequencyKHz,d.areaUm2,d.gapUm,d.springNpm,
        s.sourceTicks,s.drainTicks,s.shuntPct,r.sourceMohm,r.drainMohm,s.phase,r.threshold,r.n,s.delay,
        p.commandV,p.terminalV,p.chargeFc,p.currentNa,p.u,p.v,p.sensed,clock?.code,clock?.streak,
        Number(p.tick!==null&&p.tick===r.tripTick),Number(p.disconnected),Number(p.tick===null),
        ...energies.map(x=>x*d.energyPJ)].join(','))
    }
  }
  return rows.join('\r\n')+'\r\n'
}

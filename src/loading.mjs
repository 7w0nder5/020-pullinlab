import {DEFAULTS,device,STOP,PERIODS} from './lab.mjs'
import {CUT_RATE} from './cutoff.mjs'
import {PHASES} from './readout.mjs'
import {meterSettings,meterCurve,meterCode,METER_DEFAULT} from './meter.mjs'

export const LOADING_DEFAULT=Object.freeze({phase:0,reading:null})
export function loadingSettings(value){
  const keys=Object.keys(LOADING_DEFAULT)
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==keys.length||
    keys.some(k=>!Object.hasOwn(value,k)))throw new TypeError('Invalid loading settings')
  const {phase,reading}=value
  const n=PERIODS*CUT_RATE/PHASES
  if(!Number.isInteger(phase)||phase<0||phase>=PHASES||
    (reading!==null&&(!Number.isInteger(reading)||reading<0||reading>=n)))throw new RangeError('Invalid probe clock')
  return {phase,reading}
}

const LOAD_RAD=2*Math.PI/CUT_RATE,LOAD_K=4/27
// Charge exists only on the open track window. At its end sample the
// redistributed voltage, then dump both capacitors with no mechanical impulse.
export function loadingRun(config,drive,meter,clock,connected=true,options={}){
  return loadingTrain(config,drive,meter,clock,connected,null,options)
}

// Each frame starts with trackTicks of charge. A second pulse, if present,
// follows a one-tick reset. Neither pulse may straddle the next frame.
export function loadingTrain(config,drive,meter,clock,connected,secondTicks,{resolution=2048,trace=true}={}){
  const d=device(config),settings=meterSettings(meter),timing=loadingSettings(clock)
  if(!['step','ramp'].includes(drive)||![1024,2048,4096].includes(resolution)||
    typeof connected!=='boolean'||typeof trace!=='boolean')throw new RangeError('Invalid loading protocol')
  const {phase}=timing,{trackTicks,senseTicks,parasiticPct,areaPct,holdRatio,biasPct}=settings
  if(secondTicks!==null&&(!Number.isInteger(secondTicks)||secondTicks<1||trackTicks+secondTicks+2>PHASES))
    throw new RangeError('Invalid second pulse length')
  const bias=biasPct/100,area=areaPct/100,p=parasiticPct/100,tau=LOAD_RAD*senseTicks
  const base=resolution/CUT_RATE,fast=Math.max(base,16*base/senseTicks)
  const scale=LOAD_K*area,full=PERIODS*CUT_RATE,ramp=drive==='step'?0:d.riseCycles*CUT_RATE
  const time=tick=>tick*d.periodUs/CUT_RATE
  const driveAt=tick=>d.voltagePct/100*(ramp&&tick<ramp?tick/ramp:1)
  const gains=new Map()
  for(const length of secondTicks===null?[trackTicks]:[trackTicks,secondTicks])
    gains.set(length,1024/(bias*meterCurve({...settings,trackTicks:length}).zero))
  let length=trackTicks
  const y=new Float64Array(7),buffer=()=>new Float64Array(y.length)
  const k1=buffer(),k2=buffer(),k3=buffer(),k4=buffer(),next=buffer()
  const samples=[],points=[]
  let charging=false,sharing=0,reset=0,drawn=0,hitUs=null,endState
  let peak=0,peakUs=0,maxBalance=0,maxMotionBalance=0,startU=0,worst=null,wrong=0
  function slope(out,t,u,v,q){
    const gap=1-u,field=q/(1+p*gap),volts=gap*field
    const current=charging?(bias-volts)/tau:0
    const sense=scale*field*field,driveForce=LOAD_K*(driveAt(t)/gap)**2
    out[0]=v
    out[1]=driveForce+sense-u-2*d.zeta*v
    out[2]=current
    out[3]=driveForce*v
    out[4]=2*scale*tau*current*current
    out[5]=2*d.zeta*v*v
    out[6]=sense*v
  }
  function stage(out,t,h,k){
    slope(out,t,y[0]+h*k[0],y[1]+h*k[1],y[2]+h*k[2])
  }
  function advance(t,dt){
    const h=LOAD_RAD*dt
    slope(k1,t,y[0],y[1],y[2])
    stage(k2,t+dt/2,h/2,k1)
    stage(k3,t+dt/2,h/2,k2)
    stage(k4,t+dt,h,k3)
    for(let i=0;i<y.length;i++)next[i]=y[i]+h*(k1[i]+2*k2[i]+2*k3[i]+k4[i])/6
  }
  function event(t,limit,turn){
    let a=0,b=limit
    for(let i=0;i<43;i++){
      const mid=(a+b)/2
      advance(t,mid)
      if(turn?next[1]<=0:next[0]>=STOP)b=mid
      else a=mid
    }
    advance(t,b)
    return b
  }
  function record(t,stop=false){
    const [u,v,q,driveWork,resistor,loss,senseWork]=y
    const terminal=q/(1/(1-u)+p)
    const electric=scale*q*terminal,mechanical=(u*u+v*v)/2
    const supplied=2*scale*bias*(drawn+q)
    const motionResidual=mechanical+loss-driveWork-senseWork
    const residual=mechanical+electric+resistor+loss+sharing+reset-driveWork-supplied
    if(!Number.isFinite(residual+motionResidual))throw Error('Nonfinite loading state')
    maxBalance=Math.max(maxBalance,Math.abs(residual))
    maxMotionBalance=Math.max(maxMotionBalance,Math.abs(motionResidual))
    if(!trace&&!stop&&t!==full)return
    endState={tick:t,us:time(t),u,v,q,charging,terminalV:terminal*d.vpi,driveV:driveAt(t)*d.vpi,
      driveWork,senseWork,electric,mechanical,supplied,resistor,loss,sharing,reset,residual,motionResidual}
    if(trace)points.push(endState)
  }
  function sample(tick){
    const [u,v,q]=y,c=1/(1-u)+p,held=q/(c+holdRatio)
    const gain=gains.get(length),raw=gain*held,code=meterCode(raw)
    // Motion can carry the plate past the zero-bias rest position. The
    // same fixed-position circuit law extends to negative displacement.
    const fixed=gain*bias*c*(-Math.expm1(-length/(senseTicks*c)))/(c+holdRatio)
    const stationary=meterCode(fixed),delta=code-stationary
    const shareLoss=scale*q*(q/c-held),dump=scale*q*held
    const row={index:samples.length,tick,us:time(tick),trackTicks:length,startU,u,v,q,
      beforeV:d.vpi*q/c,heldV:d.vpi*held,raw,code,fixed,stationary,delta,
      supplied:2*scale*bias*q,sharing:shareLoss,reset:dump}
    if(delta!==0)wrong++
    if(!worst||Math.abs(delta)>Math.abs(worst.delta))worst=row
    samples.push(row)
    sharing+=shareLoss
    reset+=dump
    drawn+=q
    y[2]=0
    charging=false
  }
  for(let tick=0;tick<=full;tick++){
    if(connected&&tick>=phase){
      const index=(tick-phase)%PHASES
      if(index===trackTicks||secondTicks!==null&&index===trackTicks+1+secondTicks)sample(tick)
      if((index===0||secondTicks!==null&&index===trackTicks+1)&&tick<full){
        length=index===0?trackTicks:secondTicks
        charging=true
        startU=y[0]
      }
    }
    record(tick)
    if(tick===full)break
    const n=charging?fast:base
    for(let j=0;j<n;j++){
      const t=tick+j/n,dt=1/n
      advance(t,dt)
      const turn=y[1]>0&&next[1]<=0
      const limit=turn?event(t,dt,true):dt
      if(next[0]>=STOP){
        const stop=t+event(t,limit,false)
        y.set(next)
        y[0]=peak=STOP
        hitUs=peakUs=time(stop)
        record(stop,true)
        break
      }
      if(next[0]>peak){peak=next[0];peakUs=time(t+limit)}
      if(turn)advance(t,dt)
      y.set(next)
    }
    if(hitUs!==null)break
  }
  return {device:d,drive,settings,timing,connected,resolution,peak,peakUs,hitUs,maxBalance,maxMotionBalance,
    worst,wrong,samples,endState,points}
}

export function loadingPair(config,drive,meter,clock=LOADING_DEFAULT,options={}){
  const off=loadingRun(config,drive,meter,clock,false,options)
  const on=loadingRun(config,drive,meter,clock,true,options)
  const selected=loadingIndex(on)
  const kind=off.hitUs===null?(on.hitUs===null?'neither':'induced'):(on.hitUs===null?'avoided':'both')
  return {off,on,selected,kind}
}

export const LOADING_CASES=Object.freeze({
  induced:{voltagePct:92,trackTicks:16,senseTicks:2,biasPct:40,areaPct:50},
  probe:{voltagePct:0,trackTicks:31,senseTicks:1,biasPct:100,areaPct:100},
  rebound:{voltagePct:91,reading:13},
  partial:{drive:'ramp',phase:31},
  slow:{drive:'ramp',voltagePct:98,trackTicks:20,senseTicks:2,biasPct:40,phase:7},
  step:{}
})
export function loadingCase(name){
  if(typeof name!=='string'||!Object.hasOwn(LOADING_CASES,name))throw new RangeError('Unknown loading case')
  const {drive='step',voltagePct=DEFAULTS.voltagePct,phase=0,reading=null,...patch}=LOADING_CASES[name]
  return {config:{...DEFAULTS,voltagePct},drive,meter:meterSettings({...METER_DEFAULT,...patch}),
    loading:loadingSettings({phase,reading})}
}
export function loadingIndex(run,reading=run.timing.reading){
  if(reading===null)return run.worst
  loadingSettings({...run.timing,reading})
  return run.samples[reading]??null
}

const loadCsvNumber=x=>x===null?'':Number(x.toFixed(9))
export function loadingSampleCsv(pair){
  const {on}=pair,{settings:m,device:d,timing}=on
  const rows=['drive,voltage_pct,damping_milli,rise_cycles,frequency_kHz,gap_um,area_um2,spring_Npm,track_ticks,sense_ticks,hold_ratio,parasitic_pct,area_pct,bias_pct,phase,index,tick,time_us,start_u,end_u,v_norm,before_V,held_V,moving_raw,moving_code,clamped_raw,clamped_code,difference,source_fJ,sharing_fJ,reset_fJ']
  const common=[on.drive,d.voltagePct,d.dampingMilli,d.riseCycles,d.frequencyKHz,d.gapUm,d.areaUm2,d.springNpm,
    m.trackTicks,m.senseTicks,m.holdRatio,m.parasiticPct,m.areaPct,m.biasPct,timing.phase]
  for(const s of on.samples){
    rows.push([...common,s.index,s.tick,...[s.us,s.startU,s.u,s.v,s.beforeV,s.heldV].map(loadCsvNumber),
      s.raw.toFixed(6),s.code,s.fixed.toFixed(6),s.stationary,s.delta,
      ...[s.supplied,s.sharing,s.reset].map(x=>(x*d.energyPJ*1000).toPrecision(9))].join(','))
  }
  return rows.join('\n')+'\n'
}
export function loadingEnergyCsv(pair){
  const rows=['connected,stop,charging,tick,time_us,u,v_norm,plate_V,sense_V,drive_work_pJ,probe_source_pJ,probe_work_pJ,mechanical_pJ,stored_pJ,series_heat_pJ,sharing_loss_pJ,reset_loss_pJ,damping_pJ,residual_pJ']
  for(const run of [pair.off,pair.on]){
    if(!run.points.length)throw Error('Loading trace required')
    for(const point of run.points){
      const {tick,us,u,v,driveV,terminalV,driveWork,supplied,senseWork,mechanical,electric,resistor,sharing,reset,loss,residual}=point
      rows.push([+run.connected,+(run.hitUs!==null&&point===run.endState),+point.charging,
        ...[tick,us,u,v,driveV,terminalV].map(loadCsvNumber),
        ...[driveWork,supplied,senseWork,mechanical,electric,resistor,sharing,reset,loss,residual].map(x=>Number((x*run.device.energyPJ).toFixed(9)))].join(','))
    }
  }
  return rows.join('\n')+'\n'
}


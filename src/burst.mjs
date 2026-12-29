import {DEFAULTS,PERIODS} from './lab.mjs'
import {CUT_RATE} from './cutoff.mjs'
import {PHASES} from './readout.mjs'
import {meterSettings,meterCurve,meterCode,METER_DEFAULT} from './meter.mjs'
import {loadingTrain} from './loading.mjs'
import {decoderTable,decodeBounds,DECODER_FIXED} from './decoder.mjs'

export const BURST_DEFAULT=Object.freeze({order:'AB',phase:0,shortError:0,longError:0,index:null})
export const BURST_ORDERS=Object.freeze(['AB','BA'])
export const BURST_STATES=Object.freeze(['reject','cover','miss'])
export function burstSettings(value){
  const keys=Object.keys(BURST_DEFAULT)
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==keys.length||
    keys.some(k=>!Object.hasOwn(value,k)))throw new TypeError('Invalid burst fields')
  const {order,phase,shortError,longError,index}=value
  if(!BURST_ORDERS.includes(order)||!Number.isInteger(phase)||phase<0||phase>=PHASES||
     ![shortError,longError].every(n=>Number.isInteger(n)&&Math.abs(n)<=DECODER_FIXED.tolerance)||
     index!==null&&(!Number.isInteger(index)||index<0||index>=PERIODS*CUT_RATE/PHASES))
    throw new RangeError('Invalid burst clock, order or error')
  return {order,phase,shortError,longError,index}
}

let burstLut
const burstCurves=[DECODER_FIXED.firstTicks,DECODER_FIXED.secondTicks].map(trackTicks=>meterCurve({...METER_DEFAULT,trackTicks}))
function burstDecision(a,b,u,shortError,longError){
  const {scale}=DECODER_FIXED
  const first=meterCode(a.code+shortError),second=meterCode(b.code+longError)
  const {status,fixed,tail}=decodeBounds(burstLut,{first,second,stalls:0})
  const [lo,hi]=fixed
  // Signed displacement of the true second endpoint from the nearest
  // point in the closed hardware interval. No distance for a rejection.
  const error=status?null:u-Math.max(lo/scale,Math.min(hi/scale,u))
  return {first,second,shortError,longError,status,tail,lo,hi,error,
    state:status?'reject':error===0?'cover':'miss'}
}

export function burstRun(config,drive,meter,input=BURST_DEFAULT,{resolution=2048,trace=false}={}){
  const {biasPct,areaPct}=meterSettings(meter),settings=burstSettings(input)
  const {order,phase,shortError,longError,index}=settings
  const ab=order==='AB'
  const {firstTicks,secondTicks}=DECODER_FIXED
  const circuit={...METER_DEFAULT,areaPct,biasPct,trackTicks:ab?firstTicks:secondTicks}
  const run=loadingTrain(config,drive,circuit,{phase,reading:null},true,ab?secondTicks:firstTicks,{resolution,trace})
  burstLut??=decoderTable()
  const frames=[],counts={reject:0,cover:0,miss:0},all={...counts}
  let worst=null,largest=0
  for(let i=1;i<run.samples.length;i+=2){
    const early=run.samples[i-1],late=run.samples[i]
    const [a,b]=ab?[early,late]:[late,early]
    const {u,tick,us}=late
    const atEnd=u<0?null:burstCurves.map(curve=>meterCode(curve.rawAt(u)))
    const offsets=[]
    for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++){
      const result=burstDecision(a,b,u,x,y)
      offsets.push(result)
      all[result.state]++
    }
    const decision=offsets[(shortError+1)*3+longError+1]
    const frame={index:frames.length,a,b,tick,us,u,atEnd,deltaU:u-early.u,
      supplied:a.supplied+b.supplied,decision,offsets}
    counts[decision.state]++
    frames.push(frame)
    if(decision.state==='miss'&&Math.abs(decision.error)>largest){
      largest=Math.abs(decision.error)
      worst=frame
    }
  }
  const automatic=worst??frames.find(f=>f.decision.state==='reject')??frames[0]??null
  const selected=index===null?automatic:frames[index]??null
  const orphan=run.samples.length%2===1?run.samples.at(-1):null
  return {settings,run,frames,counts,all,worst,selected,orphan}
}

export function burstCompare(config,drive,meter,input=BURST_DEFAULT,options={}){
  const primary=burstRun(config,drive,meter,input,options)
  const other=burstRun(config,drive,meter,{...input,order:input.order==='AB'?'BA':'AB'},options)
  return {primary,other}
}

export const BURST_CASES=Object.freeze({
  ramp:{drive:'ramp'},reverse:{drive:'ramp',order:'BA'},step:{},rescue:{longError:1,index:0},
  return:{order:'BA',voltagePct:90,dampingMilli:0,areaPct:10,biasPct:5},
  partial:{drive:'ramp',phase:31},alone:{voltagePct:0,biasPct:100,areaPct:100}
})

export function burstCase(name){
  if(typeof name!=='string'||!Object.hasOwn(BURST_CASES,name))throw new RangeError('Unknown burst example')
  const {drive='step',voltagePct=DEFAULTS.voltagePct,dampingMilli=DEFAULTS.dampingMilli,
    biasPct=METER_DEFAULT.biasPct,areaPct=METER_DEFAULT.areaPct,...clock}=BURST_CASES[name]
  return {config:{...DEFAULTS,voltagePct,dampingMilli},drive,
    meter:meterSettings({...METER_DEFAULT,biasPct,areaPct}),burst:burstSettings({...BURST_DEFAULT,...clock})}
}

export function burstCsv(comparison,allOffsets=false){
  const head='order,drive,voltage_pct,damping_milli,rise_cycles,gap_um,frequency_kHz,spring_Npm,drive_area_um2,sense_area_pct,bias_pct,phase,index,tick_A,tick_B,end_us,u_A,u_B,motion_nm,raw_A,raw_B,code_A,code_B,clamped_A,clamped_B,at_end_A,at_end_B,offset_A,offset_B,first,second,status,tail,lo_q16,hi_q16,coverage,error_nm,probe_fJ'
  const lines=[head]
  for(const {settings,run,frames} of [comparison.primary,comparison.other]){
    const d=run.device,nm=d.gapUm*1000
    for(const {index,a,b,us,deltaU,atEnd,decision,offsets,supplied} of frames){
      const common=[settings.order,run.drive,d.voltagePct,d.dampingMilli,d.riseCycles,d.gapUm,
        d.frequencyKHz,d.springNpm,d.areaUm2,run.settings.areaPct,run.settings.biasPct,settings.phase,
        index,a.tick,b.tick,us,a.u,b.u,deltaU*nm,a.raw,b.raw,a.code,b.code,a.stationary,b.stationary,
        ...(atEnd??[null,null])]
      for(const r of allOffsets?offsets:[decision])
        lines.push([...common,r.shortError,r.longError,r.first,r.second,r.status,+r.tail,
          r.status?null:r.lo,r.status?null:r.hi,r.state,r.error===null?null:r.error*nm,
          supplied*d.energyPJ*1000].join(','))
    }
  }
  return lines.join('\n')+'\n'
}


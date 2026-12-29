import {STOP,device} from './lab.mjs'
import {CUT_RATE} from './cutoff.mjs'
import {PHASES} from './readout.mjs'
import {SHUNT_PCT} from './discharge.mjs'

export const METER_CHOICES=Object.freeze({
  senseTicks:Object.freeze([1,2,4,8,16,32]),
  holdRatio:Object.freeze([0.25,0.5,1,2,4,8,16]),
  parasiticPct:SHUNT_PCT,
  areaPct:Object.freeze([10,25,50,100]),
  biasPct:Object.freeze([5,10,20,30,40,60,80,100])
})
export const METER_DEFAULT=Object.freeze({
  trackTicks:8,senseTicks:4,holdRatio:4,parasiticPct:25,areaPct:25,biasPct:20,
  positionMilli:300,code:null
})

export function meterSettings(input){
  const keys=Object.keys(METER_DEFAULT)
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==keys.length||
    keys.some(k=>!Object.hasOwn(input,k)))throw new TypeError('Incomplete meter settings')
  const {trackTicks,positionMilli,code}=input
  if(!Number.isInteger(trackTicks)||trackTicks<1||trackTicks>=PHASES||
     !Number.isInteger(positionMilli)||positionMilli<0||positionMilli>STOP*1000||
     (code!==null&&(!Number.isInteger(code)||code<0||code>8191)))throw new RangeError('Invalid meter control')
  for(const [field,choices] of Object.entries(METER_CHOICES))
    if(!choices.includes(input[field]))throw new RangeError('Invalid meter '+field)
  return Object.fromEntries(keys.map(k=>[k,input[k]]))
}

export function meterCode(raw){
  if(!Number.isFinite(raw))throw new RangeError('Invalid meter voltage')
  return Math.min(8191,Math.max(0,Math.floor(raw+0.5)))
}

// A grounded, fixed-position sense electrode charges through a resistor.
// The hold capacitor starts empty. Voltage is normalized by the sense source.
export function meterCurve(input){
  const {trackTicks,senseTicks,holdRatio:h,parasiticPct}=meterSettings(input)
  const p=parasiticPct/100,a=trackTicks/senseTicks
  const cap=u=>1/(1-u)+p
  const transfer=c=>-Math.expm1(-a/c)*c/(c+h)
  const zero=transfer(cap(0))
  function slopeFactor(c){
    const z=a/c
    return h*(Math.expm1(z)-z)-a
  }
  function rawAt(u){
    if(!Number.isFinite(u)||u<0||u>STOP)throw new RangeError('Position outside meter stroke')
    return 1024*transfer(cap(u))/zero
  }
  function gainAt(u){
    rawAt(u)
    const c=cap(u)
    return 1024*Math.exp(-a/c)*slopeFactor(c)/(zero*((c+h)*(1-u))**2)
  }
  // The derivative changes sign at most once since a/c falls with u.
  let left=0,right=STOP
  if(slopeFactor(cap(0))<=0)right=0
  else if(slopeFactor(cap(STOP))>=0)left=STOP
  else for(let i=0;i<56;i++){
    const u=(left+right)/2
    if(slopeFactor(cap(u))>0)left=u
    else right=u
  }
  const peak=(left+right)/2,top=rawAt(peak),end=rawAt(STOP)
  const maxCode=meterCode(top),endCode=meterCode(end),minCode=Math.min(1024,endCode)
  const firstShared=Math.max(1024,endCode)
  const sharedCount=Math.max(0,maxCode-firstShared)
  const spans=[]
  if(peak>0)spans.push([0,peak])
  if(peak<STOP)spans.push([STOP,peak])
  function inverse(code){
    if(!Number.isInteger(code)||code<0||code>8191)throw new RangeError('Invalid meter code')
    const lo=code===0?-Infinity:code-0.5,hi=code===8191?Infinity:code+0.5
    const cells=[],roots=[]
    for(const [base,apex] of spans){
      const bottom=rawAt(base)
      if(top<lo||bottom>=hi)continue
      // Search in order of increasing voltage on both sides of the peak.
      function at(y){
        if(y===top)return apex
        if(y===bottom)return base
        let l=base,r=apex
        for(let i=0;i<56;i++){
          const mid=(l+r)/2
          if(rawAt(mid)<y)l=mid
          else r=mid
        }
        return (l+r)/2
      }
      const start=bottom>=lo?base:at(lo),closed=top<hi,stop=closed?apex:at(hi)
      cells.push(base<apex?
        {left:start,right:stop,leftClosed:true,rightClosed:closed}:
        {left:stop,right:start,leftClosed:closed,rightClosed:true})
      if(bottom<=code&&code<=top){
        const u=at(code)
        if(roots.at(-1)!==u)roots.push(u)
      }
    }
    if(cells.length===2&&cells[0].rightClosed&&cells[1].leftClosed){
      cells[0].right=cells[1].right
      cells[0].rightClosed=cells[1].rightClosed
      cells.pop()
    }
    return {code,cells,roots}
  }
  return {zero,peak,top,end,minCode,maxCode,sharedCount,sharedMin:sharedCount?firstShared:null,
    count:maxCode-minCode+1,rawAt,gainAt,inverse}
}

// Units here are fF, V, ns, MΩ, fC and fJ.
export function meterStudy(config,input){
  const d=device(config),settings=meterSettings(input),curve=meterCurve(settings)
  const {trackTicks,senseTicks,holdRatio,parasiticPct,areaPct,biasPct,positionMilli,code}=settings
  const u=positionMilli/1000,cs=d.c0fF*areaPct/100,p=parasiticPct/100
  const c=cs*(1/(1-u)+p),h=cs*holdRatio
  const bias=d.vpi*biasPct/100,tickNs=d.periodUs*1000/CUT_RATE
  const trackNs=tickNs*trackTicks,resistance=senseTicks*tickNs/cs
  const fraction=-Math.expm1(-trackNs/(resistance*c))
  const before=bias*fraction,charge=c*before,after=charge/(c+h)
  const source=charge*bias,stored=charge*before/2,reset=charge*after/2
  const raw=curve.rawAt(u),actual=meterCode(raw)
  return {settings,curve,u,cs,c,h,bias,trackNs,resistance,before,charge,after,
    source,charging:source-stored,sharing:stored-reset,reset,
    raw,gain:curve.gainAt(u),actual,selected:curve.inverse(code??actual)}
}

export function meterSweepCsv(config,input){
  const {settings,curve,bias}=meterStudy(config,input),d=device(config)
  const lines=['track_ticks,sense_ticks,hold_ratio,parasitic_pct,area_pct,bias_pct,gap_um,area_um2,spring_Npm,frequency_kHz,u,x_um,hold_V,raw,code,gain_per_u,interval_count']
  const {trackTicks,senseTicks,holdRatio,parasiticPct,areaPct,biasPct}=settings
  const common=[trackTicks,senseTicks,holdRatio,parasiticPct,areaPct,biasPct,d.gapUm,d.areaUm2,d.springNpm,d.frequencyKHz]
  const counts=new Map()
  for(let i=0;i<=STOP*1000;i++){
    const u=i/1000,raw=curve.rawAt(u),code=meterCode(raw)
    if(!counts.has(code))counts.set(code,curve.inverse(code).cells.length)
    lines.push([...common,u,(u*d.gapUm).toFixed(5),(bias*raw*curve.zero/1024).toPrecision(10),
      raw.toFixed(7),code,curve.gainAt(u).toFixed(7),counts.get(code)].join(','))
  }
  return lines.join('\n')+'\n'
}

export function meterBinsCsv(input){
  const settings=meterSettings(input),curve=meterCurve(settings)
  const {trackTicks,senseTicks,holdRatio,parasiticPct}=settings
  const lines=['track_ticks,sense_ticks,hold_ratio,parasitic_pct,code,interval,lower_u,upper_u,lower_included,upper_included']
  for(let code=curve.minCode;code<=curve.maxCode;code++){
    for(const [i,cell] of curve.inverse(code).cells.entries())
      lines.push([trackTicks,senseTicks,holdRatio,parasiticPct,code,i+1,cell.left.toFixed(10),
        cell.right.toFixed(10),+cell.leftClosed,+cell.rightClosed].join(','))
  }
  return lines.join('\n')+'\n'
}

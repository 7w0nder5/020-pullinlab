import {STOP,device,SAMPLE_RATE} from './lab.mjs'
import {PHASES} from './readout.mjs'
import {meterSettings,meterCurve,meterCode} from './meter.mjs'

export const DUAL_DEFAULT=Object.freeze({firstTicks:2,secondTicks:8,tolerance:1,budget:32,
  firstOffset:0,secondOffset:0,focus:'sample'})
export const DUAL_LIMITS=Object.freeze([0,1,2])
export const DUAL_PLANS=Object.freeze(Array.from({length:PHASES-1},(_,i)=>[i+1,0]).concat(
  Array.from({length:PHASES/2-1},(_,i)=>Array.from({length:PHASES-3-2*i},(_,j)=>[1+i,1+i+j])).flat()
).map(([firstTicks,secondTicks],id)=>Object.freeze({id,firstTicks,secondTicks,ticks:firstTicks+secondTicks+(secondTicks?2:1)})))

export function dualSettings(input){
  const keys=Object.keys(DUAL_DEFAULT)
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==keys.length||
     keys.some(k=>!Object.hasOwn(input,k)))throw new TypeError('Invalid dual reading settings')
  const {firstTicks,secondTicks,tolerance,budget,firstOffset,secondOffset,focus}=input
  const plan=DUAL_PLANS.find(p=>p.firstTicks===firstTicks&&p.secondTicks===secondTicks)
  if(!plan||!Number.isInteger(budget)||budget<plan.ticks||budget>PHASES||
      !DUAL_LIMITS.includes(tolerance)||!['sample','worst'].includes(focus)||
      ![firstOffset,secondOffset].every(v=>Number.isInteger(v)&&Math.abs(v)<=tolerance)||
      (!secondTicks&&secondOffset!==0))throw new RangeError('Invalid dual reading plan')
  return {firstTicks,secondTicks,tolerance,budget,firstOffset,secondOffset,focus}
}

function dualIntersection(a,b){
  const left=Math.max(a.left,b.left),right=Math.min(a.right,b.right)
  const leftClosed=(left!==a.left||a.leftClosed)&&(left!==b.left||b.leftClosed)
  const rightClosed=(right!==a.right||a.rightClosed)&&(right!==b.right||b.rightClosed)
  if(left>right||(left===right&&!(leftClosed&&rightClosed)))return null
  return {left,right,leftClosed,rightClosed}
}

// Sorted cells are exact inverses of individual codes. A consecutive range
// of codes has at most one interval per monotone branch.
export function dualPulse(meter,ticks){
  const settings=meterSettings({...meterSettings(meter),trackTicks:ticks})
  const curve=meterCurve(settings)
  const {peak,minCode,maxCode}=curve,endCode=meterCode(curve.end)
  const bins=[],cells=[]
  for(let code=minCode;code<=maxCode;code++){
    const group=curve.inverse(code).cells
    bins.push(group)
    for(const cell of group)cells.push({...cell,code})
  }
  cells.sort((a,b)=>a.left-b.left)
  function band(code,radius){
    if(!Number.isInteger(code)||code<0||code>8191||!Number.isInteger(radius)||radius<0||radius>4)
      throw new RangeError('Invalid code band')
    const lo=Math.max(minCode,code-radius),hi=Math.min(maxCode,code+radius)
    if(lo>hi)return []
    const a=bins[lo-minCode],b=bins[hi-minCode],ranges=[]
    if(peak>0&&hi>=1024){
      ranges.push({left:lo<=1024?0:a[0].left,leftClosed:true,
        right:hi===maxCode?peak:b[0].right,rightClosed:hi===maxCode})
    }
    if(peak<STOP&&hi>=endCode){
      const right=lo<=endCode?STOP:a.at(-1).right
      if(hi===maxCode&&ranges.length)ranges[0].right=right
      else ranges.push({left:hi===maxCode?peak:b.at(-1).left,leftClosed:hi===maxCode,
        right,rightClosed:true})
    }
    return ranges
  }
  const cache=new Map()
  function reach(radius){
    if(!cache.has(radius))cache.set(radius,cells.map(s=>band(s.code,radius)))
    return cache.get(radius)
  }
  const c=1/(1-STOP)+settings.parasiticPct/100
  const charge=-c*Math.expm1(-ticks/(settings.senseTicks*c))
  return {ticks,curve,cells,band,reach,charge}
}

function dualRangeEnd(a,b){
  if(!b)return a.at(-1).right
  let last=-1
  for(const x of a)for(const y of b){
    const left=Math.max(x.left,y.left),right=Math.min(x.right,y.right)
    if(right>last&&(right>left||right===left&&dualIntersection(x,y)))last=right
  }
  return last
}

// For each possible true code pair on the left, an indistinguishable
// position can differ by at most twice the per-reading error in each code.
// Select the furthest right end of this joint preimage.
function dualScore(plan,a,b,tolerance){
  const aa=a.reach(2*tolerance),bb=b?.reach(2*tolerance)
  let left=0,right=0,diameter=-1,first=0,second=null,regions=0
  let i=0,j=0
  while(i<a.cells.length&&(!b||j<b.cells.length)){
    const x=a.cells[i],y=b?.cells[j]
    const low=y?Math.max(x.left,y.left):x.left
    const high=y?Math.min(x.right,y.right):x.right
    if(low<high||low===high&&dualIntersection(x,y)){
      const top=dualRangeEnd(aa[i],bb?.[j])
      regions++
      if(top-low>diameter){
        left=low
        right=top
        diameter=right-left
        first=x.code
        second=y?.code??null
      }
    }
    if(!y){i++;continue}
    // At a shared threshold with different ownership, keep the closed
    // predecessor for the next intersection (a possible singleton).
    if(x.right<y.right||x.right===y.right&&!x.rightClosed&&y.rightClosed)i++
    else if(y.right<x.right||x.right===y.right&&x.rightClosed&&!y.rightClosed)j++
    else {i++;j++}
  }
  return {...plan,regions,charge:a.charge+(b?.charge??0),diameter,left,right,first,second}
}

export function prepareDual(meter){
  const controls=meterSettings(meter)
  const pulses=new Map(),scores=new Map(),rankings=new Map()
  function pulse(ticks){
    if(!pulses.has(ticks))pulses.set(ticks,dualPulse(controls,ticks))
    return pulses.get(ticks)
  }
  function score(plan,tolerance){
    const key=3*plan.id+tolerance
    if(!scores.has(key))scores.set(key,dualScore(plan,pulse(plan.firstTicks),plan.secondTicks?pulse(plan.secondTicks):null,tolerance))
    return scores.get(key)
  }
  function rank(budget,tolerance){
    if(!Number.isInteger(budget)||budget<2||budget>PHASES||!DUAL_LIMITS.includes(tolerance))
      throw new RangeError('Invalid comparison budget')
    const key=3*budget+tolerance
    if(rankings.has(key))return rankings.get(key)
    const rows=DUAL_PLANS.filter(plan=>plan.ticks<=budget).map(p=>score(p,tolerance))
    rows.sort((a,b)=>a.diameter-b.diameter||a.charge-b.charge||a.id-b.id)
    const frontier=[]
    let lowest=Infinity
    for(const row of rows)if(row.charge<lowest){
      lowest=row.charge
      frontier.push(row)
    }
    const result={rows,frontier,best:rows[0],single:rows.find(p=>!p.secondTicks),pair:rows.find(p=>p.secondTicks)??null}
    rankings.set(key,result)
    return result
  }
  function decode(firstTicks,secondTicks,tolerance,first,second){
    if(!DUAL_LIMITS.includes(tolerance)||!DUAL_PLANS.some(p=>p.firstTicks===firstTicks&&p.secondTicks===secondTicks)||
      (!secondTicks&&second!==null))throw new RangeError('Invalid pulse pair')
    const a=pulse(firstTicks).band(first,tolerance)
    if(!secondTicks)return a
    const b=pulse(secondTicks).band(second,tolerance),cells=[]
    for(const x of a)for(const y of b){
      const cell=dualIntersection(x,y)
      if(cell)cells.push(cell)
    }
    return cells.sort((x,y)=>x.left-y.left)
  }
  function inspect(input,positionMilli=controls.positionMilli){
    const s=dualSettings(input),{firstTicks:m,secondTicks:n,tolerance:e,budget}=s
    if(!Number.isInteger(positionMilli)||positionMilli<0||positionMilli>STOP*1000)
      throw new RangeError('Invalid dual position')
    const ranking=rank(budget,e),plan=ranking.rows.find(p=>p.firstTicks===m&&p.secondTicks===n)
    // Search the finite error box for one common observation that attains
    // the worst diameter. No evaluation at an open interval end is needed.
    const u=positionMilli/1000
    const actualA=meterCode(pulse(m).curve.rawAt(u))
    const actualB=n?meterCode(pulse(n).curve.rawAt(u)):null
    let first=actualA+s.firstOffset,second=n?actualB+s.secondOffset:null
    if(s.focus==='worst'){
      let found=false
      for(let i=-e;i<=e&&!found;i++)for(let j=n?-e:0;j<=(n?e:0);j++){
        const a=plan.first+i,b=n?plan.second+j:null,cells=decode(m,n,e,a,b)
        if(cells.length&&cells[0].left===plan.left&&cells.at(-1).right===plan.right){
          first=a
          second=b
          found=true
          break
        }
      }
      if(!found)throw Error('No witness for worst-case diameter')
    }
    const cells=decode(m,n,e,first,second)
    const left=cells[0].left,right=cells.at(-1).right
    return {settings:s,positionMilli,ranking,plan,actualA,actualB,first,second,cells,
      diameter:right-left,midpoint:(left+right)/2,radius:(right-left)/2}
  }
  return {pulse,rank,decode,inspect}
}

export function dualScale(config,meter){
  const d=device(config),s=meterSettings(meter)
  return {nm:1000*d.gapUm,ns:1000*d.periodUs/PHASES/SAMPLE_RATE,
    fj:d.c0fF*s.areaPct/100*(d.vpi*s.biasPct/100)**2}
}

export function dualCsv(config,meter,view){
  const scale=dualScale(config,meter)
  const lines=['sense_ticks,hold_ratio,parasitic_pct,area_pct,bias_pct,gap_um,area_um2,spring_Npm,frequency_kHz,budget,tolerance,rank,id,first_ticks,second_ticks,total_ticks,duration_ns,max_source_fJ,diameter_u,worst_span_nm,minimax_nm,regions,frontier']
  const {ranking,settings}=view
  const common=[meter.senseTicks,meter.holdRatio,meter.parasiticPct,meter.areaPct,meter.biasPct,
    config.gapUm,config.areaUm2,config.springNpm,config.frequencyKHz,settings.budget,settings.tolerance]
  for(const [k,p] of ranking.rows.entries()){
    lines.push([...common,k+1,p.id,p.firstTicks,p.secondTicks,p.ticks,(p.ticks*scale.ns).toFixed(6),
      (p.charge*scale.fj).toPrecision(10),p.diameter.toFixed(10),(p.diameter*scale.nm).toFixed(6),
      (p.diameter*scale.nm/2).toFixed(6),p.regions,+ranking.frontier.includes(p)].join(','))
  }
  return lines.join('\n')+'\n'
}

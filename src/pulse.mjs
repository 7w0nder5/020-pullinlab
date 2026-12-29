import {barrierQ,barrierPhysical} from './barrier.mjs'
import {robustMaterials} from './robust.mjs'

const pulseScale=1n<<112n
const pulseGrid=10n**21n
function pulseRoot(n){
  if(n<0n)throw Error('Invalid square root')
  if(n<2n)return n
  let x=1n<<BigInt(Math.ceil(n.toString(2).length/2))
  while(true){
    const y=(x+n/x)>>1n
    if(y>=x)return x
    x=y
  }
}
// floor the initial (1+x/N), then round down after each square.
// Return the numerator of a lower bound with denominator 2^112.
function pulseExpLower(n,d){
  const total=d*(1n<<56n)+n
  if(d<=0n||total<=0n)throw Error('Invalid exponential argument')
  let z=(total<<56n)/d
  for(let j=0;j<56;j++)z=(z*z)>>112n
  return z
}
function pulseHalf(P,upper=false){
  const root=pulseRoot(P.n*pulseGrid**2n/P.d)
  const a=upper?root:root+1n
  const z=pulseExpLower(upper?-a:a,2n*pulseGrid)
  const n=upper?pulseScale-z:z-pulseScale
  const d=(pulseScale+z)*a
  return P.times(2n*d).over(d-4n*n*pulseGrid)
}
export function pulseBracket(ref,pct,slope){
  if(!Number.isInteger(pct)||pct<1||pct>79||!Number.isInteger(slope)||slope<4000000||slope>4800000)
    throw Error('Invalid mechanical tangent')
  const {p,gamma,perMv}=barrierPhysical(ref)
  const A=barrierQ(pct,100),x=barrierQ(slope,1000000),g=gamma.times(A.square())
  const P=p.plus(g.times(x)),h=barrierQ(1,10000)
  if(P.n*h.d<=h.n*P.d)throw Error('Positive tension required for the secant bounds')
  const lo=pulseHalf(P),hi=pulseHalf(P,true)
  const left=pulseHalf(P.plus(h)).minus(hi).times(20000)
  const right=hi.minus(pulseHalf(P.minus(h))).times(20000)
  if(hi.minus(lo).n<0n||right.minus(left).n<0n)throw Error('Reversed mechanical enclosure')
  const a=left.minus(x).square(),b=right.minus(x).square()
  const err=a.n*b.d>=b.n*a.d?a:b
  const scale=A.square().times(1000000).over(perMv)
  const base=scale.times(p.times(2).plus(96).plus(g.times(4)))
  const lower=scale.times(lo.minus(g.times(x.square()).over(4)))
  const upper=scale.times(hi.plus(g.times(err.minus(x.square())).over(4)))
  if(base.n<=0n||base.n*lower.d>lower.n*base.d||lower.n*upper.d>upper.n*lower.d)
    throw Error('Invalid mechanical enclosure')
  const values=[slope,Number(base.n/base.d),Number(lower.n/lower.d),Number((upper.n+upper.d-1n)/upper.d)]
  if(!values.every(Number.isSafeInteger))throw Error('Mechanical integer out of range')
  return values
}

// width is a count of 1/1024 R Cg0. null means every nonnegative width.
// c0 and ca share a denominator. Keep all voltage decisions integral.
export function pulseBudget(pct,shuntPct,width){
  if(!Number.isInteger(pct)||pct<1||pct>79||!Number.isInteger(shuntPct)||shuntPct<0||shuntPct>200||
    width!==null&&(!Number.isInteger(width)||width<0||width>8192))throw Error('Invalid pulse budget')
  const d=100n*BigInt(100-pct)
  const c0=BigInt(100+shuntPct)*BigInt(100-pct),ca=c0+100n*BigInt(pct)
  const e=width===null?0n:pulseExpLower(-BigInt(width)*d,1024n*ca)
  const w=pulseScale-e
  const low=ca*w<=c0*pulseScale
  const n=low?ca*w*w*(ca-c0):(ca-c0)*pulseScale**2n-ca*e*e
  const den=low?d*c0*pulseScale**2n:d*pulseScale**2n
  if(n<0n||n*d>(ca-c0)*den)throw Error('Invalid stored energy bound')
  return {n,den,low,charge:Number(ca*w)/Number(d*pulseScale),
    ca:Number(ca)/Number(d),c0:Number(c0)/Number(d),factor:Number(n)/Number(den)}
}
export function pulseLimit(energy,budget){
  if(!Number.isSafeInteger(energy)||energy<=0)throw Error('Invalid barrier energy')
  if(budget.n===0n)return null
  return Number(pulseRoot((BigInt(energy)*budget.den-1n)/(budget.n*1000000n)))
}
export function pulsePass(energy,budget,mv){
  if(!Number.isInteger(mv)||mv<0||mv>24000||!Number.isSafeInteger(energy)||energy<=0)
    throw Error('Invalid pulse comparison')
  return BigInt(mv)**2n*1000000n*budget.n<BigInt(energy)*budget.den
}
export function pulseLast(energy,pct,shuntPct,mv){
  const ok=width=>pulsePass(energy,pulseBudget(pct,shuntPct,width),mv)
  if(ok(null))return null
  if(ok(8192))return 8192
  let a=0,b=8192
  while(b-a>1){
    const mid=(a+b)>>1
    if(ok(mid))a=mid
    else b=mid
  }
  return a
}

export const PULSE_DEFAULT=Object.freeze({model:'stretch',lengthUm:240,pct:67,shuntPct:25,width:1024,mv:14761})
export const PULSE_EXAMPLES=Object.freeze({
  edge:PULSE_DEFAULT,
  next:{...PULSE_DEFAULT,mv:14762},
  delay:{...PULSE_DEFAULT,mv:12000,width:1311},
  noShunt:{...PULSE_DEFAULT,shuntPct:0},
  long:{...PULSE_DEFAULT,mv:6283,width:8192},
  thin:{...PULSE_DEFAULT,lengthUm:300,mv:12000,pct:79},
  stress:{...PULSE_DEFAULT,model:'stress',mv:10000,pct:50,width:1556}
})
export function pulseSettings(s){
  if(!s||typeof s!=='object'||Array.isArray(s)||Object.keys(s).length!==6||
    !Object.keys(PULSE_DEFAULT).every(k=>Object.hasOwn(s,k)))throw new TypeError('Invalid pulse keys')
  const {model,lengthUm,pct,shuntPct,width,mv}=s
  if(!['stress','stretch'].includes(model)||!Number.isInteger(lengthUm)||lengthUm<220||lengthUm>300||lengthUm%10||
     !Number.isInteger(mv)||mv<0||mv>24000||!Number.isInteger(width))throw new RangeError('Invalid pulse experiment')
  pulseBudget(pct,shuntPct,width)
  return {model,lengthUm,pct,shuntPct,width,mv}
}
function pulsePair(row,slot){
  const energy=Math.min(...row.map(r=>r[slot]))
  return {energy,limiting:row.flatMap((r,i)=>r[slot]===energy?[i]:[])}
}
export function pulsePoint(row,pct,shuntPct,width,mv){
  if(row.length!==10||row.some(r=>r.length!==4||!r.every(Number.isSafeInteger)||r[1]<=0||
      r[1]>r[2]||r[2]>r[3]||r[3]-r[2]>2))throw Error('Incomplete mechanical enclosure')
  const budget=pulseBudget(pct,shuntPct,width)
  const test=slot=>{
    const pair=pulsePair(row,slot)
    return {...pair,limit:pulseLimit(pair.energy,budget),proved:pulsePass(pair.energy,budget,mv)}
  }
  return {pct,budget,base:test(1),joint:test(2)}
}
export function pulseStudy(refit,families,setup=PULSE_DEFAULT){
  const settings=pulseSettings(setup)
  const {model,lengthUm,pct,shuntPct,width,mv}=settings
  const f=families.find(r=>r.model===model&&r.lengthUm===lengthUm)
  if(!f||f.rows.length!==79)throw Error('Missing pulse family')
  const materials=robustMaterials(refit,model,lengthUm).fits.slice(0,10)
  const row=f.rows[pct-1]
  const points=f.rows.map((r,i)=>pulsePoint(r,i+1,shuntPct,width,mv))
  const chosen=points[pct-1]
  const checked=materials.map((ref,i)=>{
    const values=pulseBracket(ref,pct,row[i][0])
    if(!values.every((v,k)=>v===row[i][k]))throw Error('Mechanical certificate mismatch')
    return {ref,values,limit:pulseLimit(values[2],chosen.budget)}
  })
  const {energy}=chosen.joint
  const last=pulseLast(energy,pct,shuntPct,mv)
  const baseLast=pulseLast(chosen.base.energy,pct,shuntPct,mv)
  const forever=pulseLimit(energy,pulseBudget(pct,shuntPct,null))
  const tight=points.find(r=>r.joint.proved)?.pct??null
  return {settings,chosen,checked,last,baseLast,forever,tight,points}
}
export function pulseSchedule(study){
  const {settings:{pct,shuntPct,width,mv},chosen:{base,joint},last}=study
  const widths=new Set([width,...Array.from({length:129},(_,k)=>64*k)])
  if(last!==null){widths.add(last);if(last<8192)widths.add(last+1)}
  return [...widths].sort((a,b)=>a-b).map(w=>{
    const b=pulseBudget(pct,shuntPct,w)
    return {width:w,charge:b.charge,low:b.low,factor:b.factor,base:pulseLimit(base.energy,b),
      joint:pulseLimit(joint.energy,b),proved:pulsePass(joint.energy,b,mv)}
  })
}
export function pulseCsv(study){
  const {settings:{model,lengthUm,shuntPct,width,mv},points}=study
  const lines=['model,length_um,shunt_pct,width_1024,step_mv,bound_pct,charge_bound,energy_factor,separate_mv,joint_mv,paired_fit_ids,pass']
  for(const {pct,budget:b,base,joint} of points)lines.push([model,lengthUm,shuntPct,width,mv,pct,b.charge,b.factor,
    base.limit,joint.limit,joint.limiting.join('|'),Number(joint.proved)].join(','))
  return lines.join('\n')+'\n'
}
export function pulseTimingCsv(study){
  const {settings:{model,lengthUm,shuntPct,pct,mv}}=study
  const lines=['model,length_um,shunt_pct,bound_pct,step_mv,width_1024,charge_bound,early_branch,energy_factor,separate_mv,joint_mv,pass']
  for(const r of pulseSchedule(study))lines.push([model,lengthUm,shuntPct,pct,mv,r.width,r.charge,
    Number(r.low),r.factor,r.base,r.joint,Number(r.proved)].join(','))
  return lines.join('\n')+'\n'
}
export function pulseRecord(study){
  const {settings,chosen:{joint,budget},checked,last}=study
  const factor=barrierQ(budget.n,budget.den)
  return JSON.stringify({format:'PullInLab-pulse/1',settings,brackets:checked.map(x=>x.values),
    factor:[String(factor.n),String(factor.d)],limit:joint.limit,proved:joint.proved,
    limiting:joint.limiting,last},null,2)+'\n'
}

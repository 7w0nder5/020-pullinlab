// Barrier tests use integer cross-products throughout. Floating-point
// approximations are for presentation only, after the decision.
class BarrierFraction{
  constructor(n,d=1){
    n=BigInt(n)
    d=BigInt(d)
    if(d<=0n)throw Error('Nonpositive denominator')
    let a=n<0n?-n:n,b=d
    while(b!==0n){const t=a%b;a=b;b=t}
    this.n=n/a
    this.d=d/a
  }
  plus(b){
    b=barrierQ(b)
    return new BarrierFraction(this.n*b.d+this.d*b.n,this.d*b.d)
  }
  minus(b){return this.plus(barrierQ(b).times(-1))}
  times(b){
    b=barrierQ(b)
    return new BarrierFraction(this.n*b.n,this.d*b.d)
  }
  over(b){
    b=barrierQ(b)
    return new BarrierFraction(this.n*b.d,this.d*b.n)
  }
  square(){return this.times(this)}
  number(){return Number(this.n)/Number(this.d)}
  exact(){return this.n+'/'+this.d}
}
export const barrierQ=(n,d=1)=>n instanceof BarrierFraction?n:new BarrierFraction(n,d)
const barrierScale=10n**12n
function barrierDecimal(x){
  if(!Number.isFinite(x)||x<=0||!/^\d+(\.\d+)?$/.test(String(x)))throw Error('Invalid material decimal')
  const [a,b='']=String(x).split('.')
  return barrierQ(BigInt(a+b),10n**BigInt(b.length))
}
function barrierSqrtUp(q){
  if(q.n<0n)throw Error('Negative square')
  const top=q.n*barrierScale**2n
  let lo=0n,hi=barrierScale
  while(hi*hi*q.d<top)hi*=2n
  while(lo<hi){
    const mid=(lo+hi)/2n
    if(mid*mid*q.d<top)lo=mid+1n
    else hi=mid
  }
  return barrierQ(hi,barrierScale)
}
const barrierSeries=new Map()
function barrierIntegral(pct){
  if(!barrierSeries.has(pct)){
    let n=2n*barrierScale,d=1n,sum=0n
    for(let i=0n;i<48n;i++){
      sum+=n/(d*(2n*i+1n)*(2n*i+3n))
      n*=BigInt(pct)
      d*=100n
    }
    barrierSeries.set(pct,barrierQ(sum,barrierScale))
  }
  return barrierSeries.get(pct)
}

export function barrierPhysical(ref){
  const E=barrierDecimal(ref.youngGpa),sigma=barrierDecimal(ref.stressMpa)
  const length=barrierQ(ref.lengthUm),h=barrierQ(530),g=barrierQ(1930)
  // Material units GPa and MPa, length in µm and gap/thickness in nm.
  // k per mV² includes ε₀ = 8.8541878128 × 10⁻¹² and all SI conversions.
  const p=sigma.times(12000).times(length.square()).over(E.times(h.square()))
  const gamma=ref.model==='stretch'?g.over(h).square().times(6):barrierQ(0)
  const perMv=barrierQ(88541878128n,10000000).times(6).times(length.square().square())
    .over(E.times(h.square().times(h)).times(g.square().times(g)))
  return {p,gamma,perMv}
}

function barrierWeights(physical,pct,values){
  if(!Number.isInteger(pct)||pct<1||pct>79||!Array.isArray(values)||values.length!==5||
    !values.every(x=>Number.isSafeInteger(x)&&x>=0)||values[2]===0||values[2]>500000||values[3]<4000000)
    throw Error('Invalid barrier multipliers')
  const {p,gamma,perMv}=physical
  const [c,d,l,s0]=values.slice(0,4).map(x=>barrierQ(x,1000000))
  const A=barrierQ(pct,100),j=barrierIntegral(pct),ga=gamma.times(A.square())
  const m=l.times(2).over(3),n=l.times(2).over(5)
  const C=l.square().times(l).times(2).over(9).times(
    l.square().over(144).plus(c.times(l).over(16)).plus(c.square().over(7)))
  const upper=barrierSqrtUp(C.times(192))
  const e=p.times(2).plus(96).plus(ga.times(s0.times(2).minus(s0.square().over(4))))
  const factor=barrierQ(1).minus(c.times(j).times(4)).plus(c.square().times(4))
    .plus(d.times(2).times(upper.minus(m))).plus(n.times(d.square()))
  const curvature=d.times(upper)
  const slope=p.plus(ga.times(s0)).over(2)
  const loadUnit=perMv.over(A.times(barrierQ(1).minus(A)))
  if(e.n<=0n||factor.n<=0n)throw Error('Degenerate barrier')
  return {c,d,l,s0,j,C,upper,e,factor,curvature,slope,loadUnit}
}

function barrierDecision(w,mv){
  if(!Number.isInteger(mv)||mv<0||mv>40000)throw Error('Invalid step voltage')
  const L=w.loadUnit.times(BigInt(mv)**2n)
  const margins=[barrierQ(96).minus(L.times(w.curvature)),
    w.slope.minus(L.times(w.c.square())),w.e.minus(L.times(w.factor))]
  const checks=margins.map((x,i)=>i===2?x.n>0n:x.n>=0n)
  return {L,margins,checks,proved:checks.every(Boolean)}
}

export function barrierCheck(ref,pct,weights,mv){
  const w=barrierWeights(barrierPhysical(ref),pct,weights)
  const result=barrierDecision(w,mv)
  const {L,margins,checks,proved}=result
  return {pct,mv,proved,checks,load:L.number(),margins:margins.map(x=>x.number()),
    exact:{...Object.fromEntries(Object.entries(w).map(([k,v])=>[k,v.exact()])),
      L:L.exact(),margins:margins.map(x=>x.exact())}}
}

export const BARRIER_DEFAULT=Object.freeze({model:'stretch',lengthUm:240,pct:68,mv:9708,ends:true})
export const BARRIER_EXAMPLES=Object.freeze({
  edge:BARRIER_DEFAULT,
  next:{...BARRIER_DEFAULT,mv:9709},
  plain:{...BARRIER_DEFAULT,ends:false,pct:67,mv:9274},
  tight:{...BARRIER_DEFAULT,pct:58,mv:9500},
  low:{...BARRIER_DEFAULT,pct:34,mv:8000},
  tension:{model:'stress',lengthUm:240,pct:56,mv:9589,ends:true},
  long:{model:'stress',lengthUm:300,pct:57,mv:7217,ends:true}
})
export function barrierSettings(s){
  if(!s||typeof s!=='object'||Array.isArray(s)||Object.keys(s).length!==5||
    !Object.keys(BARRIER_DEFAULT).every(k=>Object.hasOwn(s,k)))throw new TypeError('Invalid barrier fields')
  const {model,lengthUm,pct,mv,ends}=s
  if(!['stress','stretch'].includes(model)||!Number.isInteger(lengthUm)||lengthUm<220||lengthUm>300||
    lengthUm%10||!Number.isInteger(pct)||pct<1||pct>79||!Number.isInteger(mv)||mv<0||mv>12000||
    typeof ends!=='boolean')throw new RangeError('Invalid energy barrier')
  return {model,lengthUm,pct,mv,ends}
}

export function barrierFamily(inputs,records,model,lengthUm){
  const match=r=>r.model===model&&r.lengthUm===lengthUm
  const ref=inputs.find(match),entry=records.find(match)
  if(!ref||!entry||entry.points.length!==79)throw Error('Missing barrier data')
  const physical=barrierPhysical(ref)
  const curves=[0,1].map(side=>entry.points.map((pair,i)=>{
    if(pair.length!==2||pair[0][1]!==0)throw Error('Invalid endpoint comparison')
    const values=pair[side],limit=values[4]
    const w=barrierWeights(physical,i+1,values)
    if(!barrierDecision(w,limit).proved||barrierDecision(w,limit+1).proved)
      throw Error('Incorrect barrier cutoff')
    return {pct:i+1,values:values.slice(),limit}
  }))
  return {ref:{...ref},curves}
}
export function barrierStudy(family,setup=BARRIER_DEFAULT){
  const settings=barrierSettings(setup)
  const {model,lengthUm,pct,mv,ends}=settings
  const {ref,curves}=family
  if(ref.model!==model||ref.lengthUm!==lengthUm)throw Error('Wrong barrier family')
  const active=curves[Number(ends)]
  const maxima=curves.map(rows=>rows.reduce((a,b)=>a.limit>=b.limit?a:b))
  const tight=active.find(row=>row.limit>=mv)?.pct??null
  const selected=active[pct-1]
  const result=barrierCheck(ref,pct,selected.values,mv)
  return {settings,ref,curves,maxima,active,tight,selected,result}
}

export function barrierCsv(study){
  const {model,lengthUm,mv}=study.settings
  const lines=['model,length_um,step_mv,barrier_pct,end_weight,c_micro,d_micro,l_micro,s0_micro,limit_mv,excluded']
  for(const [i,rows] of study.curves.entries())for(const r of rows)
    lines.push([model,lengthUm,mv,r.pct,i,...r.values,Number(mv<=r.limit)].join(','))
  return lines.join('\n')+'\n'
}

export function barrierRecord(study){
  const {settings,ref,selected,result}=study
  return JSON.stringify({format:'PullInLab-barrier/1',settings,youngGpa:String(ref.youngGpa),
    stressMpa:String(ref.stressMpa),weights:selected.values.slice(0,4),limitMv:selected.limit,
    exact:result.exact,checks:result.checks,proved:result.proved},null,2)+'\n'
}

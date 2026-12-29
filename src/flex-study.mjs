import {flexParameters,flexBasisData,flexFold,flexAt,flexBasis} from './flex.mjs'

export const FLEX_ORDERS=Object.freeze([1,2,3,4,6,8,12])
export const FLEX_DEFAULT=Object.freeze({model:'stretch',lengthUm:240,order:6,midpointPct:null})
export function flexSettings(input){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==4||
    !Object.keys(FLEX_DEFAULT).every(k=>Object.hasOwn(input,k)))throw new TypeError('Invalid continuation settings')
  const {model,lengthUm,order,midpointPct}=input
  if(!['stress','stretch'].includes(model)||!Number.isInteger(lengthUm)||lengthUm<220||lengthUm>300||lengthUm%10||
    !FLEX_ORDERS.includes(order)||midpointPct!==null&&(!Number.isInteger(midpointPct)||midpointPct<0||midpointPct>65))
    throw new RangeError('Invalid continuation settings')
  return {model,lengthUm,order,midpointPct}
}

// Keep the full-data one-shape material fit fixed for this entire experiment.
// The direct boundary value solution is only used as a comparison.
export function flexInputs(beam,reference){
  return reference.rows.map(row=>{
    const m=beam.models.find(r=>r.model===row.model)
    const {youngGpa,stressMpa}=m.full
    return {model:row.model,lengthUm:row.lengthUm,youngGpa,stressMpa,voltage:row.voltage,u:row.u}
  })
}
export function flexStudy(inputs,settings){
  const {model,lengthUm,order}=flexSettings(settings)
  const ref=inputs.find(r=>r.model===model&&r.lengthUm===lengthUm)
  if(!ref)throw Error('Missing direct beam solution')
  const params=flexParameters(lengthUm,ref.youngGpa,ref.stressMpa,model==='stretch')
  const basis=flexBasisData(order)
  const convergence=FLEX_ORDERS.map(n=>{
    const fold=flexFold(n===order?basis:flexBasisData(n),params)
    return {order:n,fold,errorV:fold.voltage-ref.voltage}
  })
  const fold=convergence.find(r=>r.order===order).fold
  const path=Array.from({length:66},(_,i)=>flexAt(basis,params,i/100))
  const origin=Array.from({length:9},(_,i)=>flexAt(basis,params,((i+1)/100)**2))
  return {model,lengthUm,order,ref,fold,convergence,path,origin}
}
export function flexProfile(point,count=65){
  if(!Number.isInteger(count)||count<3||count>4097)throw new RangeError('Invalid beam sample count')
  return Array.from({length:count},(_,i)=>{
    const s=i/(count-1),mode=flexBasis(s,point.a.length)
    const project=(v,x)=>x.reduce((sum,xj,j)=>sum+xj*v[j],0)
    return {s,w:project(mode.shape,point.a),neutral:project(mode.shape,point.z),
      slope:project(mode.slope,point.a),curvature:project(mode.curvature,point.a)}
  })
}
export function flexCsv(study){
  const {model,lengthUm,order,ref,fold,path,origin}=study
  const lines=['model,length_um,order,young_gpa,stress_mpa,is_fold,midpoint_fraction,voltage_v,even_min,odd_min,load_derivative,load_curvature,bvp_fold_v,bvp_fold_fraction']
  for(const p of [...path,...origin,fold].sort((a,b)=>a.u-b.u))
    lines.push([model,lengthUm,order,ref.youngGpa,ref.stressMpa,Number(p===fold),p.u,p.voltage,p.even,p.odd,
      p.dLoad,p.ddLoad,ref.voltage,ref.u].map(v=>typeof v==='number'?Number(v.toFixed(11)):v).join(','))
  return lines.join('\r\n')+'\r\n'
}

// Solve on the opposite side of the fold within the displayed interval.
// Only bracketed roots are shown. The fold itself has no distinct partner.
export function flexPartner(study,point){
  const {fold,path,order,ref}=study
  if(point.u===fold.u)return null
  const before=point.u<fold.u
  // A round trip from the upper endpoint can differ by the bisection
  // tolerance. Return the endpoint itself without extending the branch.
  if(before&&Math.abs(point.voltage-path.at(-1).voltage)<=1e-11)return path.at(-1)
  if(before&&point.voltage<path.at(-1).voltage)return null
  const basis=flexBasisData(order)
  const params=flexParameters(ref.lengthUm,ref.youngGpa,ref.stressMpa,ref.model==='stretch')
  let low=before?fold:path[0],high=before?path.at(-1):fold
  for(let i=0;i<48;i++){
    const mid=(low.u+high.u)/2
    const trial=flexAt(basis,params,mid)
    if(Math.abs(trial.voltage-point.voltage)<1e-11)return trial
    if((trial.voltage>point.voltage)===before)low=trial
    else high=trial
  }
  throw Error('No matching equilibrium found')
}


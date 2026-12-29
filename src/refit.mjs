import {beamGroups} from './beam.mjs'
import {flexBasisData,flexParameters,flexFold} from './flex.mjs'
import {FLEX_ORDERS} from './flex-study.mjs'

// Profile out sqrt(E / GPa). Parameter b is the dimensionless initial
// tension at 260 µm divided by the common modal bending norm.
const REFIT_RATIO=flexParameters(260,100,1,false).beta*100
const REFIT_LIMIT=3.7
export function refitUnit(basis,model,lengthUm,b){
  if(!['stress','stretch'].includes(model)||!Number.isFinite(b)||b<0||b>REFIT_LIMIT)
    throw new RangeError('Invalid stiffness ratio')
  const parameters=flexParameters(lengthUm,1,b/REFIT_RATIO,model==='stretch')
  const {a,z,u,voltage,axial}=flexFold(basis,parameters)
  // At a simple fold, zᵀT = 0 cancels the unknown equilibrium derivative
  // when differentiating force balance with respect to b.
  let za=0,zv=0
  for(let i=0;i<a.length;i++){
    za+=z[i]*a[i]
    for(let j=0;j<a.length;j++)zv+=z[i]*basis.J[i][j]*a[j]
  }
  const derivative=.5*voltage*zv*(lengthUm/260)**2/(za+axial*zv)
  return {voltage,derivative,u}
}

function refitObjective(groups,model,basis,omit,cache){
  return b=>{
    let rows=cache.get(b)
    if(!rows){
      rows=groups.map(g=>refitUnit(basis,model,g.lengthUm,b))
      cache.set(b,rows)
    }
    let yy=0,xy=0,yd=0,xd=0
    for(let i=0;i<rows.length;i++)if(i!==omit){
      const {voltage:y,derivative:d}=rows[i],x=groups[i].mean
      yy+=y*y;xy+=x*y;yd+=y*d;xd+=x*d
    }
    const scale=xy/yy,ds=(xd-2*scale*yd)/yy
    const prediction=rows.map(r=>scale*r.voltage)
    const youngGpa=scale**2,stressMpa=b*youngGpa/REFIT_RATIO
    let sse=0,gradient=0,curvature=0,aa=0,ab=0,bb=0
    for(let i=0;i<rows.length;i++)if(i!==omit){
      const r=rows[i],res=prediction[i]-groups[i].mean
      const slope=scale*r.derivative+ds*r.voltage
      sse+=res*res
      gradient+=res*slope
      curvature+=slope*slope
      // Jacobian in fractional changes of each material parameter.
      const ja=.5*prediction[i]-scale*b*r.derivative,jb=scale*b*r.derivative
      aa+=ja*ja;ab+=ja*jb;bb+=jb*jb
    }
    const large=(aa+bb+Math.hypot(aa-bb,2*ab))/2
    const small=(aa*bb-ab*ab)/large
    const condition=small>0?Math.sqrt(large/small):null
    return {b,youngGpa,stressMpa,condition,prediction,midpoint:rows.map(r=>r.u),sse,gradient,curvature}
  }
}

function refitSolve(groups,model,basis,omit,cache){
  const evaluate=refitObjective(groups,model,basis,omit,cache)
  let low=0,high=REFIT_LIMIT
  const left=evaluate(low),right=evaluate(high)
  if(left.gradient>=0)return left
  if(right.gradient<=0)return right
  let b=1
  for(let i=0;i<55;i++){
    const fit=evaluate(b)
    if(Math.abs(fit.gradient)<1e-12||high-low<1e-11)return fit
    if(fit.gradient<0)low=b
    else high=b
    const updated=b-fit.gradient/fit.curvature
    b=updated>low&&updated<high?updated:(low+high)/2
  }
  throw Error('Material refit failed to converge')
}

export function refitStudy(data,model,order){
  if(!FLEX_ORDERS.includes(order))throw new RangeError('Invalid shape order')
  const groups=beamGroups(data)
  const basis=flexBasisData(order),cache=new Map()
  const full=refitSolve(groups,model,basis,null,cache)
  const held=groups.map((g,i)=>{
    const fit=refitSolve(groups,model,basis,i,cache)
    return {lengthUm:g.lengthUm,observed:g.mean,prediction:fit.prediction[i],u:fit.midpoint[i],
      error:fit.prediction[i]-g.mean,youngGpa:fit.youngGpa,stressMpa:fit.stressMpa,
      b:fit.b,condition:fit.condition}
  })
  const rmse=Math.sqrt(held.reduce((s,g)=>s+g.error**2,0)/held.length)
  return {model,order,full,held,rmse}
}

export const REFIT_DEFAULT=Object.freeze({model:'stretch',lengthUm:240,order:12})
export function refitSettings(input){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==3||
    !Object.keys(REFIT_DEFAULT).every(k=>Object.hasOwn(input,k)))throw new TypeError('Incomplete material model')
  const {model,order,lengthUm}=input
  if(!['stress','stretch'].includes(model)||!FLEX_ORDERS.includes(order)||!Number.isInteger(lengthUm)||
    lengthUm<220||lengthUm>300||lengthUm%10)throw new RangeError('Invalid material model')
  return {model,lengthUm,order}
}
export function refitCatalog(data){
  const studies=[]
  for(const model of ['stress','stretch'])for(const order of FLEX_ORDERS)
    studies.push(refitStudy(data,model,order))
  return studies
}
export function refitCsv(studies){
  const lines=['model,order,length_um,observed_v,held_v,error_v,held_midpoint_fraction,held_young_gpa,held_stress_mpa,held_condition,full_young_gpa,full_stress_mpa,full_condition,held_rmse_v']
  for(const s of studies)for(const r of s.held)
    lines.push([s.model,s.order,r.lengthUm,r.observed,r.prediction,r.error,r.u,r.youngGpa,r.stressMpa,r.condition,
      s.full.youngGpa,s.full.stressMpa,s.full.condition,s.rmse].map(x=>typeof x==='number'?Number(x.toFixed(8)):x).join(','))
  return lines.join('\r\n')+'\r\n'
}

// Sensitivity of voltage to fractional changes in E and stress. For the
// experimental design, evaluate all lengths even if a group was held out.
export function refitScenarios(studies){
  const result=[]
  const basis=flexBasisData(12)
  for(const model of ['stress','stretch']){
    const study=studies.find(s=>s.model===model&&s.order===12)
    for(const [index,fit] of [study.full,...study.held].entries()){
      const jacobian=study.held.map(({lengthUm})=>{
        const r=refitUnit(basis,model,lengthUm,fit.b)
        const stress=Math.sqrt(fit.youngGpa)*fit.b*r.derivative
        return [.5*Math.sqrt(fit.youngGpa)*r.voltage-stress,stress]
      })
      result.push({model,omit:index-1,jacobian})
    }
  }
  return result
}


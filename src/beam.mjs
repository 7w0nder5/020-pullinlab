import {EPSILON} from './lab.mjs'

// A symmetric clamped beam with dimensionless shape 16 s²(1-s)².
// E and stress inferred here depend on that approximation. No physical
// parameters are shared with the dynamic plate without an explicit fit.
const BEAM_BEND=1024/5,BEAM_TENSION=512/105
const BEAM_REF=260e-6
export const BEAM_MODELS=Object.freeze(['bending','membrane','power','stress','stretch'])
export const BEAM_DEFAULT=Object.freeze({lengthUm:240,model:'stress'})

export function beamSettings(value){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==2||
     !Object.hasOwn(value,'lengthUm')||!Object.hasOwn(value,'model')||
     !BEAM_MODELS.includes(value.model)||!Number.isInteger(value.lengthUm)||
     value.lengthUm<220||value.lengthUm>300||value.lengthUm%10)throw new RangeError('Invalid beam selection')
  return {lengthUm:value.lengthUm,model:value.model}
}

export function beamGroups(input){
  if(input?.format!=='PullInLab/beam/1'||!Array.isArray(input.groups)||input.groups.length!==9)
    throw new TypeError('Expected nine measured beam lengths')
  const {widthNm,gapNm,thicknessNm}=input.measurement
  if(widthNm!==5000||gapNm!==1930||thicknessNm!==530)throw new RangeError('Unexpected test key geometry')
  return Array.from(input.groups,(g,i)=>{
    if(g.lengthUm!==220+10*i||!Array.isArray(g.centivolts)||g.centivolts.length!==5||
       ![...g.centivolts,g.reportedMeanCv,g.reportedStdCv].every(x=>Number.isInteger(x)&&x>0&&x<=4000))
      throw new TypeError('Invalid pull-in readings at group '+i)
    const volts=g.centivolts.map(n=>n/100)
    const mean=g.centivolts.reduce((s,v)=>s+v,0)/500
    const variance=volts.reduce((s,v)=>s+(v-mean)**2,0)/5
    return {lengthUm:g.lengthUm,volts,mean,sd:Math.sqrt(variance),
      reportedMean:g.reportedMeanCv/100,reportedSd:g.reportedStdCv/100}
  })
}

// Simpson quadrature on half the beam. z=0 at the midpoint, 1 at the clamp.
function beamQuadrature(segments){
  if(!Number.isInteger(segments)||segments<4||segments>4096||segments%2)throw new RangeError('Invalid quadrature order')
  const phi=new Float64Array(segments),weight=new Float64Array(segments)
  for(let i=0;i<segments;i++){
    phi[i]=(1-(i/segments)**2)**2
    weight[i]=(i===0?1:i%2?4:2)*phi[i]/(3*segments)
  }
  return {phi,weight}
}

function beamIntegrals(quad,u){
  let f=0,df=0,ddf=0
  const {phi,weight}=quad
  for(let i=0;i<phi.length;i++){
    const inv=1/(1-u*phi[i]),term=weight[i]*inv*inv,m=phi[i]*inv
    f+=term
    df+=term*m
    ddf+=term*m*m
  }
  return {f,df:2*df,ddf:6*ddf}
}

// With linear restoring force normalized to unity and cubic term a,
// the stable branch ends where d[(u+a u³)/F(u)]/du vanishes.
export function beamFold(a,quad=beamQuadrature(128)){
  if(!Number.isFinite(a)||a<0||a>10)throw new RangeError('Cubic term outside tested domain')
  let low=0,high=.9,u=.4
  for(let i=0;i<60;i++){
    const {f,df,ddf}=beamIntegrals(quad,u)
    const v=u*(1+a*u*u),dv=1+3*a*u*u
    const residual=dv*f-v*df
    if(Math.abs(residual)<1e-13||high-low<1e-14)return {u,factor:v/f,residual}
    if(residual>0)low=u
    else high=u
    const next=u-residual/(6*a*u*f-v*ddf)
    u=next>low&&next<high?next:(low+high)/2
  }
  throw Error('Unresolved beam fold')
}

// Profile the voltage scale analytically at every trial shape. mix is
// the fraction of linear stiffness from tension at 260 micrometers.
// This bounded parametrization includes both limiting power laws.
function beamObjective(groups,model,omit,segments){
  const quad=beamQuadrature(segments)
  const plain=beamFold(0,quad)
  const gap=1.93e-6,h=.53e-6
  const bending=2*gap**3*h**3*BEAM_BEND/(12*EPSILON*BEAM_REF**4)
  const tension=2*gap**3*h*BEAM_TENSION/(EPSILON*BEAM_REF**2)
  const ratio=6*(gap/h)**2*BEAM_TENSION**2/BEAM_BEND
  return function evaluate(value){
    const mix=model==='power'?null:value
    const shape=[],fold=[]
    for(const group of groups){
      const s=group.lengthUm/260
      if(model==='power'){
        shape.push(s**(-value))
        fold.push(null)
      }else{
        const linear=1-mix+mix*s*s
        const point=model==='stretch'?beamFold(ratio*(1-mix)/linear,quad):plain
        shape.push(Math.sqrt(linear*point.factor)/(s*s))
        fold.push(point.u)
      }
    }
    let yy=0,xy=0
    for(let i=0;i<groups.length;i++)if(i!==omit){
      yy+=shape[i]*shape[i]
      xy+=shape[i]*groups[i].mean
    }
    const scale=xy/yy
    const prediction=shape.map(x=>scale*x)
    const sse=groups.reduce((sum,g,i)=>i===omit?sum:sum+(g.mean-prediction[i])**2,0)
    const youngGpa=mix===null?null:scale**2*(1-mix)/bending/1e9
    const stressMpa=mix===null?null:scale**2*mix/tension/1e6
    return {model,omit,mix,exponent:model==='power'?value:null,scale,youngGpa,stressMpa,fold,prediction,sse}
  }
}
function beamMinimize(evaluate,high){
  let low=0
  const ratio=(Math.sqrt(5)-1)/2
  let c=high*(1-ratio),d=high*ratio
  let fc=evaluate(c),fd=evaluate(d)
  const bounds=[evaluate(low),evaluate(high)]
  for(let i=0;i<48;i++){
    if(fc.sse<fd.sse){
      high=d;d=c;fd=fc
      c=high-ratio*(high-low);fc=evaluate(c)
    }else{
      low=c;c=d;fc=fd
      d=low+ratio*(high-low);fd=evaluate(d)
    }
  }
  return [...bounds,fc,fd].reduce((best,row)=>row.sse<best.sse?row:best)
}

export function fitBeam(groups,model,omit=null,segments=128){
  if(!BEAM_MODELS.includes(model)||!Array.isArray(groups)||groups.length!==9||
     groups.some((g,i)=>g.lengthUm!==220+10*i||!Number.isFinite(g.mean)||g.mean<=0)||
     (omit!==null&&(!Number.isInteger(omit)||omit<0||omit>=groups.length)))
    throw new RangeError('Invalid beam fit')
  const evaluate=beamObjective(groups,model,omit,segments)
  if(model==='bending'||model==='membrane')return evaluate(Number(model==='membrane'))
  return beamMinimize(evaluate,model==='power'?4:1)
}

export function beamStudy(input,segments=128){
  const groups=beamGroups(input)
  const models=BEAM_MODELS.map(model=>{
    const full=fitBeam(groups,model,null,segments)
    const held=groups.map((g,i)=>{
      const fit=fitBeam(groups,model,i,segments)
      const prediction=fit.prediction[i]
      return {lengthUm:g.lengthUm,prediction,observed:g.mean,error:prediction-g.mean,
        midGapFraction:fit.fold[i],youngGpa:fit.youngGpa,stressMpa:fit.stressMpa,exponent:fit.exponent}
    })
    const rmse=Math.sqrt(held.reduce((sum,g)=>sum+g.error**2,0)/held.length)
    const mae=held.reduce((sum,g)=>sum+Math.abs(g.error),0)/held.length
    const worst=held.reduce((a,b)=>Math.abs(a.error)>=Math.abs(b.error)?a:b)
    return {model,full,held,rmse,mae,worstUm:worst.lengthUm}
  })
  return {groups,models}
}

export function beamCsv(study){
  const rows=['model,held_length_um,observed_v,predicted_v,error_v,fold_fraction,young_gpa,stress_mpa,exponent']
  for(const {model,held} of study.models)for(const r of held){
    rows.push([model,r.lengthUm,r.observed,r.prediction,r.error,r.midGapFraction,r.youngGpa,r.stressMpa,r.exponent]
      .map(x=>typeof x==='number'?Number(x.toFixed(9)):x).join(','))
  }
  return rows.join('\r\n')+'\r\n'
}


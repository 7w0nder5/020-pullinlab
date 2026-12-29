import {EPSILON} from './lab.mjs'

// Integrate shifted Legendre polynomials twice. Curvature modes of degree
// >= 2 are orthogonal to 1 and s, giving zero end deflections and slopes.
// Scale each mode to ∫ψ″² ds = 1024/5. Mode zero then equals 16s²(1-s)².
const FLEX_H=1024/5
const FLEX_G=1.93e-6,FLEX_T=.53e-6
const flexDot=(a,b)=>a.reduce((sum,x,i)=>sum+x*b[i],0)
const flexVector=n=>new Float64Array(n)
const flexMatrix=n=>Array.from({length:n},()=>flexVector(n))
function flexOrder(n){
  if(!Number.isInteger(n)||n<1||n>16)throw new RangeError('Invalid beam basis size')
}
export function flexBasis(s,n,odd=false){
  flexOrder(n)
  if(!Number.isFinite(s)||s<0||s>1||typeof odd!=='boolean')throw new RangeError('Invalid beam coordinate')
  const x=2*s-1
  const p=flexVector(2*n+4)
  p[0]=1
  p[1]=x
  for(let k=2;k<p.length;k++)p[k]=((2*k-1)*x*p[k-1]-(k-1)*p[k-2])/k
  const integral=k=>(p[k+1]-p[k-1])/(2*(2*k+1))
  const shape=flexVector(n),slope=flexVector(n),curvature=flexVector(n)
  for(let i=0;i<n;i++){
    const k=2*i+2+Number(odd)
    const c=Math.sqrt((2*k+1)*FLEX_H)
    shape[i]=c*(integral(k+1)-integral(k-1))/(2*(2*k+1))
    slope[i]=c*integral(k)
    curvature[i]=c*p[k]
  }
  return {shape,slope,curvature}
}

// Half-domain Gauss rule, mapped to [0,1/2] with both halves included.
function flexGauss(m){
  const nodes=[]
  for(let i=0;i<m;i++){
    let x=Math.cos(Math.PI*(i+.75)/(m+.5))
    for(let j=0;j<20;j++){
      let p=1,q=x
      for(let k=2;k<=m;k++)[p,q]=[q,((2*k-1)*x*q-(k-1)*p)/k]
      const d=m*(p-x*q)/(1-x*x)
      if(Math.abs(q/d)<2e-16){
        nodes.push({s:(1-x)/4,weight:1/((1-x*x)*d*d)})
        break
      }
      x-=q/d
    }
  }
  if(nodes.length!==m)throw Error('Gauss quadrature failed')
  return nodes
}

function flexOuter(matrix,a,weight){
  for(let i=0;i<a.length;i++){
    const v=weight*a[i],row=matrix[i]
    for(let j=0;j<a.length;j++)row[j]+=v*a[j]
  }
}
function flexMul(matrix,a){
  return Float64Array.from(matrix,r=>flexDot(r,a))
}
function flexSolve(matrix,rhs){
  const n=rhs.length
  const m=matrix.map((r,i)=>Float64Array.of(...r,rhs[i]))
  for(let k=0;k<n;k++){
    let pivot=k
    for(let i=k+1;i<n;i++)if(Math.abs(m[i][k])>Math.abs(m[pivot][k]))pivot=i
    ;[m[pivot],m[k]]=[m[k],m[pivot]]
    const row=m[k]
    if(!(Math.abs(row[k])>1e-14))throw Error('Singular displacement-controlled tangent')
    for(let i=k+1;i<n;i++){
      const f=m[i][k]/row[k]
      for(let j=k+1;j<=n;j++)m[i][j]-=f*row[j]
    }
  }
  const result=flexVector(n)
  for(let i=n-1;i>=0;i--){
    let sum=m[i][n]
    for(let j=i+1;j<n;j++)sum-=m[i][j]*result[j]
    result[i]=sum/m[i][i]
  }
  return result
}
export function flexBasisData(n,m=40){
  flexOrder(n)
  if(!Number.isInteger(m)||m<2*n+4||m>128)throw new RangeError('Invalid beam quadrature size')
  const J=flexMatrix(n),oddJ=flexMatrix(n)
  const nodes=flexGauss(m).map(({s,weight})=>{
    const even=flexBasis(s,n),odd=flexBasis(s,n,true)
    flexOuter(J,even.slope,weight)
    flexOuter(oddJ,odd.slope,weight)
    return {s,weight,shape:even.shape,odd:odd.shape}
  })
  return {n,J,oddJ,nodes,center:flexBasis(.5,n).shape}
}

function flexEvaluate(basis,beta,gamma,a,load){
  const {n,J,nodes,center}=basis
  const v=flexMul(J,a),axial=beta+gamma*flexDot(a,v)
  const force=flexVector(n),tangent=flexMatrix(n)
  for(let i=0;i<n;i++){
    tangent[i][i]=1
    for(let j=0;j<n;j++)tangent[i][j]+=axial*J[i][j]
  }
  flexOuter(tangent,v,2*gamma)
  for(const {shape,weight} of nodes){
    const gap=1-flexDot(a,shape)
    if(!(gap>0))throw Error('Beam reached the electrode')
    const w=weight/(gap*gap)
    for(let i=0;i<n;i++)force[i]+=w*shape[i]
    flexOuter(tangent,shape,-2*load*w/gap)
  }
  const residual=a.map((x,i)=>x+axial*v[i]-load*force[i])
  const system=tangent.map((r,i)=>Float64Array.of(...r,-force[i]))
  system.push(Float64Array.of(...center,0))
  return {system,force,residual,axial,tangent,v}
}
// Prescribe the midpoint deflection u. Continue through a voltage fold
// without inverting the singular fixed-voltage tangent.
function flexState(basis,beta,gamma,u,seed){
  const {n,center,J,nodes}=basis
  const a=seed?seed.a.slice():flexVector(n)
  a[0]+=u-flexDot(a,center)
  let load=seed?seed.load:u*(1+(beta+gamma*J[0][0]*u*u)*J[0][0])
  for(let iter=0;iter<25;iter++){
    const state=flexEvaluate(basis,beta,gamma,a,load)
    const {system,residual,v}=state
    const du=u-flexDot(a,center)
    const err=Math.hypot(...residual,du)
    if(err<5e-13){
      const unit=flexVector(n+1)
      unit[n]=1
      const first=flexSolve(system,unit)
      const z=first.slice(0,n),dLoad=first[n]
      const jz=flexMul(J,z),vz=flexDot(v,z),zjz=flexDot(z,jz)
      const second=flexVector(n+1)
      for(let i=0;i<n;i++)second[i]=-gamma*(4*vz*jz[i]+2*zjz*v[i])
      for(const {shape,weight} of nodes){
        const inv=1/(1-flexDot(a,shape))
        const slope=flexDot(z,shape)*inv
        const w=weight*inv*inv*(6*load*slope*slope+4*dLoad*slope)
        for(let i=0;i<n;i++)second[i]+=w*shape[i]
      }
      const ddLoad=flexSolve(system,second)[n]
      return {...state,u,a,load,dLoad,ddLoad,z,err}
    }
    const delta=flexSolve(system,Float64Array.of(...residual.map(x=>-x),du))
    for(let i=0;i<n;i++)a[i]+=delta[i]
    load+=delta[n]
  }
  throw Error('Beam equilibrium failed to converge')
}

// Minimum eigenvalue of the Rayleigh quotient in unit bending energy.
// All modes have identical bending norm, so ordinary symmetric Jacobi
// rotations suffice. Odd modes can destabilize without midpoint motion.
function flexLowest(input){
  const m=input.map(r=>r.slice()),n=m.length
  for(let sweep=0;sweep<40;sweep++){
    let changed=false
    for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){
      if(Math.abs(m[i][j])<1e-14)continue
      changed=true
      const tau=(m[j][j]-m[i][i])/(2*m[i][j])
      const t=(tau>=0?1:-1)/(Math.abs(tau)+Math.hypot(1,tau))
      const c=1/Math.hypot(1,t),s=t*c
      m[i][i]-=t*m[i][j]
      m[j][j]+=t*m[i][j]
      m[i][j]=m[j][i]=0
      for(let k=0;k<n;k++)if(k!==i&&k!==j){
        const x=m[k][i],y=m[k][j]
        m[k][i]=m[i][k]=c*x-s*y
        m[k][j]=m[j][k]=s*x+c*y
      }
    }
    if(!changed)return Math.min(...m.map((r,i)=>r[i]))
  }
  throw Error('Beam stability check failed to converge')
}
function flexMargins(basis,state){
  const odd=basis.oddJ.map((r,i)=>r.map((v,j)=>Number(i===j)+state.axial*v))
  for(const {weight,shape,odd:mode} of basis.nodes){
    const gap=1-flexDot(state.a,shape)
    flexOuter(odd,mode,-2*state.load*weight/gap**3)
  }
  return {even:flexLowest(state.tangent),odd:flexLowest(odd)}
}

export function flexParameters(lengthUm,youngGpa,stressMpa,stretch){
  if(!Number.isFinite(lengthUm)||lengthUm<220||lengthUm>300||
     !Number.isFinite(youngGpa)||youngGpa<=0||!Number.isFinite(stressMpa)||stressMpa<0||
     typeof stretch!=='boolean')throw new RangeError('Invalid beam parameters')
  const L=lengthUm*1e-6,E=youngGpa*1e9
  const beta=12*stressMpa*1e6*L**2/(E*FLEX_T**2*FLEX_H)
  const gamma=stretch?6*(FLEX_G/FLEX_T)**2/FLEX_H:0
  const volts=Math.sqrt(FLEX_H*E*FLEX_T**3*FLEX_G**3/(6*EPSILON*L**4))
  if(!Number.isFinite(volts)||!(volts>0)||!(beta<=5))throw new RangeError('Beam parameters outside the solver domain')
  return {beta,gamma,volts}
}
function flexOutput(basis,params,state){
  const {u,load,dLoad,ddLoad,err,a,z,axial}=state
  return {u,voltage:params.volts*Math.sqrt(load),load,dLoad,ddLoad,err,axial,
    a:Array.from(a),z:Array.from(z),...flexMargins(basis,state)}
}
export function flexAt(basis,params,u){
  if(!Number.isFinite(u)||u<0||u>.7)throw new RangeError('Midpoint outside the continuation domain')
  return flexOutput(basis,params,flexState(basis,params.beta,params.gamma,u))
}
export function flexFold(basis,params){
  const {beta,gamma}=params
  let lo=0,hi=.69,u=gamma ? .5 : .4,seed
  for(let k=0;k<32;k++){
    const state=flexState(basis,beta,gamma,u,seed)
    if(Math.abs(state.dLoad)<1e-11){
      if(!(state.load>0&&state.ddLoad<0))throw Error('Expected a strict voltage maximum')
      return flexOutput(basis,params,state)
    }
    if(state.dLoad>0)lo=u
    else hi=u
    const next=u-state.dLoad/state.ddLoad
    u=next>lo&&next<hi?next:(lo+hi)/2
    seed=state
  }
  throw Error('Could not resolve the beam voltage maximum')
}


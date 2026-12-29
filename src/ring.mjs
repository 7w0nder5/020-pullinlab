import {STOP} from './lab.mjs'
import {flexParameters,flexBasis,flexBasisData,flexFold,flexAt} from './flex.mjs'
import {spectrumModes} from './spectrum.mjs'

export const RING_PERIODS=4
export const RING_STEPS=1024
export const ringVec=n=>new Float64Array(n)
export const ringMat=n=>Array.from({length:n},()=>ringVec(n))
export function ringDot(a,b){
  let s=0
  for(let i=0;i<a.length;i++)s+=a[i]*b[i]
  return s
}
export function ringMul(a,b,r){
  for(let i=0;i<a.length;i++)r[i]=ringDot(a[i],b)
  return r
}

export function ringBasis(data,model,lengthUm,count,order=12){
  const ref=data.find(x=>x.model===model&&x.lengthUm===lengthUm)
  if(!ref||!['stress','stretch'].includes(model)||![1,2,3,4,6].includes(count)||
     ![12,16].includes(order))throw Error('Invalid beam motion basis')
  const params=flexParameters(lengthUm,ref.youngGpa,ref.stressMpa,model==='stretch')
  const basis=flexBasisData(order)
  const fold=flexFold(basis,params)
  const modes=spectrumModes(basis,params,flexAt(basis,params,0)).slice(0,count)
  const mu=Float64Array.from(modes,m=>m.mu)
  const project=shape=>Float64Array.from(modes,m=>ringDot(m.v,shape))
  const center=project(basis.center)
  const nodes=basis.nodes.map(({shape,weight})=>({p:project(shape),weight}))
  const slope=modes.map(a=>project(ringMul(basis.J,a.v,ringVec(order))))
  const profile=Array.from({length:65},(_,i)=>project(flexBasis(i/128,order).shape))
  return {model,lengthUm,count,order,fold,params,mu,nodes,slope,center,profile}
}

// Solve a small Newton correction in place. Rows can be swapped,
// so every entry of both arrays is overwritten at the next iteration.
export function ringLinear(a,b){
  for(let i=0;i<b.length;i++){
    let p=i
    for(let j=i+1;j<b.length;j++)if(Math.abs(a[j][i])>Math.abs(a[p][i]))p=j
    if(!(Math.abs(a[p][i])>1e-13))throw Error('Singular beam step')
    if(i!==p){
      const r=a[p],z=b[p]
      a[p]=a[i];a[i]=r
      b[p]=b[i];b[i]=z
    }
    for(let k=i+1;k<b.length;k++){
      const scale=a[k][i]/a[i][i]
      for(let j=i+1;j<b.length;j++)a[k][j]-=scale*a[i][j]
      b[k]-=scale*b[i]
    }
  }
  for(let k=b.length-1;k>=0;k--){
    for(let j=k+1;j<b.length;j++)b[k]-=a[k][j]*b[j]
    b[k]/=a[k][k]
  }
}

// Uniform step voltage is constant after t=0. Use the exact difference
// quotient of each potential, including the reciprocal gap at every node.
// The same average velocity enters both displacement and viscous loss.
function ringStepper(basis,load,zeta){
  const {mu,nodes,slope,count:n,params:{gamma}}=basis
  const mid=ringVec(n),end=ringVec(n),dv=ringVec(n),res=ringVec(n),jac=ringMat(n)
  const jm=ringVec(n),je=ringVec(n),oldGap=ringVec(nodes.length)
  return (state,h)=>{
    const {x,v}=state
    const oldStretch=ringDot(x,ringMul(slope,x,je))
    for(let k=0;k<nodes.length;k++)oldGap[k]=1-ringDot(nodes[k].p,x)
    for(let i=0;i<n;i++)dv[i]=0
    // Unknown dv is the change of velocity. Then x+ = x + h(v + dv/2).
    const step=h/mu[0],a=step*h/2
    for(let iteration=1;iteration<=10;iteration++){
      for(let i=0;i<n;i++){
        end[i]=x[i]+h*(v[i]+dv[i]/2)
        mid[i]=(x[i]+end[i])/2
      }
      const tension=gamma/2*(oldStretch+ringDot(end,ringMul(slope,end,je)))
      ringMul(slope,mid,jm)
      for(let i=0;i<n;i++){
        res[i]=dv[i]+2*h*zeta*(v[i]+dv[i]/2)+step*(mu[i]*mid[i]+tension*jm[i])
        for(let j=0;j<n;j++)jac[i][j]=(i===j?1+h*zeta+a*mu[i]/2:0)+
          a*(tension*slope[i][j]/2+gamma*jm[i]*je[j])
      }
      for(let k=0;k<nodes.length;k++){
        const {p,weight}=nodes[k]
        const gap=1-ringDot(p,end)
        if(!(gap>0&&oldGap[k]>0))throw Error('Nonpositive modal gap')
        const w=load*weight/(gap*oldGap[k]),grad=a*w/gap
        for(let i=0;i<n;i++){
          res[i]-=step*w*p[i]
          const u=grad*p[i]
          for(let j=0;j<n;j++)jac[i][j]-=u*p[j]
        }
      }
      let err=0
      for(let j=0;j<n;j++)err=Math.max(err,Math.abs(res[j]))
      if(err<=5e-15){
        const velocity=ringVec(n)
        let loss=state.loss
        for(let j=0;j<n;j++){
          velocity[j]=v[j]+dv[j]
          loss+=2*zeta*h*mu[0]*(v[j]+dv[j]/2)**2
        }
        return {x:end.slice(),v:velocity,loss,iteration}
      }
      ringLinear(jac,res)
      for(let j=0;j<n;j++)dv[j]-=res[j]
    }
    throw Error('Beam step failed to converge')
  }
}

export function ringReading(basis,load,state,cycles){
  const {mu,slope,params:{gamma},nodes,center}=basis
  const {x,v,loss}=state
  const kinetic=mu[0]*ringDot(v,v)/2
  const stretch=gamma/4*ringDot(x,ringMul(slope,x,ringVec(x.length)))**2
  let linear=0,extra=0
  for(let i=0;i<x.length;i++)linear+=mu[i]*x[i]*x[i]/2
  for(const {p,weight} of nodes){
    const q=ringDot(x,p)
    extra+=weight*q/(1-q)
  }
  const electrical=-load*extra
  const balance=kinetic+linear+stretch+electrical+loss
  return {cycles,u:ringDot(x,center),velocity:ringDot(v,center),cap:1+extra,kinetic,linear,stretch,electrical,loss,balance,x,v}
}

export function ringProfile(basis,row){
  return Array.from({length:129},(_,j)=>{
    const p=basis.profile[Math.min(j,128-j)]
    const q=ringDot(p,row.x)
    return {s:j/128,q,fundamental:p[0]*row.x[0],velocity:ringDot(p,row.v)}
  })
}

export function ringRun(basis,voltagePermille,dampingMilli,steps=RING_STEPS){
  if(!Number.isInteger(voltagePermille)||voltagePermille<0||voltagePermille>1100||
    !Number.isInteger(dampingMilli)||dampingMilli<0||dampingMilli>200||
    ![256,512,1024,2048,4096,8192].includes(steps))throw Error('Invalid step settings')
  const load=basis.fold.load*(voltagePermille/1000)**2,h=2*Math.PI/steps
  const update=ringStepper(basis,load,dampingMilli/1000)
  let state={x:ringVec(basis.count),v:ringVec(basis.count),loss:0}
  const rows=[ringReading(basis,load,state,0)]
  let hit=null,peak=0,error=0,iterations=0
  for(let j=1;j<=steps*RING_PERIODS;j++){
    let next=update(state,h),time=j/steps
    if(ringDot(basis.center,next.x)>=STOP){
      let lo=0,hi=1
      for(let k=0;k<40;k++){
        const f=(lo+hi)/2
        const test=update(state,h*f)
        if(ringDot(basis.center,test.x)<STOP)lo=f
        else {hi=f;next=test}
      }
      time=(j-1+hi)/steps
      hit=time
    }
    state=next
    const r=ringReading(basis,load,state,time)
    rows.push(r)
    error=Math.max(error,Math.abs(r.balance))
    iterations=Math.max(iterations,state.iteration)
    if(r.u>rows[peak].u)peak=j
    if(hit!==null)break
  }
  return {count:basis.count,voltagePermille,dampingMilli,steps,load,rows,hit,peak,error,iterations}
}

export const RING_DEFAULT=Object.freeze({model:'stretch',lengthUm:240,voltagePermille:925,dampingMilli:25,count:4,tick:null})
export const RING_EXAMPLES=Object.freeze({
  split:RING_DEFAULT,
  six:{...RING_DEFAULT,voltagePermille:924,count:6},
  four:{...RING_DEFAULT,voltagePermille:924},
  early:{...RING_DEFAULT,tick:512},
  lossless:{...RING_DEFAULT,voltagePermille:900,dampingMilli:0},
  damped:{...RING_DEFAULT,voltagePermille:1060,dampingMilli:200},
  tension:{...RING_DEFAULT,model:'stress',lengthUm:300,voltagePermille:960}
})
export function ringSettings(input){
  const keys=Object.keys(RING_DEFAULT)
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==keys.length||
    !keys.every(k=>Object.hasOwn(input,k)))throw new TypeError('Invalid transient fields')
  const {model,lengthUm,voltagePermille,dampingMilli,count,tick}=input
  if(!['stretch','stress'].includes(model)||!Number.isInteger(lengthUm)||lengthUm<220||lengthUm>300||lengthUm%10||
    !Number.isInteger(voltagePermille)||voltagePermille<0||voltagePermille>1100||
    !Number.isInteger(dampingMilli)||dampingMilli<0||dampingMilli>200||
    ![2,3,4,6].includes(count)||!(tick===null||Number.isInteger(tick)&&tick>=0&&tick<=RING_STEPS*RING_PERIODS))
    throw new RangeError('Invalid transient settings')
  return {model,lengthUm,voltagePermille,dampingMilli,count,tick}
}

export function ringStudy(data,setup=RING_DEFAULT,cache=null){
  const settings=ringSettings(setup)
  const {model,lengthUm,count,voltagePermille,dampingMilli,tick}=settings
  const ref=data.find(r=>r.model===model&&r.lengthUm===lengthUm)
  if(!ref)throw Error('Missing beam motion material')
  const {youngGpa,stressMpa}=ref
  const reuse=cache&&cache.settings.model===model&&cache.settings.lengthUm===lengthUm&&
    cache.youngGpa===youngGpa&&cache.stressMpa===stressMpa
  const same=reuse&&cache.settings.voltagePermille===voltagePermille&&cache.settings.dampingMilli===dampingMilli
  const basis=reuse&&cache.basis.count===count?cache.basis:ringBasis(data,model,lengthUm,count,16)
  const single=reuse?cache.single:ringBasis(data,model,lengthUm,1,16)
  const one=same?cache.one:ringRun(single,voltagePermille,dampingMilli)
  const many=same&&cache.basis===basis?cache.many:ringRun(basis,voltagePermille,dampingMilli)
  const index=Math.min(tick??Infinity,many.rows.length-1)
  const current=many.rows[index]
  const shape=ringProfile(basis,current)
  return {settings,youngGpa,stressMpa,basis,single,one,many,index,current,shape}
}

export function ringCsv(study){
  const {model,lengthUm,voltagePermille,dampingMilli}=study.settings
  const points=['model,length_um,voltage_permille,damping_milli,even_modes,cycles,midpoint,velocity,capacitance,kinetic,linear,stretch,electrical,loss,balance,stop']
  for(const run of [study.one,study.many])for(const r of run.rows){
    points.push([model,lengthUm,voltagePermille,dampingMilli,run.count,r.cycles,r.u,r.velocity,r.cap,
      r.kinetic,r.linear,r.stretch,r.electrical,r.loss,r.balance,Number(run.hit===r.cycles)].join(','))
  }
  return points.join('\n')+'\n'
}
export function ringShapeCsv(study){
  const {settings:{model,lengthUm,voltagePermille,dampingMilli,count},current,shape}=study
  const rows=['model,length_um,voltage_permille,damping_milli,even_modes,cycles,s,deflection,fundamental,velocity']
  for(const r of shape)rows.push([model,lengthUm,voltagePermille,dampingMilli,count,current.cycles,r.s,r.q,r.fundamental,r.velocity].join(','))
  return rows.join('\n')+'\n'
}

export function ringReferences(records,settings){
  return records.filter(r=>r.model===settings.model&&r.lengthUm===settings.lengthUm&&
    r.dampingMilli===settings.dampingMilli&&r.voltagePermille===settings.voltagePermille)
    .map(({count,hit})=>({count,hit}))
}

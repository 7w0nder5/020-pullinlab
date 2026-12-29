import {ringBasis,ringDot,ringVec,ringMat,ringMul,ringLinear} from './ring.mjs'
import {pulseSettings,pulseStudy} from './pulse.mjs'

export const PORT_DRAINS=Object.freeze([1,2,4,8,16,32])
export const PORT_DEFAULT=Object.freeze({model:'stretch',lengthUm:300,fit:1,pct:67,mv:18000,
  width:1533,shuntPct:0,sourceDiv:8,drainDiv:2,dampingMilli:0,count:4,cursor:'cut'})
export const PORT_EXAMPLES=Object.freeze({
  late:PORT_DEFAULT,
  fast:{...PORT_DEFAULT,drainDiv:4,cursor:'peak'},
  dump:{...PORT_DEFAULT,drainDiv:32,cursor:'peak'},
  close:{...PORT_DEFAULT,lengthUm:280,fit:5,mv:21000,width:2048,shuntPct:100,sourceDiv:2,drainDiv:4,dampingMilli:100},
  early:{...PORT_DEFAULT,fit:5,mv:21000,width:2048,shuntPct:100,sourceDiv:2,drainDiv:4,dampingMilli:100,cursor:'end'},
  grazing:{...PORT_DEFAULT,mv:14431,width:2192,cursor:'end'},
  bound:{...PORT_DEFAULT,lengthUm:240,fit:3,mv:14761,width:1024,shuntPct:25,sourceDiv:4,drainDiv:8,dampingMilli:25,cursor:'peak'}
})
export function portPulse({model,lengthUm,pct,mv,shuntPct,width}){
  return pulseSettings({model,lengthUm,pct,mv,shuntPct,width})
}
export function portSettings(s){
  if(!s||typeof s!=='object'||Array.isArray(s)||Object.keys(s).length!==Object.keys(PORT_DEFAULT).length||
    !Object.keys(PORT_DEFAULT).every(k=>Object.hasOwn(s,k)))throw new TypeError('Invalid beam circuit keys')
  const {fit,sourceDiv,drainDiv,dampingMilli,count,cursor}=s
  if(!Number.isInteger(fit)||fit<0||fit>9||![2,4,8,16].includes(sourceDiv)||!PORT_DRAINS.includes(drainDiv)||
     !Number.isInteger(dampingMilli)||dampingMilli<0||dampingMilli>200||![2,4,6].includes(count)||
     !(['cut','peak','end'].includes(cursor)||Number.isInteger(cursor)&&cursor>=0&&cursor<=4096))
    throw new RangeError('Invalid beam circuit settings')
  return {...portPulse(s),fit,sourceDiv,drainDiv,dampingMilli,count,cursor}
}

// Coupled modal charge update. Terminal potentials v0 and v1 satisfy
// Δ(z²/c)=(v0+v1)Δz−v0 v1 Δc. The reciprocal-gap difference quotient
// and the average resistor voltage close the same discrete energy balance.
function portStepper(basis,load,zeta,shunt){
  const {mu,nodes,slope,count:n,params:{gamma}}=basis
  const mid=ringVec(n),end=ringVec(n),dv=ringVec(n),res=ringVec(n),jac=ringMat(n)
  const jm=ringVec(n),je=ringVec(n),oldGap=ringVec(nodes.length)
  const newGap=ringVec(nodes.length),capGrad=ringVec(n),force=ringVec(n)
  return (state,h,source,div)=>{
    const {x,v,charge,cap}=state
    const oldStretch=ringDot(x,ringMul(slope,x,je))
    for(let k=0;k<nodes.length;k++)oldGap[k]=1-ringDot(nodes[k].p,x)
    dv.fill(0)
    const step=h/mu[0],a=step*h/2,dt=h*div/(2*Math.PI),v0=charge/cap
    for(let iteration=1;iteration<=12;iteration++){
      for(let i=0;i<n;i++){
        end[i]=x[i]+h*(v[i]+dv[i]/2)
        mid[i]=(x[i]+end[i])/2
      }
      const tension=gamma/2*(oldStretch+ringDot(end,ringMul(slope,end,je)))
      ringMul(slope,mid,jm)
      let nextCap=shunt
      capGrad.fill(0)
      force.fill(0)
      for(let k=0;k<nodes.length;k++){
        const {p,weight}=nodes[k]
        const gap=1-ringDot(p,end)
        if(!(gap>0&&oldGap[k]>0))throw Error('Nonpositive port gap')
        nextCap+=weight/gap
        newGap[k]=gap
        for(let j=0;j<n;j++){
          const q=weight*p[j]/gap
          capGrad[j]+=q/gap
          force[j]+=q/oldGap[k]
        }
      }
      // Eliminate the new charge, retaining the dependence of v1 on x1.
      const denom=nextCap+dt/2,v1=(charge+dt*(source-v0/2))/denom
      const w=load*v0*v1
      for(let i=0;i<n;i++){
        res[i]=dv[i]+2*h*zeta*(v[i]+dv[i]/2)+step*(mu[i]*mid[i]+tension*jm[i]-w*force[i])
        for(let j=0;j<n;j++)jac[i][j]=(i===j?1+h*zeta+a*mu[i]/2:0)+
          a*(tension*slope[i][j]/2+gamma*jm[i]*je[j]+w*force[i]*capGrad[j]/denom)
      }
      let err=0
      for(let j=0;j<n;j++)err=Math.max(err,Math.abs(res[j]))
      if(err<=8e-15){
        const velocity=ringVec(n)
        let loss=state.loss
        for(let j=0;j<n;j++){
          velocity[j]=v[j]+dv[j]
          loss+=2*zeta*h*mu[0]*(v[j]+dv[j]/2)**2
        }
        const drop=source-(v0+v1)/2,heat=2*load*dt*drop*drop
        return {x:end.slice(),v:velocity,cap:nextCap,charge:nextCap*v1,
          work:state.work+2*load*dt*source*drop,drive:state.drive+source*heat,
          drain:state.drain+(1-source)*heat,loss,iteration}
      }
      for(let k=0;k<nodes.length;k++){
        const {p,weight}=nodes[k],gap=newGap[k]
        const g=a*w*weight/(gap*gap*oldGap[k])
        for(let i=0;i<n;i++){
          const q=g*p[i]
          for(let j=0;j<n;j++)jac[i][j]-=q*p[j]
        }
      }
      ringLinear(jac,res)
      for(let i=0;i<n;i++)dv[i]-=res[i]
    }
    throw Error('Charge step failed to converge')
  }
}

function portMeasure(basis,load,state,cycles){
  const {x,v,cap,charge,work,drive,drain,loss}=state
  const kinetic=basis.mu[0]*ringDot(v,v)/2
  const extension=basis.params.gamma/4*ringDot(x,ringMul(basis.slope,x,ringVec(x.length)))**2
  let elastic=extension
  for(let j=0;j<x.length;j++)elastic+=basis.mu[j]*x[j]*x[j]/2
  const mech=kinetic+elastic,field=load*charge**2/cap
  const balance=mech+field+drive+drain+loss-work
  return {cycles,u:ringDot(basis.center,x),velocity:ringDot(basis.center,v),cap,term:charge/cap,charge,
    kinetic,elastic,mech,field,work,drive,drain,loss,balance,x,v}
}

export function portRun(basis,s,steps=1024,stride=1){
  if(![512,1024,2048,4096,8192,16384].includes(steps)||!(stride===1||stride===steps/1024&&stride>=1))throw Error('Invalid port resolution')
  const {mv,dampingMilli,sourceDiv,drainDiv,width,shuntPct}=s
  const load=(mv/1000/basis.params.volts)**2
  const switchTime=width/(1024*sourceDiv)
  const advance=portStepper(basis,load,dampingMilli/1000,shuntPct/100)
  let state={x:ringVec(basis.count),v:ringVec(basis.count),cap:1+shuntPct/100,charge:0,
    loss:0,work:0,drive:0,drain:0,iteration:0}
  const rows=[portMeasure(basis,load,state,0)]
  let hit=null,peak=rows[0],cut=switchTime===0?rows[0]:null,error=0,iterations=0
  let now=0,nearStop=false
  function piece(end){
    const h=2*Math.PI*(end-now)
    const source=mv>0&&now<switchTime?1:0,div=source?sourceDiv:drainDiv
    const next=advance(state,h,source,div)
    let row=portMeasure(basis,load,next,end)
    function first(stop,upper=1,initial=row){
      let a=0,b=upper,point=initial
      for(let j=0;j<38;j++){
        const f=(a+b)/2
        const z=advance(state,h*f,source,div)
        const passed=stop?ringDot(basis.center,z.x)>=.8:ringDot(basis.center,z.v)<=0
        if(passed){
          b=f
          point=portMeasure(basis,load,z,now+f*(end-now))
        }else a=f
      }
      return point
    }
    if(row.u>=.8){
      row=first(true)
      hit=row.cycles
    }else if(row.velocity<=0&&ringDot(basis.center,state.v)>0){
      const turn=first(false)
      if(turn.u>=.799)nearStop=true
      if(turn.u>=.8){
        row=first(true,(turn.cycles-now)/(end-now),turn)
        hit=row.cycles
      }else if(turn.u>peak.u)peak=turn
    }
    if(row.u>peak.u)peak=row
    if(row.cycles===switchTime)cut=row
    error=Math.max(error,Math.abs(row.balance))
    iterations=Math.max(iterations,next.iteration)
    now=row.cycles
    state=next
    return row
  }
  for(let j=1;j<=steps*4;j++){
    const end=j/steps
    if(now<switchTime&&switchTime<end){
      const r=piece(switchTime)
      if(hit!==null){rows.push(r);break}
    }
    const r=piece(end)
    if(j%stride===0||hit!==null)rows.push(r)
    if(hit!==null)break
  }
  const final=rows.at(-1)
  nearStop||=hit===null?peak.u>=.799:final.velocity<.05
  return {load,steps,grid:steps/stride,rows,switchTime,cut,hit,peak,error,iterations,final,nearStop}
}

export function portRows(run){
  const rows=new Map(run.rows.map(r=>[r.cycles,r]))
  if(run.cut)rows.set(run.cut.cycles,run.cut)
  rows.set(run.peak.cycles,run.peak)
  return [...rows.values()].sort((a,b)=>a.cycles-b.cycles)
}
// Keep one common resolution through the switch across all six drains.
// The user cursor always counts nominal 1/1024-cycle samples.
export function portPaths(basis,s){
  const solve=steps=>PORT_DRAINS.map(div=>({div,...portRun(basis,{...s,drainDiv:div},steps,steps/1024)}))
  const coarse=solve(1024)
  if(!coarse.some(r=>r.nearStop))return coarse
  const medium=solve(4096)
  const fine=solve(8192)
  for(const [i,r] of fine.entries()){
    const a=coarse[i],b=medium[i]
    r.history=[a,b,r].map(p=>({steps:p.steps,hit:p.hit,peak:p.peak.u}))
    r.changed=(a.hit===null)!==(r.hit===null)
    r.unresolved=(b.hit===null)!==(r.hit===null)||
      (b.hit!==null&&Math.abs(b.hit-r.hit)>1e-4)||
      (b.hit===null&&.8-r.peak.u<2*Math.abs(r.peak.u-b.peak.u))
  }
  return fine
}
export function portStudy(refit,families,setup=PORT_DEFAULT,cache=null){
  const settings=portSettings(setup)
  const {model,lengthUm,mv,width,shuntPct,fit,count,dampingMilli,sourceDiv,drainDiv,cursor}=settings
  const proof=pulseStudy(refit,families,portPulse(settings))
  const ref=proof.checked[fit].ref
  const key=[model,lengthUm,ref.youngGpa,ref.stressMpa,fit,count,dampingMilli,sourceDiv,mv,width,shuntPct].join('/')
  let runs=cache?.key===key?cache.runs:null
  if(!runs){
    const basis=ringBasis([ref],model,lengthUm,count,16)
    runs=portPaths(basis,settings)
    if(cache)Object.assign(cache,{key,runs})
  }
  const run=runs.find(r=>r.div===drainDiv)
  const at=cursor==='cut'?run.cut??run.final:cursor==='peak'?run.peak:cursor==='end'?run.final:
    run.rows[Math.min(cursor,run.rows.length-1)]
  return {settings,proof,ref,runs,run,at}
}

function portHeader(s){
  const {model,lengthUm,fit,count,dampingMilli,mv,width,shuntPct,sourceDiv,pct}=s
  return ['model,length_um,fit,modes,damping_milli,step_mv,width_1024,shunt_pct,source_div,bound_pct,drain_div',
    [model,lengthUm,fit,count,dampingMilli,mv,width,shuntPct,sourceDiv,pct]]
}
export function portCsv({settings,run}){
  const [header,setup]=portHeader(settings)
  const lines=[header+',periods,cut,peak,end,stop,mid_gap_fraction,mid_velocity,cap_cg0,terminal_ratio,charge,kinetic,elastic,field,source_work,drive_heat,drain_heat,viscous_loss,balance']
  for(const p of portRows(run))lines.push([...setup,run.div,p.cycles,Number(p===run.cut),Number(p===run.peak),
    Number(p===run.final),Number(p.cycles===run.hit),p.u,p.velocity,p.cap,p.term,p.charge,
    p.kinetic,p.elastic,p.field,p.work,p.drive,p.drain,p.loss,p.balance].join(','))
  return lines.join('\n')+'\n'
}
export function portSweepCsv({settings,proof,runs}){
  const [header,setup]=portHeader(settings)
  const lines=[header+',scheduled_cut,actual_cut,cut_mid,cut_terminal,peak_mid,peak_time,stop_time,drain_heat,final_field,max_balance_error,bound_pass,steps_per_period,coarse_stop,medium_stop,classification_changed,unresolved']
  for(const r of runs)lines.push([...setup,r.div,r.switchTime,r.cut?.cycles,r.cut?.u,r.cut?.term,
    r.peak.u,r.peak.cycles,r.hit,r.final.drain,r.final.field,r.error,Number(proof.chosen.joint.proved),
    r.steps,r.history?r.history[0].hit:r.hit,r.history?.[1].hit,Number(!!r.changed),Number(!!r.unresolved)].join(','))
  return lines.join('\n')+'\n'
}

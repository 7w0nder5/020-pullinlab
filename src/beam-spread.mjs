import {EPSILON} from './lab.mjs'
import {beamGroups,beamFold} from './beam.mjs'

// Separate diagnostic fit in squared volts. For the linear stress model,
// V² is exactly linear in E and mean axial stress at a fixed geometry.
export function squaredBeamBasis(input){
  const groups=beamGroups(input)
  const {gapNm,thicknessNm}=input.measurement
  const g=gapNm*1e-9,h=thicknessNm*1e-9
  const k=2*g**3*beamFold(0).factor/EPSILON
  const rows=groups.map(({lengthUm})=>{
    const L=lengthUm*1e-6
    return [1e9*k*h**3*(1024/5)/(12*L**4),1e6*k*h*(512/105)/(L**2)]
  })
  let aa=0,ab=0,bb=0
  for(const [a,b] of rows){aa+=a*a;ab+=a*b;bb+=b*b}
  const det=aa*bb-ab*ab
  if(!(det>0))throw Error('Rank deficient squared-voltage design')
  const weights=rows.map(([a,b])=>[(bb*a-ab*b)/det,(aa*b-ab*a)/det])
  return {groups,rows,weights}
}

const BEAM_COMBINATIONS=5**9
export function beamRepeatId(id){
  if(!Number.isInteger(id)||id<0||id>=BEAM_COMBINATIONS)
    throw new RangeError('Invalid repeat combination')
  return id
}
export function beamCombination(basis,id){
  beamRepeatId(id)
  const indices=[],volts=[]
  let n=id,youngGpa=0,stressMpa=0
  for(let j=0;j<9;j++){
    const i=n%5
    n=Math.floor(n/5)
    const v=basis.groups[j].volts[i]
    indices.push(i)
    volts.push(v)
    youngGpa+=basis.weights[j][0]*(v*v)
    stressMpa+=basis.weights[j][1]*(v*v)
  }
  const squared=basis.rows.map(([a,b])=>a*youngGpa+b*stressMpa)
  return {id,indices,volts,youngGpa,stressMpa,squared}
}

// Keep duplicates. Choosing a different position with the same rounded
// reading is a distinct choice of observation. This is a sensitivity study,
// without a probability model for measurement errors or independence.
export function beamSpread(input){
  const basis=squaredBeamBasis(input)
  const values=basis.groups.map((g,j)=>g.volts.map(v=>basis.weights[j].map(w=>w*(v*v))))
  const young=new Float64Array(BEAM_COMBINATIONS)
  const stress=new Float64Array(BEAM_COMBINATIONS)
  let minId=0,maxId=0,stressMinId=0,stressMaxId=0
  const invalidYoung=[],invalidStress=[]
  const hist=new Uint32Array(42)
  const first=new Array(42).fill(null)
  let at=0
  function visit(j,e,s){
    if(j>=0){
      for(let i=0;i<5;i++){
        const pair=values[j][i]
        visit(j-1,e+pair[0],s+pair[1])
      }
      return
    }
    young[at]=e
    stress[at]=s
    if(e<young[minId])minId=at
    if(e>young[maxId])maxId=at
    if(s<stress[stressMinId])stressMinId=at
    if(s>stress[stressMaxId])stressMaxId=at
    if(e<0)invalidYoung.push(at)
    if(s<0)invalidStress.push(at)
    const bin=Math.min(41,Math.max(0,1+Math.floor(e/5)))
    if(first[bin]===null)first[bin]=at
    hist[bin]++
    at++
  }
  visit(8,0,0)
  const summary=column=>{
    column.sort()
    return [0,5,25,50,75,95,100].map(p=>{
      const rank=(column.length-1)*p/100
      const left=Math.floor(rank)
      return column[left]+(rank-left)*(column[Math.ceil(rank)]-column[left])
    })
  }
  return {count:at,invalidYoung,invalidStress,minId,maxId,stressMinId,stressMaxId,first,
    youngGpa:summary(young),stressMpa:summary(stress),histogram:Array.from(hist)}
}

export function beamChoice(id,group,index){
  if(![id,group,index].every(Number.isInteger)||id<0||id>=BEAM_COMBINATIONS||
     group<0||group>8||index<0||index>4)throw new RangeError('Invalid repeat choice')
  const step=5**group
  return id+step*(index-Math.floor(id/step)%5)
}

// Project onto the nonnegative cone in squared-voltage space. On an
// active face the remaining coefficient must be refitted, not clipped.
export function beamDiagnostic(basis,id){
  const row=beamCombination(basis,id)
  const y=row.volts.map(v=>v*v)
  function score(e,s){
    const residual=basis.rows.map(([a,b],i)=>a*e+b*s-y[i])
    return {youngGpa:e,stressMpa:s,residual,rmseV2:Math.hypot(...residual)/3}
  }
  const free=score(row.youngGpa,row.stressMpa)
  let bounded=free
  if(free.youngGpa<0||free.stressMpa<0){
    const edges=[0,1].map(k=>{
      let xy=0,xx=0
      for(const [i,r] of basis.rows.entries()){
        xy+=r[k]*y[i]
        xx+=r[k]*r[k]
      }
      const x=Math.max(0,xy/xx)
      return k===0?score(x,0):score(0,x)
    })
    bounded=edges[0].rmseV2<edges[1].rmseV2?edges[0]:edges[1]
  }
  let nearest=null,flips=0
  for(const [j,g] of basis.groups.entries()){
    for(const [i,v] of g.volts.entries()){
      if(i===row.indices[j])continue
      const next=beamCombination(basis,beamChoice(id,j,i))
      if((next.youngGpa<0)===(free.youngGpa<0))continue
      flips++
      const deltaCv=Math.abs(Math.round(100*v)-Math.round(100*row.volts[j]))
      if(!nearest||deltaCv<nearest.deltaCv||(deltaCv===nearest.deltaCv&&next.id<nearest.id))
        nearest={id:next.id,lengthUm:g.lengthUm,from:row.volts[j],to:v,deltaCv,youngGpa:next.youngGpa}
    }
  }
  return {id,free,bounded,flips,nearest}
}

export function beamRepeatCsv(basis,id){
  const {indices,volts,youngGpa,stressMpa,squared}=beamCombination(basis,id)
  const {free,bounded}=beamDiagnostic(basis,id)
  const lines=['id,length_um,reading_1based,voltage_v,fitted_v2,young_gpa,stress_mpa,free_residual_v2,bounded_young_gpa,bounded_stress_mpa,bounded_residual_v2']
  for(let i=0;i<9;i++)lines.push([id,basis.groups[i].lengthUm,indices[i]+1,volts[i],
    squared[i].toFixed(9),youngGpa.toFixed(9),stressMpa.toFixed(9),free.residual[i].toFixed(9),
    bounded.youngGpa.toFixed(9),bounded.stressMpa.toFixed(9),bounded.residual[i].toFixed(9)].join(','))
  return lines.join('\r\n')+'\r\n'
}


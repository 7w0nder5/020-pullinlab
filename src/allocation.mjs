// Exact integer allocation of nine measurements among the nine beam lengths.
// For a two-column Jacobian, Cauchy–Binet expresses det(J'WJ) as a sum
// of squared pair areas. This avoids cancellation for rank-one designs.
export const PLAN_DEFAULT=Object.freeze({noise:'equal',minimum:5,counts:Object.freeze([1,1,1,1,1,1,1,1,1])})
export function planSettings(input){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==3||
    !Object.keys(PLAN_DEFAULT).every(k=>Object.hasOwn(input,k)))throw new TypeError('Incomplete measurement plan')
  const {noise,minimum,counts}=input
  if(!['equal','observed'].includes(noise)||!Number.isInteger(minimum)||minimum<2||minimum>9||
    !Array.isArray(counts)||counts.length!==9||Array.from(counts).some(n=>!Number.isInteger(n)||n<0||n>9)||
    counts.reduce((a,b)=>a+b,0)!==9)throw new RangeError('Invalid measurement plan')
  return {noise,minimum,counts:[...counts]}
}
export function planTransfer(counts,from,to){
  const plan=planSettings({...PLAN_DEFAULT,counts})
  if(![from,to].every(n=>Number.isInteger(n)&&n>=0&&n<=8)||from===to||!counts[from])
    throw new RangeError('Invalid measurement transfer')
  plan.counts[from]--
  plan.counts[to]++
  return plan.counts
}

export function planWeights(scenarios,groups,noise){
  if(!['equal','observed'].includes(noise)||scenarios.length!==20||groups.length!==9)
    throw new RangeError('Invalid measurement scenarios')
  const sd=groups.map(g=>noise==='equal'?1:g.sd)
  if(sd.some(v=>!Number.isFinite(v)||v<=0))throw new RangeError('Invalid observation scale')
  const pairs=[]
  for(let i=0;i<9;i++)for(let j=0;j<i;j++){
    const areas=scenarios.map(({jacobian})=>{
      const [a,b]=jacobian[i],[c,d]=jacobian[j]
      return ((a*d-b*c)/(sd[i]*sd[j]))**2
    })
    if(areas.some(x=>!Number.isFinite(x)||x<0))throw new RangeError('Invalid sensitivities')
    pairs.push({i,j,areas})
  }
  return pairs
}
function planAreas(pairs,counts,out){
  out.fill(0)
  for(const {i,j,areas} of pairs){
    const weight=counts[i]*counts[j]
    if(weight)for(let k=0;k<out.length;k++)out[k]+=weight*areas[k]
  }
  return out
}
function planScore(det,maxima){
  let worst=Infinity,scenario=0
  for(let k=0;k<maxima.length;k++){
    const ratio=det[k]/maxima[k]
    if(ratio<worst){worst=ratio;scenario=k}
  }
  return {efficiency:Math.sqrt(worst),scenario}
}
export function planEvaluate(problem,counts){
  const valid=planSettings({...PLAN_DEFAULT,counts})
  const det=planAreas(problem.pairs,valid.counts,new Float64Array(20))
  return {...planScore(det,problem.maxima),distinct:counts.filter(Boolean).length,
    efficiencies:Array.from(det,(x,i)=>Math.sqrt(x/problem.maxima[i]))}
}
export function planSolve(scenarios,groups,noise,record=null){
  const pairs=planWeights(scenarios,groups,noise)
  const maxima=new Array(20).fill(0)
  const sizes=new Array(10).fill(0)
  const counts=new Array(9).fill(0)
  const det=new Float64Array(20)
  const frontier=new Array(8).fill(null)
  function visit(i,left,distinct,pass){
    if(i===8){
      counts[i]=left
      const size=distinct+Number(left>0)
      planAreas(pairs,counts,det)
      if(pass===1){
        sizes[size]++
        for(let k=0;k<20;k++)maxima[k]=Math.max(maxima[k],det[k])
      }else{
        const score=planScore(det,maxima)
        if(record)record(score.efficiency)
        for(let minimum=2;minimum<=size;minimum++){
          const old=frontier[minimum-2]
          if(!old||score.efficiency>old.efficiency+1e-13)
            frontier[minimum-2]={minimum,counts:counts.slice(),distinct:size,ties:1,...score}
          else if(Math.abs(score.efficiency-old.efficiency)<=1e-13)old.ties++
        }
      }
      return
    }
    for(let n=0;n<=left;n++){
      counts[i]=n
      visit(i+1,left-n,distinct+Number(n>0),pass)
    }
  }
  visit(0,9,0,1)
  if(maxima.some(x=>!(x>0)))throw Error('Missing full-rank measurement design')
  visit(0,9,0,2)
  for(const r of frontier)r.feasible=sizes.slice(r.minimum).reduce((a,b)=>a+b,0)
  return {noise,pairs,maxima,sizes,frontier}
}

export function planCsv(problem,counts){
  const rows=['noise,mode,minimum,distinct,feasible,ties,robust_efficiency,limiting_scenario,at_220,at_230,at_240,at_250,at_260,at_270,at_280,at_290,at_300']
  const actual=planEvaluate(problem,counts)
  const all=[{minimum:null,feasible:null,ties:null,counts,...actual},...problem.frontier]
  for(const r of all)rows.push([problem.noise,r.minimum===null?'custom':'optimal',r.minimum,r.distinct,r.feasible,r.ties,
    r.efficiency.toFixed(10),r.scenario,...r.counts].join(','))
  return rows.join('\r\n')+'\r\n'
}


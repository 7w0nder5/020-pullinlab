import {barrierCheck} from './barrier.mjs'

// Use exact integer cross products in the common 10^-16 material grid.
// These points are fitted pairs, not independent draws of E and stress.
function robustCoordinate(x){
  if(!Number.isFinite(x)||x<=0)throw Error('Invalid fit')
  const [whole,digits='']=String(x).split('.')
  if(digits.length>16)throw Error('Unrepresentable fit precision')
  return BigInt(whole+digits.padEnd(16,'0'))
}
export function robustHull(fits){
  const points=fits.map(({youngGpa,stressMpa},i)=>({i,x:robustCoordinate(youngGpa),y:robustCoordinate(stressMpa)}))
  points.sort((a,b)=>a.x===b.x?Number(a.y-b.y):Number(a.x-b.x))
  const edge=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)
  const half=rows=>{
    const h=[]
    for(const p of rows){
      while(h.length>=2&&edge(h.at(-2),h.at(-1),p)<=0n)h.pop()
      h.push(p)
    }
    return h.slice(0,-1).map(p=>p.i)
  }
  return [...half(points),...half(points.slice().reverse())]
}
export function robustMaterials(refit,model,lengthUm){
  const study=refit.studies.find(r=>r.model===model&&r.order===12)
  if(!study||!['stretch','stress'].includes(model)||study.held.length!==9||
    study.held.some((r,i)=>r.lengthUm!==220+i*10))throw Error('Missing matched refits')
  const fits=[study.full,...study.held].map(({youngGpa,stressMpa},id)=>({
    id,model,lengthUm,youngGpa,stressMpa,omit:id?study.held[id-1].lengthUm:null
  }))
  const minimum=k=>fits.reduce((a,b)=>a[k]<b[k]?a:b)
  const lowE=minimum('youngGpa'),lowS=minimum('stressMpa')
  const corner={id:10,model,lengthUm,youngGpa:lowE.youngGpa,stressMpa:lowS.stressMpa,omit:null}
  const hull=robustHull(fits)
  return {fits:[...fits,corner],hull,lowE:lowE.id,lowS:lowS.id}
}

export function robustFamily(refit,archive,model,lengthUm){
  const record=archive.find(r=>r.model===model&&r.lengthUm===lengthUm)
  if(!record||record.values.length!==11||record.values.some(rows=>rows.length!==79))throw Error('Missing robust limits')
  const {fits,hull,lowE,lowS}=robustMaterials(refit,model,lengthUm)
  const points=Array.from({length:79},(_,j)=>{
    const limits=record.values.map(row=>row[j][4])
    const paired=Math.min(...limits.slice(0,10))
    const limiting=limits.slice(0,10).flatMap((value,i)=>value===paired?[i]:[])
    return {pct:j+1,limits,limiting,full:limits[0],paired,corner:limits[10]}
  })
  const peaks={}
  for(const key of ['full','paired','corner'])peaks[key]=points.reduce((a,b)=>a[key]>=b[key]?a:b)
  return {model,lengthUm,fits,hull,lowE,lowS,points,peaks,weights:record.values}
}

export function robustAt(family,pct,mv){
  if(!Number.isInteger(pct)||pct<1||pct>79||!Number.isInteger(mv)||mv<0||mv>12000)
    throw Error('Invalid robust test')
  const point=family.points[pct-1]
  const witnesses=family.fits.map((ref,i)=>{
    const values=family.weights[i][pct-1]
    const result=barrierCheck(ref,pct,values,mv)
    const limit=point.limits[i]
    if(result.proved!==(mv<=limit))throw Error('Inconsistent fit limit')
    return {ref,weights:values.slice(0,4),limit,result}
  })
  return {point,witnesses,full:witnesses[0].result.proved,paired:witnesses.slice(0,10).every(r=>r.result.proved),
    corner:witnesses[10].result.proved}
}

export const ROBUST_DEFAULT=Object.freeze({model:'stretch',lengthUm:240,pct:67,mv:9957,fit:3})
export const ROBUST_EXAMPLES=Object.freeze({
  paired:ROBUST_DEFAULT,
  corner:{...ROBUST_DEFAULT,fit:10},
  next:{...ROBUST_DEFAULT,mv:9958,fit:0},
  shift:{...ROBUST_DEFAULT,pct:50,mv:9391,fit:1},
  middle:{model:'stress',lengthUm:240,pct:56,mv:9621,fit:5},
  tie:{model:'stress',lengthUm:240,pct:60,mv:9597,fit:1},
  long:{model:'stress',lengthUm:300,pct:57,mv:7185,fit:1}
})

export function robustSettings(s){
  if(!s||typeof s!=='object'||Array.isArray(s)||Object.keys(s).length!==5||
    !Object.keys(ROBUST_DEFAULT).every(k=>Object.hasOwn(s,k)))throw new TypeError('Invalid fit comparison fields')
  const {model,lengthUm,pct,mv,fit}=s
  if(!['stress','stretch'].includes(model)||!Number.isInteger(lengthUm)||lengthUm<220||lengthUm>300||
    lengthUm%10||!Number.isInteger(pct)||pct<1||pct>79||!Number.isInteger(mv)||mv<0||mv>12000||
    !Number.isInteger(fit)||fit<0||fit>10)throw new RangeError('Invalid material study')
  return {model,lengthUm,pct,mv,fit}
}
export function robustStudy(refit,archive,setup=ROBUST_DEFAULT){
  const settings=robustSettings(setup)
  const {model,lengthUm,pct,mv,fit}=settings
  const family=robustFamily(refit,archive,model,lengthUm)
  const test=robustAt(family,pct,mv)
  const selected=test.witnesses[fit]
  const tight=family.points.find(p=>p.paired>=mv)?.pct??null
  return {settings,family,test,selected,tight}
}

export function robustCsv(study){
  const {family,settings:{model,lengthUm,mv}}=study
  const lines=['model,length_um,mv,barrier_pct,full_limit_mv,paired_limit_mv,corner_limit_mv,paired_pass,corner_pass,'+
    family.fits.slice(1,10).map(r=>'omit_'+r.omit+'_mv').join(',')]
  for(const r of family.points)lines.push([model,lengthUm,mv,r.pct,r.full,r.paired,r.corner,Number(mv<=r.paired),
    Number(mv<=r.corner),...r.limits.slice(1,10)].join(','))
  return lines.join('\n')+'\n'
}
export function robustFitCsv(study){
  const {family,test,settings:{model,lengthUm,pct,mv}}=study
  const lines=['model,length_um,barrier_pct,step_mv,fit,source,omit_um,young_gpa,stress_mpa,hull_vertex,limit_mv,excluded,c_micro,d_micro,l_micro,s0_micro,bending_margin,axial_margin,potential_margin']
  for(const {ref,weights,limit,result} of test.witnesses){
    const source=ref.id===0?'full':ref.id===10?'lower_corner':'held'
    lines.push([model,lengthUm,pct,mv,ref.id,source,ref.omit,ref.youngGpa,ref.stressMpa,
      Number(family.hull.includes(ref.id)),limit,Number(result.proved),...weights,...result.exact.margins].join(','))
  }
  return lines.join('\n')+'\n'
}

import {guardEncode,guardLookup,guardKey} from '../guard/model.mjs'
import {guardPositions} from './guard.mjs'
import {FOLD_COLUMNS,foldEncode,foldLookup} from '../fold/model.mjs'

export const FOLD_TAPS=Object.freeze(FOLD_COLUMNS.flatMap((mask,i)=>
  Array.from({length:11},(_,j)=>[i,j]).filter(([,j])=>mask&(1<<j)).map(pair=>Object.freeze(pair))))
export const FOLD_DEFAULT=Object.freeze({request:935,source:935,mv:9958,flips:25,taps:32767})
export const FOLD_EXAMPLES=Object.freeze({
  triple:FOLD_DEFAULT,
  quad:{...FOLD_DEFAULT,flips:1073741849},
  cut:{...FOLD_DEFAULT,taps:32765},
  v8:{...FOLD_DEFAULT,taps:32511,flips:4232},
  five:{...FOLD_DEFAULT,flips:1207992464},
  six:{...FOLD_DEFAULT,flips:1207992465},
  other:{...FOLD_DEFAULT,source:951,flips:32771},
  one:{...FOLD_DEFAULT,mv:9957,flips:4}
})
export function foldSettings(x){
  if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==5||
    !Object.keys(FOLD_DEFAULT).every(k=>Object.hasOwn(x,k)))throw new TypeError('Invalid tag experiment keys')
  const {request,source,mv,flips,taps}=x
  if(![request,source,mv,flips,taps].every((n,j)=>Number.isInteger(n)&&n>=0&&n<=[1421,1421,12000,2147483647,32767][j]))
    throw new RangeError('Invalid tag experiment inputs')
  return {request,source,mv,flips,taps}
}
export function foldColumns(taps){
  if(!Number.isInteger(taps)||taps<0||taps>32767)throw Error('Invalid tap mask')
  const columns=new Array(14).fill(0)
  for(const [n,[i,j]] of FOLD_TAPS.entries())if(taps&(1<<n))columns[i]|=1<<j
  return columns
}
function foldWeight(word){
  let n=0
  for(;word;word&=word-1)n++
  return n
}
// Enumerate voltage differences instead of position sets. With a fixed tag
// difference this visits exactly the words consistent with both addresses.
// A weight-four word can be reached directly or by any of four triples.
export function foldSpectrum(bounds,s,columns){
  const tag=s.request^s.source,reference=bounds[s.request],base=bounds[s.source]
  const supports=[]
  let minimum=32,valid=0,falsePass=0,raised=0
  for(let delta=0;delta<16384;delta++){
    if(!tag&&!delta)continue
    const mask=columns?foldEncode(tag,delta,columns):guardEncode(tag,delta)
    const weight=foldWeight(mask)
    minimum=Math.min(minimum,weight)
    if(weight!==4)continue
    const limit=base^delta
    const allowed=limit<=12000
    const pass=allowed&&s.mv<=limit
    const overclaim=pass&&s.mv>reference
    if(allowed)valid++
    if(allowed&&limit>reference)raised++
    if(overclaim)falsePass++
    supports.push({mask,delta,limit,allowed,pass,overclaim})
  }
  return {minimum,valid,raised,falsePass,supports}
}
export function foldStudy(bounds,setup=FOLD_DEFAULT){
  const settings=foldSettings(setup)
  const {request,source,mv,flips,taps}=settings
  const columns=foldColumns(taps)
  const reference=bounds[request],beam=guardKey(request)
  const result=decoded=>({decoded,overclaim:decoded.proved&&mv>reference})
  const direct={...result(guardLookup(bounds,request,source,mv,flips)),...foldSpectrum(bounds,settings,null)}
  const mixed={...result(foldLookup(bounds,request,source,mv,flips,columns)),...foldSpectrum(bounds,settings,columns)}
  return {settings,beam,reference,columns,positions:guardPositions(flips),enabled:foldWeight(taps),direct,mixed}
}
export function foldSupportCsv(study){
  const lines=['design,request,source,step_mv,taps,paired_mv,delta,mask_4,p1,p2,p3,p4,decoded_mv,in_range,pass,false_pass']
  const {settings:{request,source,mv,taps},reference}=study
  for(const key of ['direct','mixed'])for(const r of study[key].supports)
    lines.push([key,request,source,mv,key==='direct'?0:taps,reference,r.delta,r.mask,...guardPositions(r.mask),
      r.limit,Number(r.allowed),Number(r.pass),Number(r.overclaim)].join(','))
  return lines.join('\n')+'\n'
}
export function foldFirst(study){
  const rows=study.mixed.supports
  const row=rows.find(r=>r.overclaim)??rows.find(r=>r.allowed)??rows[0]
  return row?row.mask&(row.mask-1):null
}

import {prepareEnvelope} from './envelope.mjs'

export const OBSERVER_DEFAULT=Object.freeze({id:786,edit:null,code:null,reopen:false})
export const OBSERVER_EXAMPLES=Object.freeze({
  hole:OBSERVER_DEFAULT,split:{...OBSERVER_DEFAULT,id:769},tail:{...OBSERVER_DEFAULT,id:770},
  blocked:{...OBSERVER_DEFAULT,id:777},restart:{id:777,edit:776,code:1024,reopen:true},
  reverse:{...OBSERVER_DEFAULT,id:778},ramp:{...OBSERVER_DEFAULT,id:131},
  corrupt:{id:131,edit:130,code:624,reopen:false}
})
const observerInteger=(x,last)=>Number.isInteger(x)&&x>=0&&x<=last
export function observerSettings(input){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==4||
     !Object.keys(OBSERVER_DEFAULT).every(k=>Object.hasOwn(input,k)))throw new TypeError('Invalid observer setup')
  const {id,edit,code,reopen}=input
  if(!observerInteger(id,799)||typeof reopen!=='boolean'||
    (edit===null ? code!==null||reopen : !observerInteger(edit,799)||!observerInteger(code,8191)))
    throw new RangeError('Invalid observer input')
  return {id,edit,code,reopen}
}

function observerIntersection(x,y){
  const out=[]
  for(const [a,b] of x)for(const [c,d] of y){
    const lo=Math.max(a,c),hi=Math.min(b,d)
    if(lo<=hi)out.push([lo,hi])
  }
  return out
}
function observerExpand(ranges,travel){
  const out=[]
  for(const [a,b] of ranges){
    const left=Math.max(0,a-travel),right=Math.min(800000,b+travel)
    const prior=out.at(-1)
    if(prior&&left<=prior[1])prior[1]=Math.max(prior[1],right)
    else out.push([left,right])
  }
  return out
}
const observerWidth=ranges=>ranges.reduce((s,[a,b])=>s+b-a,0)
function observeOne(engine,prior,id,code,start,reverse){
  const long=start?reverse:!prior.long,pair=!start&&!prior.pair
  const mask=(long?engine.long:engine.short).support(code)
  const travel=start?0:long?15000:1000
  const before=start?[[0,800000]]:observerExpand(prior.ranges,travel)
  const ranges=observerIntersection(before,mask)
  const status=!before.length?3:!mask.length?1:!ranges.length?2:0
  const flags=(start<<7)|(reverse<<6)|(long<<5)|(pair<<4)|((ranges.length===2)<<3)|status
  const width=observerWidth(ranges)
  return {id,code,start,reverse,long,pair,mask,travel,before,ranges,status,flags,width}
}

function observerWords(row){
  const [a=0,b=0,c=0,d=0]=row.ranges.flat()
  return [row.id,row.code,row.flags,a/100,b/100,c/100,d/100,row.width/100]
}
function observerSame(a,b){
  return a.length===b.length&&a.every((x,i)=>x===b[i])
}
export function prepareObserver(bytes){
  if(!(bytes instanceof Uint8Array)||bytes.length!==12816)throw Error('Observer stream length')
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const word=(block,j)=>view.getUint16(block*16+j*2,false)
  if(String.fromCharCode(...bytes.slice(0,8))!=='PL20O001'||![800,500,100,2].every((v,i)=>word(0,i+4)===v))
    throw Error('Observer stream header')
  const engine=prepareEnvelope(),rows=[]
  for(let id=0;id<800;id++){
    const data=Array.from({length:8},(_,i)=>word(id+1,i))
    const [,code,flags]=data,start=!!(flags&128),reverse=!!(flags&64)
    if((!id&&!start)||(reverse&&!start)||code>8191)throw Error('Observer request '+id)
    const row=observeOne(engine,rows.at(-1),id,code,start,reverse)
    if(!observerSame(data,observerWords(row)))throw Error('Observer response '+id)
    rows.push(row)
  }
  return {engine,rows}
}

// A convex hull used for just this step, keeping the actual past fixed.
// Count the readings for which the hull would create a false acceptance.
export function observerHole(engine,row){
  const {before,mask,long}=row
  const hull=before.length?[[before[0][0],before.at(-1)[1]]]:[]
  const filled=observerIntersection(hull,mask)
  const falseCodes=[]
  if(before.length>1){
    const pulse=long?engine.long:engine.short
    for(let k=long?1023:625;k<=(long?1856:1025);k++){
      const band=pulse.support(k)
      if(observerIntersection(hull,band).length&&!observerIntersection(before,band).length)falseCodes.push(k)
    }
  }
  return {hull,filled,falseCodes,extra:observerWidth(filled)-row.width,
    falseAccept:!row.ranges.length&&filled.length>0}
}

export function observerStudy(prepared,input=OBSERVER_DEFAULT){
  const settings=observerSettings(input)
  const {id,edit,code,reopen}=settings
  const {engine,rows:baseline}=prepared
  const rows=baseline.slice(),changes=[]
  if(edit!==null){
    for(let i=edit;i<800;i++){
      const base=baseline[i]
      if(i>edit&&base.start)break
      const start=base.start||(i===edit&&reopen)
      const row=observeOne(engine,rows[i-1],i,i===edit?code:base.code,start,start&&base.long)
      rows[i]=row
      if(!observerSame(observerWords(row),observerWords(base)))changes.push(i)
    }
  }
  const selected=rows[id],reference=baseline[id],hole=observerHole(engine,selected)
  return {settings,rows,selected,reference,hole,changes,wire:observerWords(reference),computed:observerWords(selected)}
}
export function observerCsv(study){
  const out=['id,code,start,long_first,pulse,second_in_pair,status,segments,low0_ppm,high0_ppm,low1_ppm,high1_ppm,width_ppm,changed,edit,override,reopen']
  const {edit,code,reopen}=study.settings
  const changes=new Set(study.changes)
  for(const r of study.rows){
    const bounds=[...r.ranges.flat(),null,null,null,null].slice(0,4)
    out.push([r.id,r.code,+r.start,+r.reverse,r.long?'B':'A',+r.pair,r.status,r.ranges.length,
      ...bounds,r.width,+changes.has(r.id),edit,code,+reopen].join(','))
  }
  return out.join('\n')+'\n'
}

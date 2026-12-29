import {guardBounds,guardAddress,guardKey,guardLookup} from '../guard/model.mjs'

const guardDemoAddress=guardAddress('stretch',240,67)
export const GUARD_DEFAULT=Object.freeze({frame:2,request:guardDemoAddress,source:guardDemoAddress,mv:9957,flips:4})
export const GUARD_EXAMPLES=Object.freeze({
  single:GUARD_DEFAULT,
  clean:{...GUARD_DEFAULT,frame:0,flips:0},
  next:{...GUARD_DEFAULT,frame:1,flips:0,mv:9958},
  double:{...GUARD_DEFAULT,frame:3,flips:5},
  address:{...GUARD_DEFAULT,frame:4,flips:0,source:guardDemoAddress+1},
  triple:{...GUARD_DEFAULT,frame:5,flips:25,mv:9958},
  missing:{...GUARD_DEFAULT,frame:6,flips:3|(1<<27)},
  spare:{...GUARD_DEFAULT,frame:7,flips:0,source:2047}
})
export function guardSettings(s){
  if(!s||typeof s!=='object'||Array.isArray(s)||Object.keys(s).length!==5||
    !Object.keys(GUARD_DEFAULT).every(k=>Object.hasOwn(s,k)))throw new TypeError('Invalid guard fields')
  const {frame,request,source,mv,flips}=s
  if(![frame,request,source,mv,flips].every((v,i)=>Number.isInteger(v)&&v>=0&&v<=[511,2047,2047,16383,2147483647][i]))
    throw new RangeError('Lookup input out of range')
  return {frame,request,source,mv,flips}
}
export function guardPositions(mask){
  const positions=[]
  for(let k=1;k<=31;k++)if(mask&(1<<(k-1)))positions.push(k)
  return positions
}
export function guardStudy(bounds,setup=GUARD_DEFAULT){
  const settings=guardSettings(setup)
  const {request,source,mv,flips}=settings
  const decoded=guardLookup(bounds,request,source,mv,flips)
  const expected=bounds[request]??null
  const known=expected!==null&&mv<=12000
  const reference=known&&mv<=expected
  const vertices=guardPositions(flips)
  const overclaim=decoded.proved&&!reference
  const changedLimit=decoded.status<2&&decoded.limit!==expected
  return {settings,beam:expected===null?null:guardKey(request),expected,reference,vertices,overclaim,
    changedLimit,known,decoded}
}
export function prepareGuard(families,bytes){
  const bounds=guardBounds(families)
  if(!(bytes instanceof Uint8Array)||bytes.length!==8208)throw Error('Invalid guard length')
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const read=offset=>view.getUint16(offset)
  if(String.fromCharCode(...bytes.slice(0,8))!=='PL20G001'||read(8)!==512||read(10)!==1422||read(12)!==31||read(14)!==1)
    throw Error('Unexpected guard header')
  const rows=[]
  for(let frame=0;frame<512;frame++){
    const p=16*(frame+1)
    const settings=guardSettings({frame,request:read(p+2),source:read(p+4),mv:read(p+6),flips:view.getUint32(p+8)})
    const study=guardStudy(bounds,settings)
    const {syndrome,odd,status,proved,limit}=study.decoded
    const flags=(syndrome<<5)|(odd<<4)|(status<<1)|Number(proved)
    if(read(p)!==frame||read(p+12)!==limit||read(p+14)!==flags)throw Error('Guard frame mismatch '+frame)
    const start=9+1923*(frame+1)
    rows.push({...study,start,stop:start+1919,bytes:Array.from(bytes.slice(p,p+16))})
  }
  return {bounds,rows}
}
export function guardTriples(bounds,request,mv,save=false){
  if(!Number.isInteger(request)||request<0||request>=1422||!Number.isInteger(mv)||mv<0||mv>12000)
    throw Error('Triples require a legal beam and step')
  const expected=bounds[request],counts=[0,0,0,0,0,0],rows=[]
  let larger=0,smaller=0,overclaims=0,underclaims=0
  for(let a=1;a<=29;a++)for(let b=a+1;b<=30;b++)for(let c=b+1;c<=31;c++){
    const mask=(1<<(a-1))|(1<<(b-1))|(1<<(c-1))
    const {syndrome,status,limit,proved}=guardLookup(bounds,request,request,mv,mask)
    counts[status]++
    if(status<2){
      if(limit>expected)larger++
      if(limit<expected)smaller++
      if(proved&&mv>expected)overclaims++
      if(!proved&&mv<=expected)underclaims++
    }
    if(save)rows.push([request,mv,a,b,c,syndrome,status,limit,Number(proved),expected,Number(mv<=expected)])
  }
  return {counts,larger,smaller,overclaims,underclaims,rows}
}
export function guardTripleCsv(bounds,request,mv){
  const {rows}=guardTriples(bounds,request,mv,true)
  return 'request,mv,a,b,c,syndrome,status,output_mv,output_pass,paired_mv,paired_pass\n'+rows.map(row=>row.join(',')).join('\n')+'\n'
}
export function guardCsv(rows){
  const lines=['frame,start_tick,last_tick,request,source,mv,flip_mask,syndrome,odd,status,output_mv,output_pass,paired_mv,paired_pass,overclaim,bytes_hex']
  for(const {settings:{frame,request,source,mv,flips},decoded:{syndrome,odd,status,limit,proved},expected,
    reference,overclaim,start,stop,bytes} of rows){
    const raw=bytes.map(v=>v.toString(16).padStart(2,'0')).join('')
    lines.push([frame,start,stop,request,source,mv,flips,syndrome,odd,status,limit,Number(proved),expected,
      Number(reference),Number(overclaim),raw].join(','))
  }
  return lines.join('\n')+'\n'
}

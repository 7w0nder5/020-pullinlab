import {guardEncode,guardDecode} from '../guard/model.mjs'

// Column i is the set of tag bits toggled by voltage bit i (LSB first).
export const FOLD_COLUMNS=Object.freeze([512,256,32,64,2,256,1024,128,8,512,1,4,6,16])
export function foldTag(value,columns=FOLD_COLUMNS){
  let result=0
  for(let k=0;k<14;k++)if(value&(1<<k))result^=columns[k]
  return result
}
export function foldEncode(tag,value,columns=FOLD_COLUMNS){
  if(!Number.isInteger(tag)||tag<0||tag>2047)throw Error('Invalid address tag')
  return guardEncode(tag^foldTag(value,columns),value)
}
export function foldDecode(received,request,mv,columns=FOLD_COLUMNS){
  const base=guardDecode(received,request,mv)
  const {value,odd}=base
  const tag=base.tag^foldTag(value,columns)
  const status=(base.status===4||base.status===2)?base.status:
    tag!==request?3:value>12000?5:odd?1:0
  return {...base,stored:base.tag,tag,status,limit:status<2?value:0,proved:status<2&&mv<=value}
}
export function foldLookup(bounds,request,source,mv,flips,columns=FOLD_COLUMNS){
  if(!Number.isInteger(source)||source<0||source>2047||
     !Number.isInteger(flips)||flips<0||flips>2147483647)throw Error('Invalid fault stimulus')
  const word=source<1422?foldEncode(source,bounds[source],columns):foldEncode(2047,0,columns)
  const received=word^flips
  return {word,received,...foldDecode(received,request,mv,columns)}
}

import {PACKED_PROFILES,packedLookup,packedReplayItem,packedPacket} from '../packed/model.mjs'

export const PACKED_DEFAULT=Object.freeze({profile:0,width:1024,mv:14761,cursor:7,frame:10})
export const PACKED_EXAMPLES=Object.freeze({
  edge:PACKED_DEFAULT,
  next:{...PACKED_DEFAULT,width:1025,cursor:10,frame:12},
  long:{...PACKED_DEFAULT,width:593,mv:23967,cursor:24},
  flat:{...PACKED_DEFAULT,width:1,mv:24000,cursor:1,frame:2},
  last:{...PACKED_DEFAULT,profile:7,width:8192,mv:6712,cursor:6,frame:468},
  reject:{...PACKED_DEFAULT,width:8193,mv:0,cursor:1,frame:22},
  trim:{...PACKED_DEFAULT,profile:2,width:519,mv:21765,cursor:15}
})
export function packedSettings(s){
  if(!s||typeof s!=='object'||Array.isArray(s)||Object.keys(s).length!==5||
    !Object.keys(PACKED_DEFAULT).every(k=>Object.hasOwn(s,k)))throw new TypeError('Invalid packed ROM keys')
  const {profile,width,mv,cursor,frame}=s
  for(const [v,max] of [[profile,7],[width,16383],[mv,32767],[cursor,26],[frame,511]])
    if(!Number.isInteger(v)||v<0||v>max)throw new RangeError('Invalid packed ROM input')
  return {profile,width,mv,cursor,frame}
}

export function packedCycles(query){
  const {base,bias,prefix,invalid,items,latency,limit,proved}=query
  const initial=invalid?0:base-bias*prefix
  const rows=[{tick:0,stage:'accept',value:null},{tick:1,stage:'descriptor',value:initial}]
  if(items.length){
    rows.push({tick:2,stage:'fetch',value:initial})
    for(const [j,item] of items.entries()){
      rows.push({tick:j+3,stage:'decode',value:item.limit,item})
    }
  }
  if(rows.at(-1).value!==limit||rows.at(-1).tick!==latency)throw Error('Packed ROM timing mismatch')
  return rows.map(r=>({...r,ready:r.tick===latency,response:r.tick===latency,
    rejected:r.tick===latency&&invalid,proved:r.tick===latency&&proved}))
}
export function packedStudy(data,setup=PACKED_DEFAULT){
  const settings=packedSettings(setup)
  const {profile,width,mv,cursor,frame}=settings
  const query=packedLookup(data,profile,width,mv,true)
  const cycles=packedCycles(query)
  const at=cycles[Math.min(cursor,query.latency)]
  const {block,depth,offset,bias,base}=query
  const start=(block%128)*64
  const slots=[]
  let value=base
  for(let k=0;k<64;k++){
    const bits=Array.from({length:depth},(_,p)=>(data.words[offset+p*4+(k>>4)]>>(k&15))&1)
    const extra=bits.reduce((n,b,j)=>n+(b<<j),0)
    value-=bias+extra
    slots.push({width:start+k+1,bits,extra,limit:value})
  }
  const sample=packedReplayItem(data,frame)
  const packet=packedPacket(data,frame)
  const active=at.item
  const reuse=active?data.blocks.flatMap((b,i)=>b.offset<=active.address&&active.address<b.offset+4*b.depth?[i]:[]):[]
  return {settings,profile:PACKED_PROFILES[profile],query,cycles,at,slots,sample,packet,reuse}
}
export function packedCsv({settings:{profile,width,mv},query:{block,prefix,base,bias,depth,offset},cycles}){
  const lines=['profile,width_1024,mv,block,prefix,base,bias,depth,offset,tick,stage,address,plane,quarter,word,size,masked,ones,accumulator,ready_after,response,invalid,pass']
  for(const {tick,stage,item:i,value,ready,response,rejected,proved} of cycles)
    lines.push([profile,width,mv,block,prefix,base,bias,depth,offset,tick,stage,i?.address,i?.plane,i?.quarter,
      i?.word,i?.size,i?.masked,i?.ones,value,+ready,+response,+rejected,+proved].join(','))
  return lines.join('\n')+'\n'
}
export function packedBlockCsv({settings:{profile},query:{block,base,bias},slots}){
  const lines=['profile,block,base,bias,width_1024,residual,plane0,plane1,plane2,plane3,plane4,plane5,limit_mv']
  for(const s of slots)lines.push([profile,block,base,bias,s.width,s.extra,...Array.from({length:6},(_,p)=>s.bits[p]??0),s.limit].join(','))
  return lines.join('\n')+'\n'
}
export function packedFrame(data,j){
  const {profile,width,mv,latency}=packedReplayItem(data,j)
  return packedSettings({profile,width,mv,cursor:latency,frame:j})
}

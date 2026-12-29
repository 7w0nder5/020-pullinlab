// Profiles use the normalized pulse duration and the joint fit bound of lab 41.
export const PACKED_PROFILES=Object.freeze([
  ['stretch',240,67,25],['stretch',240,67,0],['stretch',300,79,25],['stress',240,50,25],
  ['stretch',240,67,100],['stretch',240,67,200],['stretch',300,79,100],['stress',240,50,150]
].map(([model,lengthUm,pct,shuntPct])=>Object.freeze({model,lengthUm,pct,shuntPct})))

export function packedAddress(profile,width){
  if(!Number.isInteger(profile)||profile<0||profile>=8||!Number.isInteger(width)||width<0||width>16383)
    throw Error('Invalid ROM address')
  const index=width===0||width>8192?0:width-1
  return {block:profile*128+(index>>6),prefix:width===0||width>8192?0:1+(index&63)}
}
export function packedLookup(data,profile,width,mv,trace=false){
  const {block,prefix}=packedAddress(profile,width)
  if(!Number.isInteger(mv)||mv<0||mv>32767)throw Error('Invalid voltage word')
  const {base,bias,offset,depth}=data.blocks[block]
  const invalid=width>8192||mv>24000
  let limit=invalid?0:base-bias*prefix
  const items=[]
  const count=invalid||!prefix?0:depth*4
  for(let i=0;i<count;i++){
    const word=data.words[offset+i],plane=i>>2,quarter=i&3
    const size=Math.max(0,Math.min(16,prefix-16*quarter))
    const masked=word&((1<<size)-1)
    let ones=0
    for(let w=masked;w;w&=w-1)ones++
    limit-=ones<<plane
    if(trace)items.push({address:offset+i,word,plane,quarter,size,masked,ones,limit})
  }
  return {block,prefix,base,bias,depth,offset,limit,invalid,proved:!invalid&&mv<=limit,
    latency:count?2+count:1,items}
}
export function packedReplayItem(data,j){
  if(!Number.isInteger(j)||j<0||j>=512)throw Error('Invalid replay index')
  const profile=j>>6,k=j&63
  const anchors=[0,1,63,64,65,1024,1025,1533,2192,8191,8192,8193,16383,256,768,2048]
  const width=k<32?anchors[k>>1]:1+((k*2357+profile*1093)%8192)
  const boundary=packedLookup(data,profile,width,0).limit
  const mv=k===31?32767:boundary+(k&1)
  const r=packedLookup(data,profile,width,mv)
  return {profile,width,mv,...r}
}
export function packedPacket(data,j){
  const r=packedReplayItem(data,j)
  return [j,r.profile,r.width,r.mv,r.limit,r.block,r.latency,2*Number(r.invalid)+Number(r.proved)]
}

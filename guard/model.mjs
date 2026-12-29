// The first 30 numbered positions have their own five-bit column.
// Position 31 is overall parity and has the zero column.
export function guardAddress(model,lengthUm,pct){
  if(!['stress','stretch'].includes(model)||!Number.isInteger(lengthUm)||lengthUm<220||
     lengthUm>300||lengthUm%10||!Number.isInteger(pct)||pct<1||pct>79)throw Error('Invalid beam index')
  return ((model==='stretch'?9:0)+(lengthUm-220)/10)*79+pct-1
}
export function guardKey(addr){
  if(!Number.isInteger(addr)||addr<0||addr>=1422)throw Error('Unassigned beam address')
  return {model:addr<711?'stress':'stretch',lengthUm:220+10*(Math.floor(addr/79)%9),pct:addr%79+1}
}
export function guardBounds(families){
  const values=new Array(1422).fill(null)
  for(const {model,lengthUm,values:fits} of families){
    if(fits.length!==11||fits.some(row=>row.length!==79))throw Error('Incomplete beam grid')
    for(let k=0;k<79;k++){
      const address=guardAddress(model,lengthUm,k+1)
      if(values[address]!==null)throw Error('Duplicate beam family')
      const mv=fits.slice(0,10).map(row=>row[k][4])
      if(!mv.every(v=>Number.isInteger(v)&&v>=0&&v<=12000))throw Error('Invalid certified limit')
      values[address]=Math.min(...mv)
    }
  }
  if(values.includes(null))throw Error('Missing beam family')
  return values
}
export function guardEncode(tag,value){
  if(!Number.isInteger(tag)||tag<0||tag>2047||!Number.isInteger(value)||value<0||value>16383)
    throw Error('Invalid memory payload')
  let data=(tag<<14)|value,word=0,location=0
  for(let i=1;i<=30;i++)if((i&(i-1))!==0){
    if(data&1){word|=1<<(i-1);location^=i}
    data>>>=1
  }
  for(let k=1;k<=16;k*=2)if(location&k)word|=1<<(k-1)
  let parity=0
  for(let w=word;w;w&=w-1)parity^=1
  return word|(parity<<30)
}
export function guardDecode(received,request,mv){
  if(!Number.isInteger(received)||received<0||received>2147483647||
     !Number.isInteger(request)||request<0||request>2047||
     !Number.isInteger(mv)||mv<0||mv>16383)throw Error('Invalid lookup width')
  let syndrome=0,odd=0
  for(let i=1;i<=31;i++)if(received&(1<<(i-1))){
    if(i<31)syndrome^=i
    odd^=1
  }
  const bad=odd?syndrome===31:syndrome!==0
  const changed=odd&&!bad?(syndrome||31):0
  const repaired=changed?received^(1<<(changed-1)):received
  let data=0
  for(let i=30;i>=1;i--)if((i&(i-1))!==0)data=(data<<1)|((repaired>>(i-1))&1)
  const tag=data>>>14,value=data&16383
  const status=request>=1422||mv>12000?4:bad?2:tag!==request?3:value>12000?5:odd?1:0
  const limit=status<2?value:0
  return {syndrome,odd,changed,repaired,tag,value,status,limit,proved:status<2&&mv<=limit}
}
export function guardLookup(bounds,request,source,mv,flips){
  if(!Number.isInteger(source)||source<0||source>2047||
     !Number.isInteger(flips)||flips<0||flips>2147483647)throw Error('Invalid fault stimulus')
  const word=source<1422?guardEncode(source,bounds[source]):guardEncode(2047,0)
  const received=word^flips
  return {word,received,...guardDecode(received,request,mv)}
}

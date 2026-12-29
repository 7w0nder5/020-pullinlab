import {METER_DEFAULT} from './meter.mjs'
import {dualPulse,prepareDual} from './dual.mjs'

export const DECODER_DEFAULT=Object.freeze({first:1023,second:1026,stalls:0})
export const DECODER_FIXED=Object.freeze({firstTicks:1,secondTicks:29,tolerance:1,scale:65536})
export const DECODER_LIMITS=Object.freeze([625,1025,1023,1835])
export function decoderSettings(input){
  const keys=Object.keys(DECODER_DEFAULT)
  if(!input||typeof input!=='object'||Array.isArray(input)||keys.length!==Object.keys(input).length||
     keys.some(k=>!Object.hasOwn(input,k)))throw new TypeError('Invalid decoder fields')
  const {first,second,stalls}=input
  if(![first,second].every(k=>Number.isInteger(k)&&k>=0&&k<=8191)||
    !Number.isInteger(stalls)||stalls<0||stalls>15)throw new RangeError('Invalid decoder transaction')
  return {first,second,stalls}
}

export function decoderTable(){
  const {firstTicks,secondTicks,tolerance,scale}=DECODER_FIXED
  const a=dualPulse(METER_DEFAULT,firstTicks),b=dualPulse(METER_DEFAULT,secondTicks)
  const [amin,amax,bmin,bmax]=DECODER_LIMITS
  if(a.curve.minCode-tolerance!==amin||a.curve.maxCode+tolerance!==amax||
    b.curve.minCode-tolerance!==bmin||b.curve.maxCode+tolerance!==bmax)
    throw Error('Unexpected decoder domain')
  const cuts=[...new Set([...a.cells,...b.cells].flatMap(c=>[c.left,c.right]))].sort((l,r)=>l-r)
  if(cuts.length!==1211)throw Error('Decoder grid changed')
  const index=new Map(cuts.map((u,i)=>[u,i]))
  const word=cuts.map(u=>Math.floor(scale*u))
  function ranks(pulse,code){
    return pulse.band(code,tolerance).map(c=>[index.get(c.left),index.get(c.right)])
  }
  const first=Array.from({length:amax-amin+1},(_,i)=>ranks(a,amin+i))
  const second=Array.from({length:bmax-bmin+1},(_,i)=>ranks(b,bmin+i))
  if(first.some(r=>r.length!==1)||second.some((r,i)=>r.length!==(i+bmin===1832?2:1))||
     second[1832-bmin][1].join('/')!=='1206/1210')throw Error('Unexpected inverse topology')
  return {cuts,word,first,second}
}

export function decodeBounds(table,input){
  const settings=decoderSettings(input)
  const {first,second,stalls}=settings
  const [amin,amax,bmin,bmax]=DECODER_LIMITS
  const code=first<amin||first>amax?1:second<bmin||second>bmax?2:0
  const a=table.first[first-amin]?.[0]??null,b=table.second[second-bmin]??[]
  const fixed=[0,0]
  let status=code||3,tail=false,interval=null,roundedOnly=null
  if(!code)for(const [i,range] of b.entries()){
    const lo=Math.max(a[0],range[0]),hi=Math.min(a[1],range[1])
    const low=table.word[lo],high=table.word[hi]+1
    if(lo<hi){
      if(interval!==null)throw Error('Multiple decoder intervals')
      status=0
      tail=i===1
      interval=[lo,hi]
      fixed[0]=low
      fixed[1]=high
    }else if(low<=high)roundedOnly=[low,high]
  }
  const real=interval?.map(k=>table.cuts[k])??null
  return {settings,status,tail,a,b,interval,fixed,real,roundedOnly:status===3?roundedOnly:null,
    returnEdge:4+stalls,nextEdge:5+stalls}
}

export function decoderAudit(table=decoderTable()){
  const [amin,amax,bmin,bmax]=DECODER_LIMITS
  const reference=prepareDual(METER_DEFAULT),rows=[],falsePairs=[]
  let accepted=0,tailCount=0,widest=0,extra=0
  for(let first=amin;first<=amax;first++)for(let second=bmin;second<=bmax;second++){
    const r=decodeBounds(table,{first,second,stalls:0})
    const cells=reference.decode(1,29,1,first,second)
    if(cells.length!==(r.status===0?1:0))throw Error('Bad decoder acceptance '+first+'/'+second)
    if(r.roundedOnly)falsePairs.push([first,second])
    if(r.status)continue
    const [lo,hi]=r.fixed,[a,b]=r.real
    if(a!==cells[0].left||b!==cells[0].right||lo!==Math.floor(65536*a)||hi!==Math.ceil(65536*b))
      throw Error('Bad decoder interval '+first+'/'+second)
    if(r.tail)tailCount++
    widest=Math.max(widest,hi-lo)
    extra=Math.max(extra,(hi-lo)/65536-(b-a))
    rows.push([first,second,lo,hi])
    accepted++
  }
  return {accepted,tailCount,widest,extra,rows,falsePairs}
}

export function decoderStream(rows){
  const out=new Uint8Array(8*(1+rows.length))
  out.set([80,76,50,48,68,48,48,49])
  const view=new DataView(out.buffer)
  for(const [i,row] of rows.entries())for(const [j,value] of row.entries())
    view.setUint16(8*(i+1)+2*j,value)
  return out
}

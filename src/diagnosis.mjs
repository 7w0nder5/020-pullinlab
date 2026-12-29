import {prepareEnvelope} from './envelope.mjs'

const diagnosisFull=[[0,800000]]
function diagnosisCross(a,b){
  const result=[]
  for(const [x,y] of a)for(const [u,v] of b){
    const lo=Math.max(x,u),hi=Math.min(y,v)
    if(lo<=hi)result.push([lo,hi])
  }
  return result
}
function diagnosisReach(a,delta){
  const out=[]
  for(const [x,y] of a){
    const lo=Math.max(0,x-delta),hi=Math.min(800000,y+delta)
    const last=out.at(-1)
    if(last&&last[1]>=lo)last[1]=Math.max(last[1],hi)
    else out.push([lo,hi])
  }
  return out
}

// Consecutive closed cells have overlapping code bands. Use a sparse
// table to get the whole band of any consecutive run in constant time.
function diagnosisProjection(pulse){
  const lows=[pulse.minimum],highs=[pulse.maximum]
  const n=lows[0].length
  if(n!==8000)throw Error('Diagnosis cell size')
  for(let j=1;j<n;j++)if(lows[0][j]>highs[0][j-1]||lows[0][j-1]>highs[0][j])
    throw Error('Nonoverlapping adjacent cells')
  for(let width=2;width<=n;width*=2){
    const a=new Uint16Array(n-width+1),b=new Uint16Array(n-width+1)
    const x=lows.at(-1),y=highs.at(-1)
    for(let j=0;j<a.length;j++){
      a[j]=Math.min(x[j],x[j+width/2])
      b[j]=Math.max(y[j],y[j+width/2])
    }
    lows.push(a)
    highs.push(b)
  }
  return ranges=>{
    const result=[]
    for(const [lo,hi] of ranges){
      // Both cells incident on a shared endpoint must be included.
      const first=Math.max(0,lo/100-1),last=Math.min(n-1,hi/100)
      const d=31-Math.clz32(last-first+1),tail=last+1-(1<<d)
      const low=Math.min(lows[d][first],lows[d][tail])-1
      const high=Math.max(highs[d][first],highs[d][tail])+1
      result.push([low,high])
    }
    if(result.length<2)return result
    result.sort((a,b)=>a[0]-b[0])
    const merged=[]
    for(const [a,b] of result){
      const last=merged.at(-1)
      if(last&&a<=last[1]+1)last[1]=Math.max(last[1],b)
      else merged.push([a,b])
    }
    return merged
  }
}
export function prepareDiagnosis(orders){
  const engine=prepareEnvelope()
  const pulses={1:engine.short,29:engine.long}
  const queries={1:diagnosisProjection(engine.short),29:diagnosisProjection(engine.long)}
  const result={}
  for(const order of ['AB','BA']){
    const readings=orders[order].readings
    if(readings.length!==384)throw Error('Diagnosis run length')
    const rows=readings.map(([tick,width,code],id)=>{
      const long=(id%2===1)===(order==='AB')
      const delta=tick-(id?readings[id-1][0]:-1)
      if(!Number.isInteger(tick)||width!==(long?29:1)||delta!==width+1)throw Error('Diagnosis timing')
      const mask=pulses[width].support(code)
      return {id,tick,width,code,mask,step:delta*500,support:pulses[width].support,project:queries[width]}
    })
    result[order]=rows
  }
  return result
}

// Intersect everything strictly before and strictly after each index.
// Replacing the omitted reading means keeping its time and travel.
export function diagnosisBridges(rows,index=-1,override=diagnosisFull){
  const left=[],bridges=[],codes=[]
  let prefix=diagnosisFull,firstConflict=null
  for(let j=0;j<rows.length;j++){
    const {step,mask}=rows[j]
    const before=diagnosisReach(prefix,step)
    left.push(before)
    prefix=diagnosisCross(before,j===index?override:mask)
    if(!prefix.length)firstConflict??=j
  }
  let suffix=diagnosisFull
  for(let j=rows.length-1;j>=0;j--){
    const {step,mask,project}=rows[j]
    const bridge=diagnosisCross(left[j],suffix)
    bridges[j]=bridge
    codes[j]=project(bridge)
    suffix=diagnosisReach(diagnosisCross(suffix,j===index?override:mask),step)
  }
  if((suffix.length===0)!==(firstConflict!==null))throw Error('Unmatched diagnosis sweeps')
  return {firstConflict,bridges,codes}
}
export function diagnosisBits(code,ranges){
  let bits=0
  for(let k=0;k<13;k++){
    const v=code^(1<<k)
    for(const [a,b] of ranges)if(v>=a&&v<=b){bits|=1<<k;break}
  }
  return bits
}
const diagnosisInside=(ranges,value)=>ranges.some(([a,b])=>a<=value&&value<=b)
export function diagnosisSettings(input){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==3||
    !['order','id','code'].every(k=>Object.hasOwn(input,k)))throw new TypeError('Invalid diagnosis fields')
  const {order,id,code}=input
  if(!['AB','BA'].includes(order)||!Number.isInteger(id)||id<0||id>=384||
    !Number.isInteger(code)||code<0||code>8191)throw new RangeError('Invalid diagnosis setup')
  return {order,id,code}
}

export function diagnosisStudy(data,input){
  const settings=diagnosisSettings(input),{order,id,code}=settings
  const rows=data[order],r=rows[id]
  const {bridges,codes,firstConflict}=diagnosisBridges(rows,id,r.support(code))
  const repairs=[],bitRepairs=[]
  let total=0
  for(const [j,bands] of codes.entries()){
    if(!bands.length)continue
    const {tick,width}=rows[j]
    const observed=j===id?code:rows[j].code
    const bits=diagnosisBits(observed,bands)
    const count=bands.reduce((s,[lo,hi])=>s+hi-lo+1,0)-Number(diagnosisInside(bands,observed))
    if(!count)continue
    for(let bit=0;bit<13;bit++)if(bits&(1<<bit))
      bitRepairs.push({id:j,tick,width,observed,bit,corrected:observed^(1<<bit)})
    total+=count
    repairs.push({id:j,tick,width,observed,ranges:bridges[j],bands,bits,count})
  }
  const positions=new Set(bitRepairs.map(row=>row.id)).size
  const state=code===r.code?'clean':firstConflict===null?'silent':repairs.length>1?'multiple':'located'
  const bitState=firstConflict===null?'clear':!positions?'impossible':positions>1?'multiple':
    bitRepairs.length>1?'located':'unique'
  return {settings,tick:r.tick,width:r.width,original:r.code,firstConflict,state,bitState,positions,total,
    changed:code^r.code,repairs,bitRepairs}
}

export const DIAGNOSIS_DEFAULT=Object.freeze({order:'AB',id:132,code:989})
export const DIAGNOSIS_EXAMPLES=Object.freeze({
  late:DIAGNOSIS_DEFAULT,
  unique:{order:'AB',id:1,code:1040},
  located:{order:'AB',id:57,code:1026},
  seven:{order:'BA',id:99,code:1008},
  silent:{order:'BA',id:130,code:1196},
  range:{order:'AB',id:130,code:624},
  clean:{order:'AB',id:132,code:985}
})
export function diagnosisCsv(result){
  const {settings:s,firstConflict,state,bitState}=result
  const lines=['order,edit,original,replacement,first_conflict,word_verdict,bit_verdict,repair_index,tick,charge_ticks,observed,correction,bit']
  for(const r of result.repairs){
    const base=[s.order,s.id,result.original,s.code,firstConflict,state,bitState,r.id,r.tick,r.width,r.observed]
    for(const [a,b] of r.bands)for(let v=a;v<=b;v++){
      if(v===r.observed)continue
      const mask=v^r.observed
      const bit=(mask&(mask-1))===0?31-Math.clz32(mask):null
      lines.push([...base,v,bit].join(','))
    }
  }
  return lines.join('\n')+'\n'
}

export function diagnosisMapCsv(data,order,grid){
  if(!['AB','BA'].includes(order))throw Error('Unknown diagnosis order')
  const word=['silent','multiple','located','unique']
  const lines=['order,id,tick,charge_ticks,original,bit,observed,verdict']
  for(const r of data[order])for(let bit=0;bit<13;bit++){
    const kind=grid[r.id*13+bit]
    if(!Number.isInteger(kind)||kind<0||kind>3)throw Error('Invalid diagnosis category')
    lines.push([order,r.id,r.tick,r.width,r.code,bit,r.code^(1<<bit),word[kind]].join(','))
  }
  return lines.join('\n')+'\n'
}
// Replay one proposed correction independently of the backward sweep.
// Compare with the known injected experiment only after solving it.
export function diagnosisReplay(data,input,index){
  const {order,id,code}=diagnosisSettings(input)
  const {bitRepairs}=diagnosisStudy(data,input)
  if(!Number.isInteger(index)||index<0||index>=bitRepairs.length)throw new RangeError('No such repair')
  const item=bitRepairs[index]
  let reachable=diagnosisFull
  const differences=[]
  for(const r of data[order]){
    const value=r.id===item.id?item.corrected:r.id===id?code:r.code
    if(value!==r.code)differences.push(r.id)
    reachable=diagnosisCross(diagnosisReach(reachable,r.step),r.support(value))
    if(!reachable.length)throw Error('Incompatible repair at '+r.id)
  }
  return {item,differences,reachable}
}

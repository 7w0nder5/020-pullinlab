// One row is sampled immediately after a physical rising edge.
// Inputs on the left of the row drive that edge. accepted is unsaturated,
// while the hardware valid_count saturates at 256.
export const WITNESS_INPUTS=Object.freeze(['reset','arm','hold_minus_one','threshold','valid','sample','delay_ticks'])
export const WITNESS_OUTPUTS=Object.freeze(['run_length','alarm','first_trip','first_index','overflow','cut_active'])
export const WITNESS_LENGTHS=Object.freeze({priority:3,delay0:4,delay1:4,delay511:514,index255:258,overflow257:259})
export const WITNESS_EDITS=Object.freeze(['pause','high','low','arm','reset'])
export const WITNESS_DEFAULT=Object.freeze({trace:'delay1',edge:4,edit:null})
const witnessColumns=[...WITNESS_INPUTS,...WITNESS_OUTPUTS]
const witnessMaximum=[1,1,15,8191,1,8191,511,16,1,1,255,1,1]
function witnessFields(obj,fields){
  if(!obj||typeof obj!=='object'||Array.isArray(obj)||Object.keys(obj).length!==fields.length||
    !fields.every(k=>Object.hasOwn(obj,k)))throw new TypeError('Invalid witness fields')
}
export function witnessSettings(input){
  witnessFields(input,['trace','edge','edit'])
  const {trace,edge,edit}=input
  if(typeof trace!=='string'||!Object.hasOwn(WITNESS_LENGTHS,trace)||!Number.isInteger(edge)||
     edge<1||edge>WITNESS_LENGTHS[trace])throw new RangeError('Invalid witness location')
  if(edit!==null){
    witnessFields(edit,['edge','action'])
    if(!Number.isInteger(edit.edge)||edit.edge<2||edit.edge>WITNESS_LENGTHS[trace]||!WITNESS_EDITS.includes(edit.action))
      throw new RangeError('Invalid witness substitution')
  }
  return {trace,edge,edit:edit===null?null:{edge:edit.edge,action:edit.action}}
}
export function parseWitness(text,trace){
  if(typeof trace!=='string'||!Object.hasOwn(WITNESS_LENGTHS,trace)||typeof text!=='string'||text.length>65536)
    throw new TypeError('Invalid witness data')
  const lines=text.split(/\r?\n/)
  if(lines.pop()!==''||lines.length!==WITNESS_LENGTHS[trace])throw Error('Wrong witness length')
  return lines.map((line,i)=>{
    const raw=line.split(' ')
    if(raw.length!==witnessColumns.length)throw Error('Wrong number of witness columns')
    const record={}
    for(const [k,s] of raw.entries()){
      const v=Number(s)
      if(!Number.isInteger(v)||String(v)!==s||v<0||v>witnessMaximum[k])throw Error('Invalid witness code')
      record[witnessColumns[k]]=v
    }
    if(!i&&!record.reset)throw Error('Missing initial reset')
    return record
  })
}
function witnessApply(row,action){
  const modified={...row,reset:0,arm:0,valid:0}
  if(action==='high'||action==='low'){
    modified.valid=1
    modified.sample=action==='high'?8191:0
  }else if(action==='reset'||action==='arm')modified[action]=1
  else if(action!=='pause')throw Error('Unknown substitution')
  return modified
}
export function witnessPredict(source,edit=null){
  let activeN,activeThreshold,activeDelay,accepted,streak,first,tripEdge
  return source.map((original,i)=>{
    const edge=i+1
    const row=edit?.edge===edge?witnessApply(original,edit.action):original
    if(!i&&!row.reset)throw Error('Missing initial reset')
    const {reset,arm,valid,hold_minus_one,threshold,sample,delay_ticks}=row
    if(reset||arm){
      activeN=reset?1:hold_minus_one+1
      activeThreshold=reset?1536:threshold
      activeDelay=delay_ticks
      accepted=0;streak=0;first=0;tripEdge=null
    }else if(valid){
      streak=sample>=activeThreshold?streak+1:0
      if(streak>=activeN&&tripEdge===null){
        first=Math.min(255,accepted)
        tripEdge=edge
      }
      accepted++
    }
    const due=tripEdge===null?null:tripEdge+activeDelay
    const cut=Number(due!==null&&edge>=due)
    // In the test-only mutant, every nonzero delay waits one extra edge.
    const mutated=Number(due!==null&&edge>=due+Number(activeDelay>0))
    return {edge,reset,arm,hold_minus_one,threshold,valid,sample,delay_ticks,activeN,activeThreshold,activeDelay,
      accepted,tripEdge,due,run_length:Math.min(activeN,streak),alarm:Number(tripEdge!==null),
      first_trip:Number(edge===tripEdge),first_index:first,overflow:Number(accepted>256),cut_active:cut,mutated}
  })
}
export function witnessStudy(data,input){
  const settings=witnessSettings(input)
  const {trace,edge,edit}=settings
  const source=parseWitness(data[trace],trace)
  const baseline=witnessPredict(source)
  for(const [i,row] of source.entries())for(const key of WITNESS_OUTPUTS)
    if(baseline[i][key]!==row[key])throw Error('Witness mismatch '+trace+' '+(i+1)+' '+key)
  const path=edit?witnessPredict(source,edit):baseline
  const changed=[],fault=[]
  for(const [i,row] of path.entries()){
    if(WITNESS_OUTPUTS.some(key=>row[key]!==baseline[i][key]))changed.push(i+1)
    if(row.cut_active!==row.mutated)fault.push(i+1)
  }
  return {settings,baseline,path,current:path[edge-1],changed,fault}
}
export function witnessCsv(study){
  const {trace,edit}=study.settings
  const extra=['activeN','activeThreshold','activeDelay','accepted','tripEdge','due','mutated']
  const lines=[['trace','edge','edit',...witnessColumns,...extra,...WITNESS_OUTPUTS.map(k=>'original_'+k)].join(',')]
  for(const [i,r] of study.path.entries()){
    lines.push([trace,r.edge,edit?.edge===r.edge?edit.action:'',...witnessColumns.map(k=>r[k]),
      ...extra.map(k=>r[k]),...WITNESS_OUTPUTS.map(k=>study.baseline[i][k])].join(','))
  }
  return lines.join('\r\n')+'\r\n'
}


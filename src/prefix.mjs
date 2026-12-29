import {STRESS_COVERAGE,stressBlock} from './stress.mjs'
import {WITNESS_INPUTS,WITNESS_OUTPUTS} from './witness.mjs'

// A prefix always begins at the block's reset. No interior tick may be removed.
// These are the engine's 20 counters, including the two directed sample bins.
function prefixTicks(block){
  const counts=Array(STRESS_COVERAGE.length).fill(0)
  const first=counts.map(()=>null)
  for(const [i,r] of block.rows.entries()){
    const p=block.rows[i-1]
    const waiting=p&&p.tripEdge!==null&&p.tripEdge<p.edge&&p.due>p.edge
    const events=[r.reset&&r.arm&&r.valid,!r.reset&&r.arm&&r.valid,!r.reset&&!r.arm&&!r.valid,
      ...[1536,1535,1537].map(v=>r.valid&&r.sample===v),
      ...[0,1,511].map(d=>r.arm&&r.delay_ticks===d),
      block.offset%16===3&&i===257,block.offset%16===3&&i===258,
      r.first_trip&&r.first_index===255,waiting&&r.reset,waiting&&r.arm&&!r.reset,
      i>0&&(r.arm||r.reset),r.arm&&r.hold_minus_one===15,r.alarm,r.first_trip,r.overflow,r.cut_active]
    for(let j=0;j<counts.length;j++)if(events[j]){
      counts[j]++
      first[j]??=i
    }
  }
  for(const [j,key] of STRESS_COVERAGE.entries()){
    if(counts[j]!==block.stats.coverage[key])throw Error('Counter mismatch: '+key)
  }
  return first
}

export function prefixOptions(offset){
  if(!Number.isInteger(offset)||offset<0||offset>=16)throw Error('Expected a jointly sampled offset')
  const main=stressBlock('main',offset),control=stressBlock('control',offset)
  const starts=[...prefixTicks(main),...prefixTicks(control)]
  const first=(rows,fn)=>{
    const i=rows.findIndex(fn)
    return i<0?null:i
  }
  for(const {rows} of [main,control])
    starts.push(first(rows,r=>r.activeDelay===511&&r.cut_active&&r.edge===r.due))
  for(const key of WITNESS_OUTPUTS)
    starts.push(first(main.rows,(r,i)=>r[key]!==control.rows[i][key]))
  const lengths=[...new Set(starts.filter(x=>x!==null).map(x=>x+1))].sort((a,b)=>a-b)
  return lengths.map(length=>{
    const covered=starts.reduce((bits,t,i)=>t!==null&&t<length?bits|1n<<BigInt(i):bits,0n)
    return {offset,length,covered}
  })
}

// F_i(mask) is the minimum total prefix length using only offsets below i.
// Discard a state when an uncovered counter has no remaining witness.
export function prefixSolve(groups,target){
  if(typeof target!=='bigint'||target<=0n)throw Error('Missing coverage target')
  const future=[0n]
  for(let i=groups.length-1;i>=0;i--){
    const group=groups[i]
    future.unshift(group.reduce((bits,r)=>bits|r.covered,future[0]))
  }
  let best=new Map([[0n,{cost:0,ways:1n,selected:[]}]])
  for(const [i,group] of groups.entries()){
    const next=new Map()
    for(const [mask,prev] of best){
      for(const option of [null,...group]){
        const covered=mask|((option?.covered??0n)&target)
        if(((covered|future[i+1])&target)!==target)continue
        const cost=prev.cost+(option?.length??0)
        const old=next.get(covered)
        if(!old||cost<old.cost)next.set(covered,{cost,ways:prev.ways,selected:option?[...prev.selected,option]:prev.selected})
        else if(cost===old.cost)old.ways+=prev.ways
      }
    }
    best=next
  }
  const answer=best.get(target)
  if(!answer)throw Error('Coverage is impossible')
  return answer
}

export const PREFIX_LABELS=Object.freeze([
  ...['main','control'].flatMap(p=>STRESS_COVERAGE.map(key=>p+'.'+key)),
  'main.cut_511','control.cut_511',...WITNESS_OUTPUTS.map(key=>'diff.'+key)
])
export function prefixTarget(wait,differences){
  if(typeof wait!=='boolean'||typeof differences!=='boolean')throw Error('Expected two switches')
  return (1n<<40n)-1n|(wait?3n<<40n:0n)|(differences?63n<<42n:0n)
}

export function prefixPlan(groups,wait,differences){
  const target=prefixTarget(wait,differences)
  const {cost,ways,selected}=prefixSolve(groups,target)
  let remaining=target
  const choices=selected.map(({offset,length,covered})=>{
    const earned=remaining&covered
    const added=PREFIX_LABELS.filter((_,i)=>earned&1n<<BigInt(i))
    remaining&=~covered
    return {offset,length,added}
  })
  if(remaining)throw Error('Incomplete prefix plan')
  return {wait,differences,goals:choices.reduce((n,r)=>n+r.added.length,0),cost,ways:String(ways),choices}
}

// Nonnegative weights certify lower bounds. Every possible prefix pays no
// more weight than its length. Covering a goal twice cannot lower the price.
const prefixPrices=[
  {'main.threshold_above':6,'main.delay_1':1,'main.valid_257':1,'main.first_index_255':258,
    'main.reset_while_pending':5,'main.arm_while_pending':3,'control.hold_16':2,'control.overflow':1,'control.cut_active':3},
  {'main.threshold_above':6,'main.delay_1':2,'main.valid_257':257,'main.first_index_255':1,
    'main.reset_while_pending':5,'main.arm_while_pending':5,'control.overflow':2,'control.cut_active':2,
    'diff.first_index':4,'diff.overflow':270,'diff.cut_active':11},
  {'main.threshold_above':6,'main.delay_1':2,'main.valid_257':2,'main.first_index_255':258,
    'main.reset_while_pending':5,'main.arm_while_pending':5,'main.cut_511':514},
  {'main.threshold_above':6,'main.delay_1':2,'main.valid_257':2,'main.first_index_255':258,
    'main.arm_while_pending':5,'main.cut_511':514,'diff.first_index':4,'diff.cut_active':16}
]
export function prefixCertificate(groups,plan,prices=prefixPrices[2*Number(plan.wait)+Number(plan.differences)]){
  const goal=prefixTarget(plan.wait,plan.differences)
  let total=0n,lower=0,cost=0,checked=0
  if(groups.length!==16||plan.choices.length>16)throw Error('Incomplete prefix domain')
  const weighted=Object.entries(prices).map(([key,value])=>{
    const i=PREFIX_LABELS.indexOf(key)
    if(i<0||!(goal&1n<<BigInt(i))||!Number.isSafeInteger(value)||value<0||value>2048)throw Error('Invalid price')
    lower+=value
    return [1n<<BigInt(i),value]
  })
  for(const [offset,options] of groups.entries()){
    let previous=0,mask=0n
    if(!options.length)throw Error('Missing offset')
    for(const r of options){
      if(r.offset!==offset||!Number.isInteger(r.length)||r.length<=previous||r.length>2048||
        (r.covered&mask)!==mask)throw Error('Malformed prefix')
      const price=weighted.reduce((sum,[bit,value])=>sum+(r.covered&bit?value:0),0)
      if(price>r.length)throw Error('Price exceeds prefix length')
      previous=r.length;mask=r.covered
      checked++
    }
  }
  const offsets=new Set()
  for(const {offset,length} of plan.choices){
    const option=groups[offset]?.find(x=>x.length===length)
    if(!option||offsets.has(offset))throw Error('Invalid selected prefix')
    offsets.add(offset)
    total|=option.covered
    cost+=length
  }
  if((total&goal)!==goal||cost!==plan.cost||cost!==lower)throw Error('Uncertified prefix cost')
  return {checked,lower,prices:{...prices}}
}

let prefixCache
export function prefixStudy(wait=false,differences=false){
  prefixCache??=Array.from({length:16},(_,i)=>prefixOptions(i))
  const plan=prefixPlan(prefixCache,wait,differences)
  return {...plan,certificate:prefixCertificate(prefixCache,plan)}
}

// Each output word has already been compared with the stored circuit sample
// by enduranceBlock. Never export a row from a block lacking that sample.
export function prefixCsv(plan,readBlock){
  const fields=[...WITNESS_INPUTS,...WITNESS_OUTPUTS]
  const lines=[['profile','offset','tick','counter',...fields].join(',')]
  for(const profile of ['main','control']){
    for(const {offset,length} of plan.choices){
      const block=readBlock(profile,offset)
      if(block.profile!==profile||block.offset!==offset||!block.matched||!block.rows[0].reset||
        !Number.isInteger(length)||length<1||length>block.rows.length)throw Error('Missing sampled prefix')
      for(let i=0;i<length;i++){
        const r=block.rows[i]
        lines.push([profile,offset,i,String(BigInt(block.origin)+BigInt(i)),...fields.map(k=>r[k])].join(','))
      }
    }
  }
  return lines.join('\n')+'\n'
}

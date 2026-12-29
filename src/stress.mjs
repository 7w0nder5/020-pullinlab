import {witnessPredict,WITNESS_INPUTS,WITNESS_OUTPUTS} from './witness.mjs'

export const STRESS_PROFILES=Object.freeze({
  control:{start:1n<<48n,counter:1n<<63n,seed:0xb83c2e1704a95d6fn},
  main:{start:0n,counter:0n,seed:0x01d7f4c8a5369b2en},
  selftest:{start:1n<<55n,counter:3n<<61n,seed:0x45c392bb1884a7d1n}
})
const stressU64=x=>BigInt.asUintN(64,x)
function stressSplit(x){
  x=stressU64(x+0x9e3779b97f4a7c15n)
  x=stressU64((x^(x>>30n))*0xbf58476d1ce4e5b9n)
  x=stressU64((x^(x>>27n))*0x94d049bb133111ebn)
  return x^(x>>31n)
}
function stressMix(state,x){
  const word=stressSplit(x+0x517cc1b727220a95n)
  return stressU64(state^(word+0x9e3779b97f4a7c15n+(state<<6n)+(state>>2n)))
}
function stressInput(seed,block,j){
  const scenario=Number(block&15n)
  let reset=0,arm=0,valid=1,hold_minus_one=0,threshold=1536,sample=0,delay_ticks=0
  const random=stressSplit(seed^block^stressU64(BigInt(j)*0xd1342543de82ef95n))
  const field=(start,mask)=>Number((random>>BigInt(start))&BigInt(mask))
  if(j===0)reset=arm=1
  else if(j===1){
    arm=1
    hold_minus_one=scenario===5?15:scenario<=7?0:field(8,15)
    threshold=scenario===5?4096:scenario<=7?1536:field(16,8191)
    delay_ticks=scenario<=1?scenario:[2,6,7].includes(scenario)?511:field(32,511)
  }else{
    valid=Number(field(0,7)!==0)
    sample=field(4,8191)
    threshold=field(17,8191)
    delay_ticks=field(31,511)
    hold_minus_one=field(48,15)
    if([0,1,2,6,7].includes(scenario)&&j===2){
      valid=1;sample=1536
    }else if(scenario===3&&j<=258){
      valid=1;sample=0
    }else if(scenario===4&&j<=257){
      valid=1;sample=j===257?1536:1535
    }else if(scenario===5&&j<=17){
      valid=1;sample=4096
    }else if(scenario===6||scenario===7){
      if(j===3)valid=0
      if(j===4){
        arm=valid=1
        if(scenario===6)reset=1
        else{threshold=8191;hold_minus_one=15;delay_ticks=0}
      }
    }else if(scenario===8&&j<=5){
      valid=Number(j!==2);sample=[1536,1535,1536,1537][j-2]
    }else if(scenario===9){
      if(j===600){arm=valid=1;threshold=hold_minus_one=delay_ticks=0}
      if(j===601){valid=1;sample=0}
    }
  }
  return {reset,arm,valid,hold_minus_one,threshold,sample,delay_ticks}
}

export function stressPacked(r){
  const input=BigInt(r.reset+2*r.arm+4*r.valid+8*r.hold_minus_one+128*r.threshold+
    1048576*r.sample+8589934592*r.delay_ticks)
  const output=BigInt(r.run_length+32*r.alarm+64*r.first_trip+128*r.first_index+32768*r.overflow+65536*r.cut_active)
  return [input,output]
}
export const STRESS_COVERAGE=Object.freeze(['reset_arm_valid','arm_valid','valid_pause','threshold_equal',
  'threshold_below','threshold_above','delay_0','delay_1','delay_511','valid_256','valid_257','first_index_255',
  'reset_while_pending','arm_while_pending','cross_frame','hold_16','alarm','first_trip','overflow','cut_active'])
export function stressBlock(profile,offset){
  if(typeof profile!=='string'||!Object.hasOwn(STRESS_PROFILES,profile)||
    !Number.isSafeInteger(offset)||offset<0||offset>=(profile==='selftest'?2**40:2**47))throw Error('Invalid stress block')
  const p=STRESS_PROFILES[profile],block=p.start+BigInt(offset),origin=p.counter+BigInt(offset)*2048n
  const rows=witnessPredict(Array.from({length:2048},(_,j)=>stressInput(p.seed,block,j)))
  const coverage=Object.fromEntries(STRESS_COVERAGE.map(k=>[k,0]))
  let input=0n,output=0n
  for(const [j,r] of rows.entries()){
    const [a,b]=stressPacked(r),counter=origin+BigInt(j)
    input=stressMix(input,a^counter)
    output=stressMix(output,b^counter)
    const prev=rows[j-1]
    const pending=prev&&prev.tripEdge!==null&&prev.edge>prev.tripEdge&&prev.edge<prev.due
    const {arm,reset,valid,sample,delay_ticks}=r
    const hits=[reset&&arm&&valid,!reset&&arm&&valid,!valid&&!reset&&!arm,valid&&sample===1536,
      valid&&sample===1535,valid&&sample===1537,arm&&delay_ticks===0,arm&&delay_ticks===1,arm&&delay_ticks===511,
      j===257&&offset%16===3,j===258&&offset%16===3,r.first_trip&&r.first_index===255,pending&&reset,
      pending&&!reset&&arm,j>0&&(reset||arm),arm&&r.hold_minus_one===15,r.alarm,r.first_trip,r.overflow,r.cut_active]
    for(let i=0;i<hits.length;i++)if(hits[i])coverage[STRESS_COVERAGE[i]]++
  }
  const hex=x=>x.toString(16).padStart(16,'0')
  return {profile,offset,block:String(block),origin:String(origin),rows,
    stats:{blocks:1,cycles:2048,inputDigest:hex(input),outputDigest:hex(output),coverage}}
}

export function stressSelections(log){
  const first=Array.from({length:16},(_,j)=>j)
  // The last completed block of each worker in each minute. Threads
  // progress at different rates on separate arithmetic progressions.
  return [...new Set(first.concat(log.flatMap(r=>r.threadBlocks.map((n,t)=>(n-1)*r.threads+t))))]
}

export function stressCommitted(counts,offset){
  return Number.isSafeInteger(offset)&&offset>=0&&Math.floor(offset/counts.length)<counts[offset%counts.length]
}

export function stressCsv(block){
  const fields=['profile','block','offset','tick','counter',...WITNESS_INPUTS,...WITNESS_OUTPUTS,
    'activeThreshold','activeN','activeDelay','accepted','tripTick','dueTick']
  const rows=[fields.join(',')]
  for(const [j,r] of block.rows.entries()){
    const values=[block.profile,block.block,block.offset,j,String(BigInt(block.origin)+BigInt(j)),
      ...WITNESS_INPUTS.map(k=>r[k]),...WITNESS_OUTPUTS.map(k=>r[k]),
      r.activeThreshold,r.activeN,r.activeDelay,r.accepted,
      r.tripEdge===null?null:r.tripEdge-1,r.due===null?null:r.due-1]
    rows.push(values.join(','))
  }
  return rows.join('\n')+'\n'
}

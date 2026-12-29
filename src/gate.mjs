import {pulseLimit} from './pulse.mjs'
import {gatePlan,gateFrames} from '../gate/model.mjs'
import {PACKED_PROFILES,packedLookup} from '../packed/model.mjs'

export const GATE_DEFAULT=Object.freeze({profile:0,ticks:1024,tail:0,rc:1025,mv:14762,cancel:0,cursor:24})
export const GATE_EXAMPLES=Object.freeze({
  round:GATE_DEFAULT,
  edge:{...GATE_DEFAULT,rc:1024,mv:14761,cursor:36},
  tail:{...GATE_DEFAULT,rc:1024,mv:14761,tail:1,cursor:null},
  abort:{...GATE_DEFAULT,rc:1024,mv:14761,cancel:55,cursor:null},
  pre:{...GATE_DEFAULT,rc:1024,mv:14761,cancel:25,cursor:null},
  slow:{...GATE_DEFAULT,rc:1024,ticks:593,mv:23967,cursor:52},
  invalid:{...GATE_DEFAULT,rc:128,ticks:1024,tail:1,cursor:null},
  short:{...GATE_DEFAULT,ticks:1,mv:24000,cursor:null},
  unproved:{...GATE_DEFAULT,ticks:128,rc:127,mv:14663},
  last:{...GATE_DEFAULT,profile:7,rc:1024,ticks:8191,tail:1,mv:6712,cursor:null}
})
export function gateSettings(s){
  if(!s||typeof s!=='object'||Array.isArray(s)||Object.keys(s).length!==7||
    !Object.keys(GATE_DEFAULT).every(k=>Object.hasOwn(s,k)))throw new TypeError('Invalid gate request keys')
  const {profile,ticks,tail,rc,mv,cancel,cursor}=s
  for(const [v,max] of [[profile,7],[ticks,8191],[tail,63],[rc,16383],[mv,32767],[cancel,8191]])
    if(!Number.isInteger(v)||v<0||v>max)throw new RangeError('Invalid gate bus value')
  if(cursor!==null&&(!Number.isInteger(cursor)||cursor<0||cursor>8243))throw new RangeError('Invalid gate cursor')
  return {profile,ticks,tail,rc,mv,cancel,cursor}
}
export function gateDivision(numerator,rc){
  if(!Number.isInteger(numerator)||numerator<0||numerator>8254*1024||
    !Number.isInteger(rc)||rc<0||rc>16383)throw Error('Invalid divider input')
  if(!rc)return []
  const steps=[]
  let q=0,r=0
  for(let i=23;i>=0;i--){
    const bit=(numerator>>i)&1,trial=r*2+bit
    const take=Number(trial>=rc)
    r=trial-take*rc
    q=2*q+take
    steps.push({bit,trial,take,q,r})
  }
  return steps
}
export function gateCycle(plan,division,t){
  if(!Number.isInteger(t)||t<0||t>plan.end)throw Error('Gate cursor is outside the trace')
  const done=t===plan.end
  const drive=plan.start!==null&&t>=plan.start&&!done
  const delivered=done?plan.high:drive?t-plan.start+1:0
  const stage=done?'done':drive?'drive':t===0?'accept':t<=24?'divide':t===25?'launch':'wait'
  const width=t>=25?plan.widthOut:0
  const limit=t>=plan.decision?plan.limit:0
  const digit=stage==='divide'?division[t-1]??null:null
  return {t,stage,digit,width,limit,drive,delivered,done,status:done?plan.status:0}
}
// Bound exp(-x) by directed squaring, using the reciprocal of a lower
// bound for exp(+x) on the upper side. The input is a rational duration.
const gateScale=1n<<144n
function gateExpFloor(n,d){
  const b=d<<64n
  let v=gateScale*(b+n)/b
  for(let i=0;i<64;i++)v=v*v/gateScale
  return v
}
export function gateBudget(profile,numerator,denominator){
  if(!Number.isInteger(profile)||profile<0||profile>=8||!Number.isSafeInteger(numerator)||
    !Number.isSafeInteger(denominator)||denominator<1||numerator<0||
    BigInt(numerator)>8n*BigInt(denominator))throw Error('Invalid rational pulse duration')
  const {pct,shuntPct}=PACKED_PROFILES[profile]
  const d=100n*BigInt(100-pct)
  const c0=BigInt(100+shuntPct)*BigInt(100-pct),ca=c0+100n*BigInt(pct)
  const a=BigInt(numerator)*d,b=BigInt(denominator)*ca,S=gateScale
  const low=gateExpFloor(-a,b),positive=gateExpFloor(a,b)
  const high=(S*S+positive-1n)/positive
  if(low<0n||low>high||high>S)throw Error('Invalid exponential bracket')
  function factor(e){
    const w=S-e,early=ca*w<=c0*S
    return early?{n:ca*w*w*(ca-c0),den:d*c0*S*S}:{n:(ca-c0)*S*S-ca*e*e,den:d*S*S}
  }
  return {lower:factor(high),upper:factor(low)}
}
export function gateDirect(energy,profile,numerator,denominator){
  const {lower,upper}=gateBudget(profile,numerator,denominator)
  const floor=pulseLimit(energy,upper),ceiling=pulseLimit(energy,lower)
  return {floor,ceiling,exact:floor===ceiling}
}

export function gateStudy(data,setup=GATE_DEFAULT){
  const settings=gateSettings(setup)
  const {profile,ticks,tail,rc,mv,cursor}=settings
  const plan=gatePlan(data,settings)
  const division=gateDivision(plan.numerator,rc)
  const at=gateCycle(plan,division,Math.min(cursor??plan.end,plan.end))
  const comparison=[['checked',plan.width],['floor',rc?Math.floor(plan.numerator/rc):null],
    ['noTail',rc?Math.ceil(1024*ticks/rc):null]].map(([key,width])=>{
      const invalid=width===null||width===0||width>8192||!ticks||!mv||mv>24000
      const limit=invalid?null:packedLookup(data,profile,width,0).limit
      return {key,width,limit,pass:!invalid&&mv<=limit}
    })
  let direct=null
  if(comparison[0].limit!==null){
    direct=gateDirect(data.energy[profile],profile,ticks+tail,rc)
    if(direct.floor<comparison[0].limit)throw Error('Rounded pulse exceeds direct formula')
  }
  return {settings,plan,division,at,comparison,direct,profile:PACKED_PROFILES[profile]}
}
export function gateFrame(data,id){
  if(!Number.isInteger(id)||id<0||id>255)throw Error('Invalid gate replay frame')
  return gateSettings({...gateFrames(data)[id].request,cursor:null})
}
export function gateCsv({settings:s,plan,division}){
  const lines=['profile,ticks,tail,rc_floor,mv,cancel,t,stage,bit,trial,take,quotient,remainder,width_word,limit,drive,high_clocks,done,status']
  const {profile,ticks,tail,rc,mv,cancel}=s
  for(let t=0;t<=plan.end;t++){
    const {stage,digit:d,width,limit,drive,delivered,done,status}=gateCycle(plan,division,t)
    lines.push([profile,ticks,tail,rc,mv,cancel,t,stage,d?.bit,d?.trial,d?.take,d?.q,d?.r,width,
      limit,Number(drive),delivered,Number(done),status].join(','))
  }
  return lines.join('\n')+'\n'
}
export function gateSweep(data,study){
  const {settings}=study
  return Array.from({length:64},(_,tail)=>{
    const s={...settings,tail},p=gatePlan(data,s)
    const x=gateStudy(data,s).comparison
    return {tail,width:p.width,limit:x[0].limit,checked:x[0].pass,floor:x[1].pass,noTail:x[2].pass,
      status:p.status,end:p.end,high:p.high}
  })
}
export function gateSweepCsv(data,study){
  const {profile,ticks,rc,mv,cancel}=study.settings
  const lines=['profile,ticks,rc_floor,mv,cancel,tail,width_1024,limit,checked_pass,floor_pass,no_tail_pass,status,end,high_clocks']
  for(const r of gateSweep(data,study))lines.push([profile,ticks,rc,mv,cancel,r.tail,r.width,r.limit,
    +r.checked,+r.floor,+r.noTail,r.status,r.end,r.high].join(','))
  return lines.join('\n')+'\n'
}

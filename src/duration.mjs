import {PACKED_PROFILES} from '../packed/model.mjs'
import {gateBudget} from './gate.mjs'
import {pulsePass} from './pulse.mjs'

export const DURATION_MAX=16383
// For i=0..n-1, f_i=floor((a i+b)/m), return Σf, Σi f, Σf².
// The remainder case counts lattice columns from the opposite axis.
function durationMoments(n,a,b,m){
  if(n<=0)return [0,0,0]
  const I=n*(n-1)/2
  if(a>=m||b>=m){
    const p=Math.floor(a/m),q=Math.floor(b/m),J=n*(n-1)*(2*n-1)/6
    const [s,t,u]=durationMoments(n,a%m,b%m,m)
    return [s+p*I+q*n,t+p*J+q*I,
      u+2*p*t+2*q*s+p*p*J+2*p*q*I+q*q*n]
  }
  const h=Math.floor((a*(n-1)+b)/m)
  if(!h)return [0,0,0]
  const [s,t,u]=durationMoments(h,m,m-b+a-1,a)
  return [n*h-s,I*h-(u-s)/2,n*h*h-2*t-s]
}

export function durationCount(a,b,strict=false,R=DURATION_MAX){
  if(!Number.isInteger(R)||R<1||R>DURATION_MAX||!Number.isInteger(a)||a<0||
    !Number.isInteger(b)||b<1||b>DURATION_MAX||a>8*b+1||typeof strict!=='boolean')
    throw Error('Invalid duration count')
  if(!a)return 0
  const epsilon=Number(strict)
  let count=0
  for(const k of [0,64,8191,8255]){
    const first=Math.ceil(((k+1)*b+epsilon)/a)
    if(first>R)continue
    const [sum,,squares]=durationMoments(R-first+1,a,a*first-epsilon-k*b,b)
    count+=(k===0||k===8255?1:-1)*(squares+sum)/2
  }
  if(!Number.isSafeInteger(count)||count<0||count>524224*R)throw Error('Bad duration total')
  return count
}
function durationSide(energy,profile,mv,a,b){
  const {upper,lower}=gateBudget(profile,a,b)
  if(pulsePass(energy,upper,mv))return true
  if(!pulsePass(energy,lower,mv))return false
  throw Error('Unresolved rational duration')
}
export function durationCheck(energy,profile,mv,a,b,c,d){
  if(!Number.isInteger(mv)||mv<1||mv>24000||![a,b,c,d].every(Number.isSafeInteger)||
     b<1||b>DURATION_MAX||d<0||d>DURATION_MAX||!durationSide(energy,profile,mv,a,b))
    throw Error('Invalid passing endpoint')
  if(!d){
    if(a!==8||b!==1||c!==0)throw Error('Invalid horizon marker')
  }else if(c*b-a*d!==1||b+d<=DURATION_MAX||durationSide(energy,profile,mv,c,d)){
    throw Error('Invalid failing endpoint or nonadjacent fractions')
  }
}
export function durationBracket(energy,profile,mv){
  if(!Number.isInteger(mv)||mv<1||mv>24000||!Number.isInteger(profile)||profile<0||profile>7)
    throw Error('Invalid duration input')
  if(durationSide(energy,profile,mv,8,1))return [8,1,0,0]
  // The approximate inverse only chooses a search path. Both endpoints
  // are checked with directed arithmetic before their use.
  const {pct,shuntPct}=PACKED_PROFILES[profile]
  const c0=1+shuntPct/100,delta=pct/(100-pct),ca=c0+delta,target=energy/(1e6*mv*mv)
  const y=target<=c0*delta/ca?1-Math.sqrt(target*c0/(ca*delta)):Math.sqrt((delta-target)/ca)
  const x=-ca*Math.log(y)
  let a=Math.floor(x),b=1,c=a+1,d=1
  while(b+d<=DURATION_MAX){
    if((a+c)/(b+d)<x){
      const jump=Math.min(Math.floor((DURATION_MAX-b)/d),Math.max(1,Math.floor((x*b-a)/(c-x*d))))
      a+=jump*c;b+=jump*d
    }else{
      const jump=Math.min(Math.floor((DURATION_MAX-d)/b),Math.max(1,Math.floor((c-x*d)/(x*b-a))))
      c+=jump*a;d+=jump*b
    }
  }
  durationCheck(energy,profile,mv,a,b,c,d)
  return [a,b,c,d]
}

export function durationCounts(a,b,R=DURATION_MAX){
  if(!Number.isInteger(a)||!Number.isInteger(b)||b<1||b>DURATION_MAX||a>8*b||1024*a<b)
    throw Error('Invalid duration endpoint')
  const width=Math.floor(1024*a/b)
  const direct=durationCount(a,b,false,R)
  const ceiling=durationCount(width,1024,false,R)
  const loose=durationCount(width+1,1024,true,R)
  const outside=width===8192?loose-direct:0
  const floorExcess=loose-direct-outside
  if(direct<ceiling||floorExcess<0||outside<0)throw Error('Inconsistent duration counts')
  return {width,direct,ceiling,recovered:direct-ceiling,floorExcess,outside}
}

export const DURATION_GROUPS=Object.freeze(['recovered','floorExcess','outside','zero'])
export const DURATION_DEFAULT=Object.freeze({profile:0,mv:14762,group:'recovered',rank:0})
export const DURATION_EXAMPLES=Object.freeze({
  first:DURATION_DEFAULT,
  extra:{...DURATION_DEFAULT,mv:14663,group:'floorExcess',rank:832},
  outside:{...DURATION_DEFAULT,mv:6322,group:'outside'},
  zero:{...DURATION_DEFAULT,mv:24000,group:'zero'},
  most:{profile:2,mv:23353,group:'recovered',rank:8386347},
  risk:{profile:2,mv:22856,group:'floorExcess',rank:8381912},
  empty:{...DURATION_DEFAULT,mv:14761}
})
export function durationSettings(s){
  if(!s||typeof s!=='object'||Array.isArray(s)||Object.keys(s).length!==4||
     !Object.keys(DURATION_DEFAULT).every(k=>Object.hasOwn(s,k)))throw new TypeError('Invalid duration fields')
  const {profile,mv,group,rank}=s
  if(!Number.isInteger(profile)||profile<0||profile>7||!Number.isInteger(mv)||mv<1||mv>24000||
     !DURATION_GROUPS.includes(group)||!Number.isSafeInteger(rank)||rank<0||rank>=8588361792)
    throw new RangeError('Invalid duration selection')
  return {profile,mv,group,rank}
}
function durationBins(a,b,R){
  if(!R)return {recovered:0,floorExcess:0,outside:0,zero:0}
  return {...durationCounts(a,b,R),zero:durationCount(1,1024,true,R)}
}
// Number of valid (ticks,tail) pairs through a total of n clocks.
export function durationPairs(n){
  if(!Number.isSafeInteger(n))throw Error('Invalid total clocks')
  if(n<=0)return 0
  if(n>=8254)return 8191*64
  const tri=x=>x<=0?0:x*(x+1)/2
  return tri(n)-tri(n-64)-tri(n-8191)
}
function durationInterval(a,b,group,r){
  const w=Math.floor(1024*a/b),exact=Math.floor(a*r/b),up=Math.floor(w*r/1024)
  const down=Math.floor(((w+1)*r-1)/1024)
  const [below,last]=({
    recovered:[up,exact],floorExcess:[exact,Math.min(down,8*r)],
    outside:[8*r,down],zero:[0,Math.floor((r-1)/1024)]
  })[group]
  return {below,last:Math.min(8254,last)}
}
function durationSelect(a,b,group,rank){
  let left=1,right=DURATION_MAX
  while(left<right){
    const mid=(left+right)>>1
    if(durationBins(a,b,mid)[group]>rank)right=mid
    else left=mid+1
  }
  const rc=left,prior=durationBins(a,b,rc-1)[group]
  const {below,last}=durationInterval(a,b,group,rc)
  const index=rank-prior+durationPairs(below)
  left=below+1;right=last
  while(left<right){
    const mid=(left+right)>>1
    if(durationPairs(mid)>index)right=mid
    else left=mid+1
  }
  const tail=Math.max(0,left-8191)+index-durationPairs(left-1)
  const ticks=left-tail
  if(left<=below||left>last||ticks<1||ticks>8191||tail<0||tail>63)throw Error('Bad duration rank')
  return {rc,ticks,tail,total:left,first:below+1,last,prior}
}
export function durationRank(study,rc,ticks,tail){
  if(!Number.isInteger(rc)||rc<1||rc>DURATION_MAX||!Number.isInteger(ticks)||ticks<1||ticks>8191||
     !Number.isInteger(tail)||tail<0||tail>63)throw Error('Invalid time tuple')
  const {bracket:[a,b],settings:{group}}=study
  const {below,last}=durationInterval(a,b,group,rc)
  const n=ticks+tail
  if(n<=below||n>last)return null
  return durationBins(a,b,rc-1)[group]+durationPairs(n-1)-durationPairs(below)+tail-Math.max(0,n-8191)
}
export function durationStudy(data,setup=DURATION_DEFAULT){
  const settings=durationSettings(setup)
  const {profile,mv,group}=settings
  const energy=data.energy[profile]
  const bracket=durationBracket(energy,profile,mv)
  const [a,b]=bracket
  const counts=durationBins(a,b,DURATION_MAX),n=counts[group]
  const rank=n?Math.min(settings.rank,n-1):null
  const selected=n?durationSelect(a,b,group,rank):null
  const request=selected?{profile,mv,ticks:selected.ticks,tail:selected.tail,rc:selected.rc,cancel:0,cursor:null}:null
  const result={settings,energy,bracket,counts,rank,selected,request}
  if(selected&&durationRank(result,selected.rc,selected.ticks,selected.tail)!==rank)
    throw Error('Inconsistent tuple rank')
  return result
}
export function durationScan({bracket:[a,b]}){
  let prev=durationBins(a,b,0)
  return Array.from({length:128},(_,i)=>{
    const start=128*i+1,end=Math.min(128*(i+1),DURATION_MAX)
    const totals=durationBins(a,b,end)
    const bins=Object.fromEntries(DURATION_GROUPS.map(k=>[k,totals[k]-prev[k]]))
    const prior=prev
    prev=totals
    return {start,end,prior,bins}
  })
}
export function durationCsv(s){
  const {profile,mv}=s.settings
  const lines=['profile,mv,rc_first,rc_last,accepted_direct_only,floor_excess,ineligible_duration,zero_rejected']
  for(const r of durationScan(s))lines.push([profile,mv,r.start,r.end,...DURATION_GROUPS.map(k=>r.bins[k])].join(','))
  return lines.join('\n')+'\n'
}
export function durationRecord(study){
  const {settings,energy,bracket,counts,rank,request}=study
  return JSON.stringify({format:'PullInLab-duration/1',settings,energy,bracket,counts,rank,request},null,2)+'\n'
}

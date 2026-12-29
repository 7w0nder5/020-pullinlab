// Exact direct-duration decision on the physical rectangle 1<=n<=8254, 1<=r<=16383.
export const RATIO_PAGE=57
export const RATIO_COUNT=94
export const RATIO_LATENCY=16
export const RATIO_STATUS=Object.freeze({pass:1,unproved:2,invalid:3,fault:4,horizon:5})

export function ratioCut(p,q){
  if(!Number.isInteger(p)||!Number.isInteger(q)||q<1||q>16383||p<1||p>8*q)
    throw Error('Invalid duration fraction')
  // Keep a/b <= p/q < c/d. Advance by whole runs of mediants on one side.
  let a=0,b=1,c=1,d=0
  const cap=(room,k)=>k?Math.floor(room/k):Infinity
  while(a+c<=8254&&b+d<=16383){
    const u=p*b-q*a,v=q*c-p*d
    if(!u)break
    if(u>=v){
      const k=Math.min(Math.floor(u/v),cap(8254-a,c),cap(16383-b,d))
      a+=k*c;b+=k*d
    }else{
      const k=Math.min(Math.floor((v-1)/u),cap(8254-c,a),cap(16383-d,b))
      c+=k*a;d+=k*b
    }
  }
  if(c*b-a*d!==1||a*q>b*p||c*q<=d*p||a*q!==b*p&&(a+c<=8254&&b+d<=16383))
    throw Error('Invalid rectangle certificate')
  return [a,b,c,d]
}
// Systematic check columns for a, b, the within-page address and the page.
// Recomputed from independent parity constraints by columns.mjs.
export const RATIO_COLUMNS=Object.freeze([
  0x0070f,0x00b33,0x00daa,0x00e69,0x070f0,0x0b0cc,0x0d055,0x0e096,0x133fc,0x15505,0x16609,0x19911,0x1aa21,0x1ccbe,
  0x1ff81,0x387d6,0x58726,0x987e5,0xe0055,0xf87bf,0xf7f6c,0xefbb9,0x97a96,0x8feb3,0x57682,0x4f264,0x373d2,0x2f73b,
  0x1b4da,0xbbd16,0xc5f06,0x6505a,0x742a7,0xbd764,0x06ae4,0xd17e3,0x72d1c,0xb1d92,0xaf503,
  0x1dec2,0xb111a,0xdbd9b,0x74fd4,0x67f15,0xfd166,0xd4145
])
function ratioMix(n,index){
  let v=0
  while(n){
    if(n&1)v^=RATIO_COLUMNS[index]
    n>>>=1;index++
  }
  return v
}
export function ratioCheckBits(a,b,profile,mv){
  return ratioMix(a,0)^ratioMix(b,14)^ratioMix((profile<<8)|(mv&255),28)^ratioMix(mv>>8,39)
}
export function ratioEncode(a,b,profile,mv){
  if(![a,b,profile,mv].every(Number.isInteger)||a<1||a>8254||b<1||b>16383||
    a>8*b||profile<0||profile>7||mv<1||mv>24000)throw Error('Invalid ROM row')
  return (BigInt(ratioCheckBits(a,b,profile,mv))<<28n)|BigInt((b<<14)|a)
}
export function ratioDecode(word,profile,mv){
  if(typeof word!=='bigint'||word<0n||word>=1n<<48n||!Number.isInteger(profile)||profile<0||profile>7||
    !Number.isInteger(mv)||mv<0||mv>32767)throw Error('Invalid ratio read')
  const a=Number(word&16383n),b=Number((word>>14n)&16383n)
  const syndrome=Number(word>>28n)^ratioCheckBits(a,b,profile,mv)
  return {a,b,syndrome,ok:syndrome===0&&a!==0&&a<=8254&&b!==0&&a<=8*b}
}
export function ratioTrace(a,b,total,rc){
  if(![a,b,total,rc].every(v=>Number.isInteger(v)&&v>=0&&v<=16383))throw Error('Invalid factor')
  let left=0,right=0
  const trace=[]
  for(let i=13;i>=0;i--){
    const n=total>>i&1,r=rc>>i&1
    left=left*2+n*b
    right=right*2+r*a
    trace.push({bit:i,n,r,left,right})
  }
  return trace
}
export function ratioDecision({profile,mv,ticks,tail,rc},word,page=RATIO_PAGE){
  if(![profile,mv,ticks,tail,rc,page].every(v=>Number.isInteger(v)&&v>=0)||
     mv>32767||profile>7||ticks>8191||tail>63||rc>16383||page>=RATIO_COUNT)
    throw Error('Invalid ratio bus')
  const decoded=ratioDecode(word,profile,mv)
  const {a,b,ok}=decoded,total=ticks+tail
  const left=total*b,right=rc*a
  const status=(!ticks||!rc||!mv||mv>24000||(mv>>8)!==page)?3:
    !ok?4:total>rc*8?5:left<=right?1:2
  return {decoded,total,left,right,status,pass:status===1}
}

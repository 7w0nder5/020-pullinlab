import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {RATIO_COLUMNS,ratioDecode,ratioDecision,RATIO_PAGE} from './model.mjs'
import {ratioPage,ratioReference} from './generate.mjs'

// Build binary parity-check columns. Field multiplication uses x^6+x+1.
// The distance argument below uses only enumerated XOR sums.
function basis(){
function mul(x,y){
 let v=0
 while(y){if(y&1)v^=x;y>>>=1;x=(x<<1)^((x&32)?67:0)}
 return v
}
function col(x){
 const x2=mul(x,x),x3=mul(x,x2),x5=mul(x3,x2),x7=mul(x5,x2)
 return 1|(x<<1)|(x3<<7)|(x5<<13)|((x7&1)<<19)
}
const pivots=[],checks=[],payload=[]
function transform(n){
 let out=0
 for(let j=19;j>=0;j--){
  if(((n>>j)&1)&&pivots[j]){n^=pivots[j].n;out^=pivots[j].out}
 }
 return {out,n}
}
for(let x=0;x<64;x++){
 const {out,n}=transform(col(x))
 if(n){pivots[31-Math.clz32(n)]={out:out^(1<<checks.length),n};checks.push(x)}else payload.push(x)
}
const xs=[...payload.slice(0,28),...checks],key=[...Array.from({length:11},(_,i)=>7+i),1,2,3,4,5,6,18]
const mapped=[...xs.slice(0,28).map(col),...key.map(k=>1<<k)].map(n=>transform(n).out)
const weights=Array.from({length:20},(_,i)=>mapped.reduce((v,m,j)=>v|(BigInt((m>>i)&1)<<BigInt(j)),0n).toString(16).padStart(12,'0'))
return {checks,xs,key,mapped,weights,raw:xs.map(col),parity:checks.map(x=>transform(col(x)).out)}
}

function enumerateFaults(r){
 const {mapped,raw}=r,s=[...mapped.slice(0,28),...Array.from({length:20},(_,i)=>1<<i)]
 const addresses=new Map()
 for(let k=1;k<2048;k++){
  let d=0
  for(let i=0;i<11;i++)if(k>>i&1)d^=mapped[28+i]
  addresses.set(d,k)
 }
 const seen=new Map([[0,[]]]),four=new Map(),mixed=[]
 let count=0,plain=null
 function enumerate(n,bits=[],x=0,pos=0){
  if(n){
   for(let i=pos;i<=48-n;i++)enumerate(n-1,[...bits,i],x^s[i],i+1)
   return
  }
  if(bits.length<4){
   if(seen.has(x)||addresses.has(x))throw Error('Unexpected collision')
   seen.set(x,bits)
  }else{
   if(seen.has(x))throw Error('Seven or fewer')
   if(four.has(x)){
    if(plain===null)plain=[...four.get(x),...bits].sort((a,b)=>a-b)
    count++
   }else four.set(x,bits)
   if(addresses.has(x))mixed.push({bits,swap:addresses.get(x)})
  }
 }
 for(let j=1;j<=4;j++)enumerate(j)
 return {distinct:seen.size,four:four.size,count,plain,mixed}
}

function errorMask(bits){return bits.reduce((m,i)=>m|(1n<<BigInt(i)),0n)}
export function ratioCoverage(){
 const b=basis()
 assert.deepEqual(b.parity,Array.from({length:20},(_,i)=>1<<i))
 assert.deepEqual(b.mapped,RATIO_COLUMNS)
 const rtl=readFileSync(new URL('./ratio.sv',import.meta.url),'utf8')
 const lines=[...rtl.matchAll(/assign check\[(\d+)\]=\^\(bits&46'h([a-f0-9]{12})\);/g)]
 assert.deepEqual(lines.map(x=>[Number(x[1]),x[2]]),b.weights.map((s,i)=>[i,s]))
 const all=new Set([0])
 for(const column of RATIO_COLUMNS.slice(28)){
   for(const x of [...all])all.add(x^column)
 }
 assert.equal(all.size,262144)
 const stats=enumerateFaults(b)
 assert.equal(stats.distinct,18473)
 assert.equal(stats.plain.length,8)
 const {words}=ratioPage(RATIO_PAGE,ratioReference())
 // Evaluate every minimum-weight mixed alias at every target address.
 // Compare the rational endpoints. A larger fraction admits the corrupted
 // endpoint itself, which can be represented on the timing rectangle.
 let lower=0,higher=0,equal=0,malformed=0,example=null
 const altered=stats.mixed.map(({bits,swap})=>({bits,swap,mask:errorMask(bits)}))
 const affected=new Set()
 for(let i=0;i<2048;i++){
   const profile=i>>8,mv=(RATIO_PAGE<<8)|(i&255)
   const {a,b}=ratioDecode(words[i],profile,mv)
   for(const {bits,swap,mask} of altered){
     const changed=words[i^swap]^mask
     const {a:c,b:d,syndrome,ok}=ratioDecode(changed,profile,mv)
     assert.equal(syndrome,0)
     if(!ok){malformed++;continue}
     if(c*b===a*d){equal++;continue}
     if(c*b<a*d){lower++;continue}
     higher++
     affected.add(i)
     if(!example){
       const tail=Math.max(0,c-8191)
       const request={profile,mv,ticks:c-tail,tail,rc:d}
       assert(!ratioDecision(request,words[i]).pass)
       assert(ratioDecision(request,changed).pass)
       example={request,bits,swap,before:[a,b],after:[c,d]}
     }
   }
 }
 const total=2048*stats.mixed.length
 assert.equal(total,higher+lower+malformed+equal)
 return {distinct:stats.distinct,four:stats.four,plain:stats.plain,aliases:stats.mixed.length,
   total,malformed,equal,lower,higher,affected:affected.size,example}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
 console.log(JSON.stringify(ratioCoverage(),null,2))

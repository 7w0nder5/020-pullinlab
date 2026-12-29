// Directed binary fixed-point intervals. Each component is a multiple of
// 2^(-BITS). Integer operations below are exact before outward division.
const BITS=240n,S=1n<<BITS
const zero=[0n,0n],one=[S,S]
const neg=([l,h])=>[-h,-l]
const add=([a,b],[c,d])=>[a+c,b+d]
const sub=([a,b],[c,d])=>[a-d,b-c]
const abs=x=>x<0n?-x:x
const min=(x,y)=>x<y?x:y
const max=(x,y)=>x>y?x:y
const size=a=>max(abs(a[0]),abs(a[1]))
function down(a,b){
  return a<0n?(a-b+1n)/b:a/b
}
const up=(a,b)=>-down(-a,b)
const fraction=(a,b=1n)=>[down(S*a,b),up(S*a,b)]
const divide=([a,b],n)=>[down(a,n),up(b,n)]
const times=([a,b],n)=>n<0n?[n*b,n*a]:[n*a,n*b]
function mul(x,y){
  const a=x[0],b=x[1],c=y[0],d=y[1]
  let lo,hi
  if(a>=0n){
    lo=c<0n?b*c:a*c
    hi=d<0n?a*d:b*d
  }else if(b<=0n){
    lo=d<0n?b*d:a*d
    hi=c<0n?a*c:b*c
  }else{
    lo=min(a*d,b*c)
    hi=max(a*c,b*d)
  }
  return [lo>>BITS,-((-hi)>>BITS)]
}
function ratio([a,b],[c,d]){
  if(c<=0n)throw Error('Nonpositive denominator')
  return [down(S*a,a<0n?c:d),up(S*b,b>0n?c:d)]
}
const hull=(a,b)=>[min(a[0],b[0]),max(a[1],b[1])]
const pad=(a,r)=>[a[0]-r,a[1]+r]
const inside=(a,b)=>b[0]<a[0]&&a[1]<b[1]
function atanInverse(n){
  // Alternating bounds through a term smaller than one fixed-point unit.
  let sum=zero,p=n
  for(let j=0n;;j++){
    const term=fraction(1n,p*(2n*j+1n))
    const next=add(sum,j%2n?neg(term):term)
    if(term[1]<=1n)return hull(sum,next)
    sum=next
    p*=n*n
  }
}
const pi=sub(times(atanInverse(5n),16n),times(atanInverse(239n),4n))
const omega=divide(pi,256n)
const five=fraction(5n),stop=fraction(4n,5n)
function expFifth(){
  let term=one,sum=one
  for(let j=1n;;j++){
    term=divide(term,5n*j)
    const next=add(sum,j%2n?neg(term):term)
    if(term[1]<=1n)return hull(sum,next)
    sum=next
  }
}
const fall=expFifth()
function calibration(ticks){
  let power=one
  for(let j=0;j<ticks;j++)power=mul(power,fall)
  // zero travel: C=1.25, H=4, initial voltage and charge zero
  return divide(times(sub(one,power),5n),21n)
}
const zeros=new Map([1,29].map(n=>[n,calibration(n)]))

function series(initial,d0,d1,active,degree,model){
  const {loss,bias,area}=model
  const u=[initial[0]],v=[initial[1]],q=[initial[2]],drive=[],sense=[]
  const g=sub(one,u[0]),h=sub(five,u[0])
  for(let n=0;n<degree;n++){
    let a=n===0?d0:n===1?d1:zero,b=zero
    for(let j=1;j<=n;j++){
      a=add(a,mul(u[j],drive[n-j]))
      if(active)b=add(b,mul(u[j],sense[n-j]))
    }
    drive.push(ratio(a,g))
    sense.push(active?ratio(add(times(q[n],4n),b),h):zero)
    let squareD=zero,squareF=zero
    for(let j=0;2*j<=n;j++){
      const factor=2*j===n?1n:2n
      squareD=add(squareD,times(mul(drive[j],drive[n-j]),factor))
      if(active)squareF=add(squareF,times(mul(sense[j],sense[n-j]),factor))
    }
    const force=divide(times(add(squareD,mul(area,squareF)),4n),27n)
    const k=BigInt(n+1)
    u.push(divide(mul(omega,v[n]),k))
    v.push(divide(mul(omega,sub(sub(force,u[n]),mul(loss,v[n]))),k))
    q.push(active?divide(sub(add(n===0?bias:zero,b),mul(g,sense[n])),4n*k):zero)
  }
  return [u,v,q]
}

// A strict Picard enclosure on 0..1 confines the actual solution for
// the whole tick. Time in the Taylor recurrence is measured in ticks.
function tickStep(initial,d0,d1,active,model){
  const fullDrive=hull(d0,add(d0,d1))
  let box=initial
  for(let pass=0;pass<14;pass++){
    const slope=series(box,fullDrive,d1,active,1,model)
    const image=slope.map((x,i)=>add(initial[i],hull(zero,x[1])))
    if(image.every((x,i)=>inside(x,box[i]))){
      const {degree}=model
      const jet=series(initial,d0,d1,active,degree-1,model)
      const tail=series(box,fullDrive,d1,active,degree,model)
      const end=[],tube=[]
      for(let i=0;i<3;i++){
        const coeff=jet[i]
        let y=tail[i][degree],range=y
        for(let j=degree-1;j>=0;j--){
          y=add(coeff[j],y)
          range=add(coeff[j],hull(zero,range))
        }
        end.push(y)
        tube.push(range)
      }
      const velocity=[...jet[1],tail[1][degree]]
      return {end,tube,velocity}
    }
    box=image.map(x=>pad(x,(x[1]-x[0])/3n+16n))
  }
  throw Error('Picard inclusion failed')
}

function readCode([u,,q],ticks,model){
  const cap=add(ratio(one,sub(one,u)),fraction(17n,4n))
  const normalized=ratio(times(q,1024n),mul(mul(cap,model.bias),zeros.get(ticks)))
  const bin=add(normalized,fraction(1n,2n)).map(x=>Number(x>>BITS))
  return {bin,raw:at(normalized,1000000000n)}
}

// For any h in [0,1], the last coefficient is a Lagrange remainder
// evaluated somewhere in this tick. Differentiated Taylor data bound
// the derivative separately, with order reduced by one.
const DIVISIONS=65536
const magnitude=([a,b])=>[a<=0n&&b>=0n?0n:min(abs(a),abs(b)),max(abs(a),abs(b))]
const at=(y,scale=1000000000000n)=>[Number(down(y[0]*scale,S)),Number(up(y[1]*scale,S))]
function polynomial(coeff,range,derivative=false){
  let y=zero
  for(let j=coeff.length-1;j>=(derivative?1:0);j--)
    y=add(derivative?times(coeff[j],BigInt(j)):coeff[j],mul(range,y))
  return y
}
function speedBound(coeff){
  const speed=y=>magnitude(mul(omega,y))
  const endpoint=h=>speed(polynomial(coeff,[h,h]))
  let visits=0
  function search(a,b,left,right,i,j){
    visits++
    const deriv=polynomial(coeff,[a,b],true)
    const low=max(left[0],right[0])
    if(deriv[0]>=0n||deriv[1]<=0n){
      const high=max(left[1],right[1])
      return {low,high,from:left[1]<low?j:i,to:right[1]<low?i:j}
    }
    if(j-i===1){
      const high=speed(polynomial(coeff,[a,b]))[1]
      return {low,high,from:i,to:j}
    }
    const mid=(a+b)>>1n,k=(i+j)/2,atMid=endpoint(mid)
    const x=search(a,mid,left,atMid,i,k),y=search(mid,b,atMid,right,k,j)
    if(x.high<y.low)return y
    if(y.high<x.low)return x
    return {low:max(x.low,y.low),high:max(x.high,y.high),from:x.from,to:y.to}
  }
  const left=endpoint(0n),right=endpoint(S)
  const result=search(0n,S,left,right,0,DIVISIONS)
  const {low,high,from,to}=result
  if(low>high)throw Error('Invalid speed bracket')
  return {peak:at([low,high]),edges:at([max(left[0],right[0]),max(left[1],right[1])]),from,to,visits}
}

// Fixed circuit and load from the default four-period ramp in section 29.
// No floating-point constants enter the integration or ADC comparisons.
export function certifyRamp(order,degree=38,ticks=6144){
  if(!['AB','BA'].includes(order)||!Number.isInteger(degree)||degree<8||degree>48||
     !Number.isInteger(ticks)||ticks<1||ticks>6144)throw RangeError('Invalid interval experiment')
  const model={loss:fraction(50n,1000n),bias:fraction(20n,100n),area:fraction(25n,100n),degree}
  const ramp=2048,maxD=fraction(96n,100n)
  const length=order==='AB'?1:29,step=divide(maxD,BigInt(ramp))
  let state=[zero,zero,zero],widest=0n
  const steps=[],readings=[],details=[]
  for(let t=0;t<ticks;t++){
    const d=t<ramp?times(step,BigInt(t)):maxD
    const k=t%32,active=k!==length&&k!==31
    const {end,tube,velocity}=tickStep(state,d,t<ramp?step:zero,active,model)
    if(tube[0][1]>=stop[0]||tube[0][0]<0n)throw Error('Cannot certify stroke in tick '+t)
    state=end
    widest=max(widest,end[0][1]-end[0][0])
    const {peak,edges,from,to,visits}=speedBound(velocity)
    steps.push([peak[0],peak[1],edges[0],edges[1],from,to,visits,...at(tube[0]),...at(end[0])])
    if(peak[0]>edges[1]){
      const samples=Array.from({length:129},(_,j)=>{
        const h=BigInt(j)*S/128n
        return at(magnitude(mul(omega,polynomial(velocity,[h,h]))))
      })
      details.push({tick:t,samples})
    }
    if(k===length-1||k===30){
      const width=k===30?30-length:length
      const {bin,raw}=readCode(state,width,model)
      if(bin[0]!==bin[1]||bin[0]<0||bin[0]>8191)throw Error('Cannot certify ADC code at tick '+(t+1))
      readings.push([t+1,width,bin[0],...raw])
      state[2]=zero
    }
  }
  return {order,bits:Number(BITS),degree,ticks,divisions:DIVISIONS,widest:widest.toString(),steps,readings,details}
}


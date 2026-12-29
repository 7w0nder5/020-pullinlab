import {flexParameters,flexBasisData,flexFold,flexAt,flexBasis} from './flex.mjs'

export const SPECTRUM_LEVELS=Object.freeze([...Array.from({length:20},(_,k)=>5000*k),99000,99900,99990,99999,100000])
const spectrumZero=n=>Array.from({length:n},()=>new Float64Array(n))
const spectrumDot=(x,y)=>{
  let sum=0
  for(let j=0;j<x.length;j++)sum+=x[j]*y[j]
  return sum
}
const spectrumMul=(a,x)=>Float64Array.from(a,r=>spectrumDot(r,x))
function spectrumOuter(matrix,v,weight){
  for(let i=0;i<v.length;i++)for(let j=0;j<v.length;j++)matrix[i][j]+=v[i]*v[j]*weight
}

// Whiten with T+M, which remains positive at the zero-frequency fold.
// If (T+M)=LLᵀ then eigenvalues of L⁻¹ML⁻ᵀ equal 1/(1+μ).
function spectrumCholesky(t,m){
  const n=t.length,l=spectrumZero(n)
  for(let i=0;i<n;i++)for(let j=0;j<=i;j++){
    let v=t[i][j]+m[i][j]
    for(let k=0;k<j;k++)v-=l[i][k]*l[j][k]
    if(i===j&&!(v>0))throw Error('Unstable spectral branch')
    l[i][j]=i===j?Math.sqrt(v):v/l[j][j]
  }
  return l
}
function spectrumLower(l,b){
  const x=Float64Array.from(b)
  for(let i=0;i<x.length;i++){
    for(let j=0;j<i;j++)x[i]-=l[i][j]*x[j]
    x[i]/=l[i][i]
  }
  return x
}
function spectrumDiagonalize(t,m){
  const n=t.length,l=spectrumCholesky(t,m)
  const ml=m.map(row=>spectrumLower(l,row))
  const a=ml.map((_,j)=>spectrumLower(l,ml.map(r=>r[j])))
  const vectors=spectrumZero(n)
  for(let i=0;i<n;i++){
    vectors[i][i]=1
    for(let j=0;j<i;j++)a[i][j]=a[j][i]=(a[i][j]+a[j][i])/2
  }
  for(let sweep=0;sweep<64;sweep++){
    let count=0
    for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){
      const off=a[i][j]
      if(Math.abs(off)<=1e-15*Math.sqrt(Math.abs(a[i][i]*a[j][j])))continue
      count++
      const ratio=(a[j][j]-a[i][i])/(2*off)
      const q=(ratio<0?-1:1)/(Math.abs(ratio)+Math.hypot(1,ratio))
      const c=1/Math.hypot(1,q),s=c*q
      a[i][i]-=q*off
      a[j][j]+=q*off
      a[i][j]=a[j][i]=0
      for(let k=0;k<n;k++){
        if(k!==i&&k!==j){
          const x=a[i][k],y=a[j][k]
          a[k][i]=a[i][k]=c*x-s*y
          a[k][j]=a[j][k]=s*x+c*y
        }
        const v=vectors[i][k],w=vectors[j][k]
        vectors[i][k]=c*v-s*w
        vectors[j][k]=s*v+c*w
      }
    }
    if(!count)break
    if(sweep===63)throw Error('Mode rotation limit')
  }
  return vectors.map((v,i)=>{
    for(let j=n-1;j>=0;j--){
      for(let k=j+1;k<n;k++)v[j]-=l[k][j]*v[k]
      v[j]/=l[j][j]
    }
    const norm=Math.sqrt(spectrumDot(v,spectrumMul(m,v)))
    for(let j=0;j<n;j++)v[j]/=norm
    return {mu:1/a[i][i]-1,v}
  }).sort((x,y)=>x.mu-y.mu)
}

export function spectrumMatrices(basis,params,point,odd){
  const {n,nodes,J,oddJ}=basis
  const K=odd?oddJ:J
  const t=K.map((r,i)=>r.map((value,j)=>Number(i===j)+point.axial*value))
  if(!odd)spectrumOuter(t,spectrumMul(J,point.a),2*params.gamma)
  const m=spectrumZero(n),force=new Float64Array(n)
  for(const node of nodes){
    const gap=1-spectrumDot(node.shape,point.a)
    const v=odd?node.odd:node.shape
    spectrumOuter(t,v,-2*point.load*node.weight/gap**3)
    spectrumOuter(m,v,node.weight)
    for(let j=0;j<n;j++)force[j]+=v[j]*node.weight/(gap*gap)
  }
  return {t,m,force}
}

export function spectrumModes(basis,params,point,odd=false){
  const {t,m,force}=spectrumMatrices(basis,params,point,odd)
  const nearClamp=flexBasis(1/64,basis.n,odd).shape
  const modes=spectrumDiagonalize(t,m)
  for(const entry of modes){
    const {v,mu}=entry
    if(spectrumDot(nearClamp,v)<0)for(let j=0;j<v.length;j++)v[j]*=-1
    const kv=spectrumMul(t,v),mv=spectrumMul(m,v)
    const residual=Math.hypot(...kv.map((x,i)=>x-mu*mv[i]))
    const gain=spectrumDot(force,v)
    Object.assign(entry,{odd,residual,gain,sum:odd?0:gain,difference:odd?gain:0})
  }
  return modes
}

export function spectrumShape(point,mode,count=65){
  if(!Number.isInteger(count)||count<3||count>2001)throw Error('Invalid shape resolution')
  const n=point.a.length
  return Array.from({length:count},(_,j)=>{
    const s=j/(count-1),b=flexBasis(s,n).shape
    const displacement=spectrumDot(point.a,b)
    const shape=spectrumDot(mode.v,mode.odd?flexBasis(s,n,true).shape:b)
    return {s,displacement,shape,sensitivity:shape/(1-displacement)**2}
  })
}

// u approaches the fold from the stable side. The derivative of the
// equilibrium there is a null vector z of T. Its eigenvalue derivative
// is λ″ zᵀQ / zᵀMz. Eliminate the midpoint distance using the quadratic
// expansion of load in u to obtain the fourth-root law in voltage.
export function spectrumFamily(inputs,model,lengthUm,order=12){
  const ref=inputs.find(x=>x.model===model&&x.lengthUm===lengthUm)
  if(!ref||!['stress','stretch'].includes(model)||![6,8,12,16].includes(order))throw Error('Invalid spectrum family')
  const params=flexParameters(lengthUm,ref.youngGpa,ref.stressMpa,model==='stretch')
  const basis=flexBasisData(order),fold=flexFold(basis,params)
  const {m,force}=spectrumMatrices(basis,params,fold,false)
  const z=fold.z,mass=spectrumDot(z,spectrumMul(m,z))
  const projection=spectrumDot(z,force)
  let base
  const points=SPECTRUM_LEVELS.map(level=>{
    const critical=level===100000
    const point=critical?fold:flexAt(basis,params,fold.u*level/100000)
    const even=spectrumModes(basis,params,point,false)
    const odd=spectrumModes(basis,params,point,true)
    const modes=[even[0],odd[0],even[1],odd[1]]
    base??=modes[0].mu
    for(const [i,row] of modes.entries()){
      if(i===0&&critical){
        if(Math.abs(row.mu)>1e-8)throw Error('Missing neutral mode')
        row.ratio=0
      }else{
        if(!(row.mu>0&&(!i||row.mu>modes[i-1].mu)))throw Error('Unexpected branch order')
        row.ratio=Math.sqrt(row.mu/base)
      }
    }
    const deficit=(fold.voltage-point.voltage)/fold.voltage
    return {level,point,deficit,modes}
  })
  const factor=Math.sqrt(2*Math.sqrt(-fold.load*fold.ddLoad)*projection/(mass*base))
  for(const [j,r] of points.entries()){
    r.estimate=factor*Math.sqrt(Math.sqrt(r.deficit))
    r.exponent=null
    if(j&&r.deficit>0){
      const a=points[j-1]
      r.exponent=Math.log(r.modes[0].ratio/a.modes[0].ratio)/Math.log(r.deficit/a.deficit)
    }
  }
  return {model,lengthUm,youngGpa:ref.youngGpa,stressMpa:ref.stressMpa,params,order,fold,base,factor,points}
}

export const SPECTRUM_DEFAULT=Object.freeze({model:'stretch',lengthUm:240,level:99000,mode:2,splitPct:50})
export const SPECTRUM_EXAMPLES=Object.freeze({
  odd:SPECTRUM_DEFAULT,
  even:{...SPECTRUM_DEFAULT,mode:1},
  offset:{...SPECTRUM_DEFAULT,mode:1,splitPct:53},
  limit:{...SPECTRUM_DEFAULT,level:99999,mode:1},
  neutral:{...SPECTRUM_DEFAULT,level:100000,mode:1},
  fourth:{model:'stress',lengthUm:300,level:50000,mode:4,splitPct:25},
  zero:{model:'stress',lengthUm:220,level:0,mode:3,splitPct:50}
})
export function spectrumSettings(s){
  if(!s||typeof s!=='object'||Array.isArray(s)||Object.keys(s).length!==5||
    Object.keys(SPECTRUM_DEFAULT).some(k=>!Object.hasOwn(s,k)))throw new TypeError('Invalid spectrum fields')
  const {model,lengthUm,level,mode,splitPct}=s
  if(!['stretch','stress'].includes(model)||!Number.isInteger(lengthUm)||lengthUm<220||lengthUm>300||
    lengthUm%10||!SPECTRUM_LEVELS.includes(level)||!Number.isInteger(mode)||mode<1||mode>4||
    !Number.isInteger(splitPct)||splitPct<0||splitPct>100)throw new RangeError('Invalid mode settings')
  return {model,lengthUm,level,mode,splitPct}
}

export function spectrumReadout(point,mode,splitPct){
  if(!Number.isInteger(splitPct)||splitPct<0||splitPct>100)throw new RangeError('Invalid split')
  const n=point.a.length,c=splitPct/100
  let left
  if(splitPct===0)left=0
  else if(splitPct===100)left=mode.sum
  else if(splitPct===50)left=mode.gain/2
  else{
    // Integrate the shorter half using scaled Gauss nodes, then use
    // symmetry to recover the other integral. The DC bias stays uniform.
    const width=Math.min(c,1-c)
    const {nodes}=flexBasisData(n)
    let integral=0
    for(const {s,weight} of nodes){
      const x=2*width*s
      const gap=1-spectrumDot(point.a,flexBasis(x,n).shape)
      integral+=width*weight*spectrumDot(mode.v,flexBasis(x,n,mode.odd).shape)/(gap*gap)
    }
    left=c<.5?integral:mode.sum-(mode.odd?-integral:integral)
  }
  const right=mode.sum-left
  const gap=1-spectrumDot(point.a,flexBasis(c,n).shape)
  const slope=2*spectrumDot(mode.v,flexBasis(c,n,mode.odd).shape)/(gap*gap)
  return {left,right,sum:mode.sum,difference:left-right,slope}
}
export function spectrumStudy(inputs,setup=SPECTRUM_DEFAULT,cache=null){
  const settings=spectrumSettings(setup)
  const {model,lengthUm,level,mode,splitPct}=settings
  const ref=inputs.find(r=>r.model===model&&r.lengthUm===lengthUm)
  if(!ref)throw Error('Missing spectrum material')
  const family=cache&&cache.model===model&&cache.lengthUm===lengthUm&&cache.order===12&&
    cache.youngGpa===ref.youngGpa&&cache.stressMpa===ref.stressMpa?
    cache:spectrumFamily(inputs,model,lengthUm)
  const selected=family.points[SPECTRUM_LEVELS.indexOf(level)]
  const branch=selected.modes[mode-1]
  const signal=spectrumReadout(selected.point,branch,splitPct)
  const shape=spectrumShape(selected.point,branch,129)
  return {settings,family,selected,branch,signal,shape}
}
export function spectrumCsv(study){
  const {settings:{model,lengthUm,splitPct},family}=study
  const lines=['model,length_um,level_per_100000,split_pct,midpoint_fraction,bias_V,relative_voltage_margin,mode,parity,frequency_over_zero_bias_fundamental,left,right,sum,difference,split_slope,fundamental_estimate,log_slope']
  for(const row of family.points)for(const [i,mode] of row.modes.entries()){
    const {left,right,sum,difference,slope}=spectrumReadout(row.point,mode,splitPct)
    lines.push([model,lengthUm,row.level,splitPct,row.point.u,row.point.voltage,row.deficit,i+1,mode.odd?'odd':'even',
      mode.ratio,left,right,sum,difference,slope,row.estimate,row.exponent].join(','))
  }
  return lines.join('\n')+'\n'
}
export function spectrumShapeCsv(study){
  const {settings:{model,lengthUm,level,mode,splitPct}}=study
  const lines=['model,length_um,level_per_100000,mode,split_pct,s,deflection,shape,sensitivity']
  for(const r of study.shape)lines.push([model,lengthUm,level,mode,splitPct,r.s,r.displacement,r.shape,r.sensitivity].join(','))
  return lines.join('\n')+'\n'
}

Object.assign(strings,{
  flexTag:['17 / 固支梁 · 静态平衡','17 / Clamped beam · Static equilibrium'],
  flexTitle:['吸合点两侧的梁形与稳定性','Beam shape and stability across pull-in'],
  flexIntro:['先固定用第 15 区全部读数拟合出的材料参数，再逐步增加描述梁形的项数。点电压曲线或拖动中点位移滑块，比较同一电压下的两种平衡形态。','Keep the material parameters fitted to all readings in section 15. Increase the number of terms describing the beam shape. Select a point on the voltage curve or move the midpoint slider to compare two equilibria at the same voltage.'],
  flexExport:['平衡曲线 CSV','Equilibrium CSV'],
  flexModel:['恢复力','Restoring force'],flexLinear:['弯曲与张力','Bending + tension'],flexStretch:['含轴向伸长','With stretching'],
  flexLength:['梁长 / µm','Length / µm'],flexBranch:['电压 / V','Voltage / V'],
  flexLegend:['实线稳定 · 虚线失稳','Solid stable · Dashed unstable'],
  flexShape:['梁形 · 纵向放大','Deflection · Exaggerated'],
  flexShapeLegend:['实线当前 · 橙虚线吸合点','Solid current · Orange fold'],
  flexBefore:['峰前','Before'],flexPeak:['吸合点','At fold'],flexAfter:['峰后','After'],
  flexCursor:['中点位移 / 气隙','Midpoint / gap'],
  flexCompare:['与直接求解梁方程对照','Direct beam equation check'],
  flexScope:['横向均匀电场，忽略边缘效应。特征值以弯曲刚度归一化。峰后曲线表示电压控制下的不稳定平衡，准静态升压无法沿它移动。数值方法的差值不代表测量误差。','Uniform field across the width, no fringing. Eigenvalues are normalized by bending stiffness. A slow voltage ramp cannot follow the unstable branch beyond the peak. Differences between numerical methods do not measure experimental error.']
})
let flexStateView={...FLEX_DEFAULT},flexResult=null
for(let l=220;l<=300;l+=10)el('flexLength').add(new Option(String(l),String(l)))
el('flexExport').onclick=()=>save('flex.csv',flexCsv(flexResult),'text/csv')
for(const [id,key] of [['flexModel','model'],['flexLength','lengthUm']]){
  el(id).onchange=e=>{
    flexStateView[key]=key==='model'?e.target.value:Number(e.target.value)
    renderFlex()
  }
}
function flexMove(pct){
  flexStateView.midpointPct=pct
  flexPaint()
}
el('flexCursor').oninput=e=>flexMove(e.target.valueAsNumber)
el('flexCursor').onkeydown=e=>{
  if(flexStateView.midpointPct!==null)return
  const key=e.key
  if(!['ArrowRight','ArrowUp','ArrowLeft','ArrowDown'].includes(key))return
  e.preventDefault()
  const u=100*flexResult.fold.u
  flexMove(key==='ArrowRight'||key==='ArrowUp'?Math.ceil(u):Math.floor(u))
}
el('flexChart').onclick=e=>{
  const svg=el('flexChart').querySelector('svg')
  const {x,y}=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse())
  if(y<12||y>247||x<42||x>526)return
  const pct=(x-50)/7.2
  flexMove(Math.abs(pct-100*flexResult.fold.u)<.6?null:Math.min(65,Math.max(0,Math.round(pct))))
}
el('flexPeak').onclick=()=>flexMove(null)
el('flexBefore').onclick=()=>flexMove(Math.floor(flexResult.fold.u*100)-5)
el('flexAfter').onclick=()=>flexMove(Math.ceil(flexResult.fold.u*100)+5)
function flexScientific(v){
  return Math.abs(v)<1e-10?'≈ 0':Math.abs(v)<.001?v.toExponential(2):fmt(v,4)
}
function renderFlex(){
  const s=flexSettings(flexStateView)
  if(!flexResult||['model','lengthUm','order'].some(k=>s[k]!==flexResult[k]))
    flexResult=flexStudy(FLEX_DATA,s)
  el('flexModel').value=s.model
  el('flexLength').value=s.lengthUm
  const {ref,fold,convergence}=flexResult
  text('flexMaterial','E = '+fmt(ref.youngGpa,3)+' GPa · σ = '+fmt(ref.stressMpa,4)+' MPa')
  const host=el('flexOrders')
  host.setAttribute('aria-label',tr('形函数项数与吸合电压','Shape terms and pull-in voltage'))
  host.replaceChildren()
  for(const {order,fold:point} of convergence){
    const b=document.createElement('button')
    const selected=order===s.order
    b.innerHTML='<span>'+order+tr(' 项',order===1?' term':' terms')+'</span><b>'+fmt(point.voltage,6)+' V</b>'
    b.setAttribute('aria-pressed',selected)
    b.tabIndex=selected?0:-1
    b.onclick=()=>{
      flexStateView.order=order
      renderFlex()
      host.querySelector('[aria-pressed=true]').focus({preventScroll:true})
    }
    host.append(b)
  }
  atlasArrow(host)
  text('flexAgreement',tr('直接求解 ','Direct ')+fmt(ref.voltage,8)+' V · '+fmt(ref.u*100,5)+'% g')
  text('flexConvergence',tr('当前项数的吸合电压偏差 ','Current fold voltage difference ')+
    flexScientific(fold.voltage-ref.voltage)+' V · '+tr('单项偏差 ','One term ')+fmt(convergence[0].errorV,5)+' V')
  flexPaint()
}

function flexPolyline(points,x,y,stroke,dashed=false){
  const d=points.map(p=>x(p).toFixed(2)+','+y(p).toFixed(2)).join(' ')
  return '<polyline fill="none" stroke="'+stroke+'" stroke-width="3.5" stroke-linejoin="round"'+
    (dashed?' stroke-dasharray="8 6"':'')+' points="'+d+'"/>'
}
function flexPlotBranch(p,pair){
  const {fold,path}=flexResult
  const top=Math.ceil(fold.voltage/3)*3
  const x=q=>50+q.u*720,y=q=>214-185*q.voltage/top
  let svg='<svg viewBox="0 0 552 272" width="100%" aria-hidden="true">'
  for(let i=0;i<=3;i++){
    const py=y({voltage:top*i/3})
    svg+='<path stroke="#365364" d="M50 '+py+' H518"/><text x="38" y="'+(py+5)+'" text-anchor="end">'+(top*i/3)+'</text>'
  }
  for(const pct of [0,15,30,45,60]){
    svg+='<text x="'+x({u:pct/100})+'" y="240" text-anchor="middle">'+pct+'%</text>'
  }
  svg+='<text text-anchor="middle" x="280" y="267">'+tr('中点位移 / 气隙','Midpoint / gap')+'</text>'
  svg+=flexPolyline([path[0],...flexResult.origin,...path.slice(1).filter(q=>q.u<fold.u),fold],x,y,'#55e3cf')
  svg+=flexPolyline([fold,...path.filter(q=>q.u>fold.u)],x,y,'#ffb371',true)
  svg+='<path fill="none" stroke="#eeffff" stroke-dasharray="4 4" d="M'+x(p)+' 214 V'+y(p)+' H50"/>'
  svg+='<circle cx="'+x(fold)+'" cy="'+y(fold)+'" r="7" fill="#0a202f" stroke="#ffb371" stroke-width="3"/>'
  svg+='<circle cx="'+x(p)+'" cy="'+y(p)+'" r="5" fill="white"/>'
  if(pair)svg+='<path fill="none" stroke="#fff" stroke-dasharray="3 4" d="M'+x(pair)+' 214 V'+y(pair)+' H'+x(p)+'"/>'+
    '<circle cx="'+x(pair)+'" cy="'+y(pair)+'" r="5" fill="#0a202f" stroke="white" stroke-width="2"/>'
  const host=el('flexChart')
  host.innerHTML=svg+'</svg>'
  host.setAttribute('aria-label',tr('电压峰值 ','Voltage peak ')+fmt(fold.voltage,6)+' V · '+fmt(100*fold.u,3)+'% g')
}

function flexShowShape(p,pair){
  const {fold}=flexResult
  const px=q=>39+474*q.s,py=q=>53+175*q.w
  const active=flexProfile(p),peak=flexProfile(fold)
  let svg='<svg viewBox="0 0 552 272" width="100%" aria-hidden="true">'
  svg+='<path d="M39 53 H513 M39 140.5 H513" stroke="#375162" stroke-dasharray="3 5"/>'
  svg+='<path d="M24 31 V76 H39 V31 Z M513 31 V76 H528 V31 Z" fill="#9eb7c1"/>'
  svg+='<path d="M39 228 H513" stroke="#afc9d6" stroke-width="8"/>'
  svg+='<text x="276" y="261" text-anchor="middle">'+tr('固定电极','Fixed electrode')+'</text>'
  svg+='<path d="M276 42 V228" stroke="#536f80" stroke-dasharray="4 5"/>'
  svg+=flexPolyline(peak,px,py,'#ffb371',true)
  if(pair)svg+=flexPolyline(flexProfile(pair),px,py,'#bcb8ff',true)
  svg+=flexPolyline(active,px,py,'#55e3cf')
  svg+='<circle cx="276" cy="'+py({w:p.u})+'" r="5" fill="#fff"/>'
  svg+='<text x="276" y="27" text-anchor="middle">'+fmt(100*p.u,3)+'% g</text>'
  const host=el('flexDeformed')
  host.innerHTML=svg+'</svg>'
  host.setAttribute('aria-label',tr('梁中点向下位移 ','Downward midpoint displacement ')+fmt(p.u*1930,2)+' nm')
}
function flexPaint(){
  const {fold,path}=flexResult
  const pct=flexStateView.midpointPct
  const p=pct===null?fold:path[pct]
  const pair=flexPartner(flexResult,p)
  flexPlotBranch(p,pair)
  flexShowShape(p,pair)
  const cursor=el('flexCursor')
  cursor.value=Math.round(p.u*100)
  const label=fmt(p.u*100,3)+'% g'
  cursor.setAttribute('aria-valuetext',label)
  text('flexPercent',label)
  const atPeak=pct===null,stable=p.even>0&&p.odd>0
  for(const [id,active] of [['flexBefore',!atPeak&&stable],['flexPeak',atPeak],['flexAfter',!atPeak&&!stable]])
    el(id).setAttribute('aria-pressed',active)
  const state=atPeak?tr('吸合临界点','Pull-in fold'):stable?tr('稳定平衡','Stable equilibrium'):tr('不稳定平衡','Unstable equilibrium')
  text('flexStatus',state+' · '+fmt(p.voltage,6)+' V · '+fmt(p.u*1930,2)+' nm')
  text('flexMargins',tr('最低特征值 · 对称 ','Lowest eigenvalue · Even ')+flexScientific(p.even)+
    tr(' · 反对称 ',' · Odd ')+flexScientific(p.odd))
  text('flexMeaning',atPeak?tr('对称方向的增量刚度降至零。选择峰前或峰后，比较相同电压下的两个平衡点。','Incremental stiffness vanishes in a symmetric direction. Select Before or After to compare two equilibria at the same voltage.'):
    pair?tr('紫色虚线为同电压下的另一平衡形态，中点位移 ','The violet dashed shape has the same voltage at ')+
      fmt(pair.u*100,3)+'% g · '+(pair.even>0?tr('稳定','stable'):tr('失稳','unstable')):
      tr('当前电压在 0–65% g 范围内没有第二个平衡点。','There is no second equilibrium at this voltage within 0–65% g.'))
  el('flexStatus').parentElement.classList.toggle('flex-unstable',!atPeak&&!stable)
}

Object.assign(strings,{
  beamTag:['15 / 文献实测 · 静态吸合','15 / Published measurements · Static pull-in'],
  beamTitle:['九种梁长的吸合电压实测与留出预测','Measured and held-out pull-in voltages for nine lengths'],
  beamExport:['留出预测 CSV','Held-out predictions CSV'],
  beamIntro:['文献给出了九种长度的两端固支梁，每种长度测了五次吸合电压。预测某一梁长时，只用其余八种长度拟合。切换模型比较九组的均方根误差，点梁长查看五次读数。','The paper reports five pull-in voltages for each of nine clamped beam lengths. Each prediction uses a fit to the other eight lengths. Switch models to compare the root mean square error across all nine lengths, or select a length to see its five readings.'],
  beamPlotTitle:['吸合电压 / V','Pull-in / V'],beamLegend:['● 实测均值与范围　◇ 留出预测','● Mean and range　◇ Held-out prediction'],
  beamContinue:['每种长度只取一次，检查反演结果 ↘','Pick one reading per length ↘'],
  beamSource:['电压取自原文表 5–7，以 0.01 V 为单位存成整数。','Voltages from Tables 5–7 are stored as integer centivolts.'],
  repeatTag:['16 / 重复测量','16 / Repeated measurements'],
  repeatTitle:['从重复测量反推杨氏模量','Modulus estimates from repeated readings'],
  repeatIntro:['沿用第 15 区的 45 次静态测量，每种长度各选一个读数。对电压平方做无约束最小二乘，分离弯曲与张力的贡献。下图覆盖全部 5⁹ 种选法。','Choose one of five static readings for each beam length in section 15. An unconstrained least-squares fit to squared voltages separates the effects of bending and tension. The plot covers all 5⁹ choices.'],
  repeatId:['组合编号','Selection ID'],repeatGo:['查看','Inspect'],repeatMin:['最低模量','Minimum E'],repeatMax:['最高模量','Maximum E'],
  repeatBad:['下一个负值','Next negative fit'],repeatExport:['当前组合 CSV','Selection CSV'],
  repeatPlotTitle:['杨氏模量 E · 组合数','Young’s modulus E · Counts'],
  repeatPick:['每种梁长各选一个吸合电压 / V','Pick a pull-in voltage per beam length / V'],
  repeatScope:['组合编号有九个五进制位，最低位记录 220 µm 梁选了第几次读数。数值相同的两次读数仍分开计数。原表未说明不同梁长的测量如何配对，这张分布图只反映选取读数对拟合结果的影响。','Each of the nine base-five digits selects a reading. The last digit selects one for the 220 µm beam. Equal readings in different rows count separately. The paper gives no pairing across lengths, so the distribution shows only how the choice of readings affects the fit.']
})
const beamNames={bending:['纯弯曲','Bending'],membrane:['纯张力','Tension'],power:['经验幂律','Power law'],
  stress:['弯曲与张力','Bending + tension'],stretch:['含轴向伸长','With stretching']}
let beamResults
function getBeamResults(){return beamResults??=beamStudy(BEAM_DATA)}
const repeatBasis=squaredBeamBasis(BEAM_DATA)
let beamState={...BEAM_DEFAULT},repeatId=REPEAT_DATA.minId
el('beamExport').onclick=()=>save('beam.csv',beamCsv(beamResults),'text/csv')
el('beamContinue').onclick=()=>jumpLab('repeats')
function showBeamPlot(m,selected){
  const groups=beamResults.groups
  const x=i=>69+72*i,y=v=>236-(v-7)*26
  const svg=['<rect x="'+(x(selected)-28)+'" y="11" width="56" height="238" rx="6" fill="#18394a"/>']
  for(let v=7;v<=15;v+=2){
    svg.push('<path stroke="#304b5b" d="M 43 '+y(v)+' H 688"/>')
    svg.push('<text text-anchor="end" x="33" y="'+(y(v)+6)+'" fill="#bcd3df">'+v+'</text>')
  }
  for(let i=0;i<9;i++){
    const {lengthUm,volts,mean}=groups[i],px=x(i),py=y(m.held[i].prediction)
    const top=y(Math.max(...volts)),bottom=y(Math.min(...volts))
    svg.push('<g stroke="#5ce3d0" stroke-width="3" fill="#5ce3d0"><path d="M '+px+' '+top+' V '+bottom+' M '+(px-7)+' '+top+' h14 M '+(px-7)+' '+bottom+' h14"/><circle cx="'+px+'" cy="'+y(mean)+'" r="4"/></g>')
    svg.push('<path fill="#0b2635" stroke="#ffb374" stroke-width="3" d="M '+(px+13)+' '+(py-7)+' l7 7 -7 7 -7 -7z"/>')
    svg.push('<text x="'+(px+4)+'" y="273" text-anchor="middle" fill="'+(i===selected?'#fff':'#bbcfda')+'">'+lengthUm+'</text>')
  }
  const host=el('beamPlot')
  host.innerHTML='<svg width="100%" viewBox="0 0 706 288" aria-hidden="true" font-size="17" font-family="monospace">'+svg.join('')+'</svg>'
  host.setAttribute('aria-label',tr('梁长 µm，均值与预测 V。','Length in µm, mean and prediction in V. ')+
    groups.map((g,i)=>[g.lengthUm,fmt(g.mean,3),fmt(m.held[i].prediction,3)].join(' / ')).join(' · '))
}
function renderBeam(){
  getBeamResults()
  const {model,lengthUm}=beamState
  const g=beamResults.groups.find(r=>r.lengthUm===lengthUm)
  const selected=beamResults.groups.indexOf(g)
  const m=beamResults.models.find(r=>r.model===model),r=m.held[selected]
  const models=el('beamModels'),lengths=el('beamLengths')
  models.setAttribute('aria-label',tr('按模型比较留出均方根误差','Compare held RMSE by model'))
  lengths.setAttribute('aria-label',tr('梁长 / µm','Beam length / µm'))
  models.replaceChildren()
  lengths.replaceChildren()
  for(const item of beamResults.models){
    const b=document.createElement('button')
    b.innerHTML='<span>'+tr(...beamNames[item.model])+'</span><b>RMSE '+fmt(item.rmse,3)+' V</b>'
    b.setAttribute('aria-pressed',String(item===m))
    b.tabIndex=item===m?0:-1
    b.onclick=()=>{beamState.model=item.model;renderBeam();models.querySelector('[aria-pressed=true]').focus({preventScroll:true})}
    models.append(b)
  }
  for(const group of beamResults.groups){
    const b=document.createElement('button')
    b.textContent=group.lengthUm
    b.setAttribute('aria-label',group.lengthUm+' µm')
    b.setAttribute('aria-pressed',String(group===g))
    b.tabIndex=group===g?0:-1
    b.onclick=()=>{beamState.lengthUm=group.lengthUm;renderBeam();lengths.querySelector('[aria-pressed=true]').focus({preventScroll:true})}
    lengths.append(b)
  }
  for(const host of [models,lengths])atlasArrow(host)
  showBeamPlot(m,selected)
  text('beamSelection',tr('留出 ','Held out ')+lengthUm+' µm · '+tr(...beamNames[model]))
  text('beamObservations',g.volts.map(v=>fmt(v)).join(' · ')+' V')
  const stats=[[tr('实测均值','Mean'),g.mean],[tr('留出预测','Predicted'),r.prediction],[tr('预测 − 实测','Error'),r.error]]
  el('beamValues').innerHTML=stats.map(([key,v])=>'<div><span>'+key+'</span><b>'+fmt(v,3)+' V</b></div>').join('')
  const estimates=model==='power'?['V ∝ L⁻ⁿ','n = '+fmt(r.exponent,4)]:[
    ...(model!=='membrane'?['E = '+fmt(r.youngGpa,2)+' GPa']:[]),...(model!=='bending'?['σ = '+fmt(r.stressMpa,3)+' MPa']:[]),
    tr('中点位移 ','Midpoint ')+fmt(r.midGapFraction*100,2)+'% g']
  text('beamMaterial',estimates.join(' · '))
  text('beamRounding',lengthUm===240?tr('表 7 列出的均值为 11.36 V。按表中五个读数复算得到 11.37 V，本区采用复算值。','Table 7 lists 11.36 V. Its five readings average 11.37 V, which is used here.'):
    tr('表列均值 ','Printed mean ')+fmt(g.reportedMean)+' V · '+tr('五次读数的总体标准差 ','Population SD of five readings ')+fmt(g.sd,3)+' V')
  text('beamExplain',tr('全组拟合时，线性弯曲与张力模型给出 E = 102.81 GPa，加入轴向伸长后为 33.37 GPa。两者的留出 RMSE 只差约 0.004 V。电压预测接近，仍无法唯一确定材料参数。静态试验未测量第 01 区的动态器件。','Using all lengths, the linear fit gives E = 102.81 GPa and the stretching fit gives 33.37 GPa. Their held RMSE differs by only about 0.004 V. Similar voltage predictions leave material parameters ambiguous. These static tests do not measure the dynamic device in section 01.'))
}

function chooseRepeat(id){
  repeatId=beamRepeatId(id)
  renderRepeat()
}
el('repeatForm').onsubmit=e=>{
  e.preventDefault()
  chooseRepeat(el('repeatId').valueAsNumber)
}
el('repeatMin').onclick=()=>chooseRepeat(REPEAT_DATA.minId)
el('repeatMax').onclick=()=>chooseRepeat(REPEAT_DATA.maxId)
el('repeatBad').onclick=()=>{
  const bad=REPEAT_DATA.invalidYoung
  chooseRepeat(bad[(bad.indexOf(repeatId)+1)%bad.length])
}
el('repeatExport').onclick=()=>save('repeat.csv',beamRepeatCsv(repeatBasis,repeatId),'text/csv')
function renderRepeat(){
  const row=beamCombination(repeatBasis,repeatId)
  const {youngGpa:e,stressMpa:s}=row
  const {count,histogram,first,invalidYoung,youngGpa}=REPEAT_DATA
  const bin=Math.min(41,Math.max(0,1+Math.floor(e/5)))
  const peak=Math.max(...histogram)
  const host=el('repeatHist')
  el('repeatId').value=repeatId
  host.setAttribute('aria-label',tr(...strings.repeatPlotTitle))
  host.replaceChildren()
  const name=i=>i===0?'E < 0':i===41?'E ≥ 200':(i-1)*5+' ≤ E < '+5*i
  histogram.forEach((n,i)=>{
    const b=document.createElement('button')
    b.innerHTML='<i style="height:'+n*100/peak+'%"></i>'
    b.title=name(i)+' GPa · '+atlasNumber(n)
    b.setAttribute('aria-label',b.title)
    b.setAttribute('aria-pressed',String(i===bin))
    b.disabled=!n
    b.tabIndex=i===bin?0:-1
    b.onclick=()=>{chooseRepeat(first[i]);host.children[i].focus({preventScroll:true})}
    host.append(b)
  })
  atlasArrow(host,1)
  el('repeatTicks').innerHTML=['<0',0,50,100,150,'≥200'].map((v,i)=>'<span style="grid-column:'+([1,2,12,22,32,42][i])+'">'+v+'</span>').join('')
  text('repeatBin',name(bin)+' GPa · '+atlasNumber(histogram[bin])+' / '+atlasNumber(count))
  text('repeatSummary','#'+row.id+' · E = '+fmt(e,2)+' GPa · σ = '+fmt(s,3)+' MPa')
  text('repeatVerdict',e<0?tr('负模量不符合该梁的物理约束。这里保留无约束解，便于找出使反演失效的选法。','Negative stiffness violates the beam model. Keeping the unconstrained result exposes selections that break the inference.'):
    tr('这组读数给出正模量。尝试改变最长或最短梁的一个读数，观察反演值。','This choice gives a positive modulus. Change one reading for the shortest or longest beam and inspect the fit.'))
  el('repeatVerdict').classList.toggle('unphysical',e<0)
  const {bounded,free,flips,nearest}=beamDiagnostic(repeatBasis,row.id)
  text('repeatBoundary',tr('非负约束下','Nonnegative fit')+' E = '+fmt(bounded.youngGpa,2)+' GPa · σ = '+
    fmt(bounded.stressMpa,3)+' MPa · '+tr('平方电压 RMSE（自由 → 非负）','RMSE in squared voltage (free → bounded) ')+
    fmt(free.rmseV2,4)+' → '+fmt(bounded.rmseV2,4)+' V²')
  text('repeatAlternatives',tr('只换一个读数，36 种替换中有 '+flips+' 种改变 E 的符号。',flips+' of 36 single-reading substitutions change the sign of E.')+
    (nearest?tr(' 按钮展示改变量最小的一种。',' Try the smallest voltage change that flips the sign.'):''))
  const flip=el('repeatFlip')
  flip.hidden=!nearest
  flip.textContent=nearest?nearest.lengthUm+' µm · '+fmt(nearest.from)+' → '+fmt(nearest.to)+' V · #'+nearest.id:''
  flip.onclick=nearest?()=>chooseRepeat(nearest.id):null
  text('repeatStats',tr('共 '+invalidYoung.length+' 组出现负值。第 5 至 95 百分位为 ',invalidYoung.length+' negative fits. The 5th to 95th percentiles span ')+
    fmt(youngGpa[1])+'–'+fmt(youngGpa[5])+' GPa'+tr('。该范围描述组合分布，不能当作置信区间。','. This range describes selections and gives no confidence interval.'))
  const picks=el('repeatChoices')
  picks.replaceChildren()
  for(const [j,g] of repeatBasis.groups.entries()){
    const group=document.createElement('div')
    group.setAttribute('role','group')
    group.setAttribute('aria-label',g.lengthUm+' µm')
    const label=document.createElement('strong')
    label.textContent=g.lengthUm+' µm'
    group.append(label)
    for(const [i,v] of g.volts.entries()){
      const b=document.createElement('button')
      b.textContent=fmt(v)
      b.setAttribute('aria-label',g.lengthUm+' µm · #'+(i+1)+' · '+fmt(v)+' V')
      b.setAttribute('aria-pressed',String(row.indices[j]===i))
      b.tabIndex=row.indices[j]===i?0:-1
      b.onclick=()=>{
        chooseRepeat(beamChoice(repeatId,j,i))
        picks.children[j].children[i+1].focus({preventScroll:true})
      }
      group.append(b)
    }
    atlasArrow(group,1)
    picks.append(group)
  }
}

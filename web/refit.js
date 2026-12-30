Object.assign(strings,{
  refitTag:['18 / 参数反演 · 整组留出','18 / Material inference · Grouped predictions'],
  refitTitle:['梁模型阶数与留出预测误差','Model order and held-out prediction error'],
  refitExport:['重拟合 CSV','Refit CSV'],
  refitIntro:['第 17 区固定了材料参数。这里每次改变项数都要重新拟合杨氏模量和拉应力。预测某一梁长时只用其余八种长度拟合。点一列比较该梁长的预测误差。','Section 17 keeps the material parameters fixed. Here each change in the number of terms triggers a new fit for Young’s modulus and tensile stress. Each prediction uses only the other eight lengths. Select a column to compare errors for that length.'],
  refitOrder:['形函数项数','Terms'],refitPlotTitle:['预测 − 实测 / V','Predicted − measured / V'],
  refitLegend:['橙色单项 · 青色当前','Orange one term · Teal selected'],
  refitAxis:['梁长 / µm · 中线为 0，上正下负，范围 ±0.4 V','Length / µm · Zero at center, positive above, range ±0.4 V'],
  refitPlan:['规划九次新测量 ↘','Plan nine new readings ↘'],
  planTag:['19 / 实验设计 · 九次预算','19 / Experimental design · Nine readings'],
  planTitle:['九次测量的梁长分配方案','Allocating nine readings across beam lengths'],
  planExport:['分配方案 CSV','Allocation CSV'],
  planIntro:['先设定九次测量至少要覆盖几种梁长。程序枚举 24,310 种分配。对每种分配，取两种 12 项模型的 20 组拟合参数中最低的 D 效率作为得分，再选得分最高的方案。也可以自己调整各梁长的测量次数。','Choose the minimum number of lengths. The lab enumerates 24,310 allocations and maximizes the worst D-efficiency across 20 fits of the two 12-term models. Reassign your nine readings below.'],
  planNoise:['误差设定','Error scale'],planEqual:['各梁长相同','Equal for all lengths'],planObserved:['各组五次读数的标准差','SD of five readings per length'],
  planFront:['最优方案的最差 D 效率','Best worst-case D-efficiency'],planAxis:['横轴为最少梁长数','Minimum lengths'],
  planUse:['采用最优方案','Use optimum'],planReset:['每种一次','One each'],
  planCustom:['我的分配 · 每格代表一次测量','My plan · One block per reading'],
  planFrom:['从 / µm','From / µm'],planTo:['到 / µm','To / µm'],planMove:['移动一次','Move one'],
  planScope:['假设测量误差相互独立。对每组参数，用两参数信息矩阵的行列式除以不限制梁长数时能取得的最大值，再开平方。分配得分取 20 组中的最小值。只反复测最长和最短的梁可以提高辨识效率，但缺少中间长度来检验模型。每组只有五次读数，标准差的估计也有不确定性。','Errors are assumed independent. For each fit, take the square root of the information determinant divided by its unrestricted maximum, then take the minimum over 20 fits. Repeating only the two endpoints can improve precision but leaves no interior lengths for checking the model. Each estimated SD uses only five readings.']
})
let refitView={...REFIT_DEFAULT},planView=planSettings(PLAN_DEFAULT)
const planProblems=new Map()
for(const n of FLEX_ORDERS)el('refitOrder').add(new Option(String(n),String(n)))
el('refitModel').onchange=e=>{refitView.model=e.target.value;renderRefit()}
el('refitOrder').onchange=e=>{refitView.order=Number(e.target.value);renderRefit()}
el('refitExport').onclick=()=>save('refit.csv',refitCsv(REFIT_DATA.studies),'text/csv')
el('refitPlan').onclick=()=>jumpLab('allocation')
function renderRefit(){
  const {model,lengthUm,order}=refitSettings(refitView)
  el('refitModel').value=model
  el('refitOrder').value=order
  const source=n=>REFIT_DATA.studies.find(r=>r.model===model&&r.order===n)
  const initial=source(1),study=source(order)
  const i=(lengthUm-220)/10,r=study.held[i]
  text('refitRMSE','RMSE '+fmt(initial.rmse,5)+' → '+fmt(study.rmse,5)+' V')
  const host=el('refitErrorChart')
  host.replaceChildren()
  host.setAttribute('aria-label',tr(...strings.refitPlotTitle))
  const bar=v=>'<i style="bottom:'+Math.min(50,50+125*v)+'%;height:'+Math.abs(125*v)+'%"></i>'
  const signed=v=>(v>=0?'+':'')+fmt(v,3)
  for(const [k,row] of study.held.entries()){
    const b=document.createElement('button')
    const prior=initial.held[k]
    b.setAttribute('aria-pressed',k===i)
    b.tabIndex=k===i?0:-1
    b.title=row.lengthUm+' µm · '+signed(prior.error)+' → '+signed(row.error)+' V'
    b.setAttribute('aria-label',b.title)
    b.innerHTML='<span>'+bar(prior.error)+bar(row.error)+'</span><b>'+row.lengthUm+'</b>'
    b.onclick=()=>{
      refitView.lengthUm=row.lengthUm
      renderRefit()
      host.children[k].focus({preventScroll:true})
    }
    host.append(b)
  }
  atlasArrow(host,1)
  text('refitSelection',tr('留出 ','Held out ')+lengthUm+' µm')
  text('refitObservation',tr('实测均值 ','Measured mean ')+fmt(r.observed,3)+' V')
  el('refitPair').innerHTML=[initial,study].map(({order:n,held},j)=>
    '<div><span>'+n+tr(' 项',n===1?' term':' terms')+'</span><b>'+fmt(held[i].prediction,4)+' V</b><small>Δ '+signed(held[i].error)+' V</small></div>').join('')
  text('refitEstimate',tr('八组拟合 ','Eight-length fit ')+'E = '+fmt(r.youngGpa,2)+' GPa · σ = '+fmt(r.stressMpa,3)+' MPa')
  const stats=[[tr('全组拟合 E','Full fit E'),'youngGpa',' GPa'],[tr('全组拟合 σ','Full fit σ'),'stressMpa',' MPa'],[tr('条件数','Condition number'),'condition','']]
  el('refitSummary').innerHTML=stats.map(([name,key,unit])=>'<div>'+name+'<b>'+fmt(initial.full[key],3)+' → '+fmt(study.full[key],3)+unit+'</b></div>').join('')
  text('refitExplain',tr('条件数来自电压对 E、σ 相对变化的灵敏度矩阵。数值越大，越难区分两种参数的影响。当前留出 RMSE 相对单项变化 ',
    'The condition number uses voltage sensitivities to relative changes in E and σ. Larger values make these effects harder to separate. Change in held RMSE from one term ')+signed((study.rmse-initial.rmse)*1000)+' mV')
}

function activePlan(){
  const {noise}=planView
  if(!planProblems.has(noise))planProblems.set(noise,planSolve(REFIT_DATA.scenarios,getBeamResults().groups,noise))
  return planProblems.get(noise)
}
for(let i=0;i<9;i++)for(const id of ['planFrom','planTo'])
  el(id).add(new Option(String(220+i*10),String(i)))
el('planTo').value='8'
el('planNoise').onchange=e=>{planView.noise=e.target.value;renderPlan()}
el('planExport').onclick=()=>save('allocation.csv',planCsv(activePlan(),planView.counts),'text/csv')
el('planUse').onclick=()=>{
  planView.counts=[...activePlan().frontier[planView.minimum-2].counts]
  renderPlan()
}
el('planReset').onclick=()=>{planView.counts=[...PLAN_DEFAULT.counts];renderPlan()}
function planMoveState(){
  el('planMove').disabled=el('planFrom').value===el('planTo').value
}
el('planFrom').onchange=el('planTo').onchange=planMoveState
el('planMove').onclick=()=>{
  planView.counts=planTransfer(planView.counts,Number(el('planFrom').value),Number(el('planTo').value))
  renderPlan()
}
function renderPlan(){
  const {minimum,noise,counts}=planSettings(planView)
  el('planNoise').value=noise
  const problem=activePlan()
  const best=problem.frontier[minimum-2],mine=planEvaluate(problem,counts)
  text('planFeasible',tr('至少 '+minimum+' 种梁长 · '+atlasNumber(best.feasible)+' 个可行方案',
    'At least '+minimum+' lengths · '+atlasNumber(best.feasible)+' feasible plans'))
  const host=el('planFrontier')
  host.setAttribute('aria-label',tr(...strings.planFront))
  host.replaceChildren()
  for(const r of problem.frontier){
    const b=document.createElement('button')
    b.setAttribute('aria-pressed',minimum===r.minimum)
    b.tabIndex=minimum===r.minimum?0:-1
    b.setAttribute('aria-label',tr('至少 '+r.minimum+' 种','At least '+r.minimum)+' · '+fmt(r.efficiency*100,2)+'%')
    b.innerHTML='<span><i style="height:'+r.efficiency*100+'%"></i></span><b>'+r.minimum+'</b><small>'+fmt(100*r.efficiency,0)+'%</small>'
    b.onclick=()=>{
      planView.minimum=r.minimum
      renderPlan()
      host.children[r.minimum-2].focus({preventScroll:true})
    }
    host.append(b)
  }
  atlasArrow(host,1)
  text('planBest',tr('最优 ','Best ')+fmt(best.efficiency*100,2)+'% · '+best.counts.join(' / ')+
    (best.ties>1?tr(' · 两组并列',' · Two tied plans'):''))
  text('planComparison',tr('我的分配 ','My plan ')+fmt(mine.efficiency*100,2)+'%')
  text('planCurrent',tr('覆盖 '+mine.distinct+' 种梁长 · 最优值 ','Covers '+mine.distinct+' lengths · Best ')+fmt(best.efficiency*100,2)+'%')
  const gap=100*(best.efficiency-mine.efficiency)
  const scenario=REFIT_DATA.scenarios[mine.scenario]
  const source=tr(...beamNames[scenario.model])+' · '+(scenario.omit<0?tr('全组','All groups'):tr('留出 ','Held out ')+(220+scenario.omit*10)+' µm')
  text('planVerdict',mine.distinct<minimum?tr('未满足覆盖条件。再增加 '+(minimum-mine.distinct)+' 种梁长。','Coverage shortfall of '+(minimum-mine.distinct)+' lengths.'):
    gap<1e-8?tr('已达到当前覆盖条件下的最优效率。','This plan attains the optimum for the selected coverage.'):
      tr('还差 '+fmt(gap,2)+' 个百分点。最低效率对应 ','Gap of '+fmt(gap,2)+' percentage points. Limiting fit ')+source)
  el('planVerdict').classList.toggle('plan-short',mine.distinct<minimum)
  const draw=(n,i)=>'<div><span>'+(220+i*10)+' µm</span><b>'+n+'</b><div aria-hidden="true">'+'<i></i>'.repeat(n)+'</div></div>'
  el('planCounts').innerHTML=counts.map(draw).join('')
  const from=el('planFrom')
  for(let i=0;i<9;i++)from.options[i].disabled=!counts[i]
  if(!counts[Number(from.value)])from.value=String(counts.findIndex(n=>n>0))
  planMoveState()
}

Object.assign(strings,{
  ratioTag:['46 / 数字电路 · 有理数比较','46 / Logic · Rational comparison'],
  ratioTitle:['移位相加实现脉宽比较','A shift-add test for pulse duration'],
  ratioClear:['清除故障','Clear faults'],ratioExport:['逐拍 CSV','Clock CSV'],
  ratioIntro:['用分数 a/b 表示允许的时长。电路做 14 次移位加法，分别算出左积 (N+B)b 和右积 ra。输入合法且存储校验通过时，左积小于或等于右积就放行。','The table stores the permitted duration as a fraction a/b. Fourteen shift-and-add steps compute (N+B)b on the left and ra on the right. For a valid input that passes the memory checks, the request goes through if the left product is no larger than the right.'],
  ratioSync:['切到电压所在页','Match page to voltage'],ratioGate:['对照上取整 ↗','Compare ceiling ↗'],
  ratioPage:['配置页','Page'],ratioLoaded:['装入页','ROM page'],ratioSwap:['错址异或','Address XOR'],
  ratioProduct:['左积与右积 · 二进制','Products · binary'],ratioCompare:['阈值与读出','Limit and readout'],
  ratioRead:['读表','Read'],ratioDigitEnd:['乘积完成','Products'],ratioDone:['判定','Verdict'],
  ratioWord:['点击翻转存储位 · 47 → 0','Toggle memory bits · 47 → 0'],
  ratioPlayback:['第 57 页串口回放 · 256 帧','Page 57 UART · 256 frames'],
  ratioNote:['配置页决定可接受的电压。装入页表示实际使用的 ROM 内容。只对第 57 页做了电路仿真和布局布线。其他页按同一规则计算。','The configured page sets the voltage range. ROM page selects the actual image. Only page 57 has circuit simulation and routing results. Other pages use the same mathematical rule.']
})
let ratioState=ratioSettings(RATIO_DEFAULT),ratioView=null
const ratioNames={
  first:['恢复放行','Recovered'],excess:['差 41','Miss by 41'],equal:['两积相等','Equal products'],
  stop:['增加余量','Extra tail'],seven:['检出七位','Seven detected'],eight:['漏检八位','Eight missed'],
  mixed:['错址加四位','Wrong row + four'],cross:['错页加两位','Wrong page + two'],
  page:['电压不在本页','Off page'],last:['末页','Last page']
}
const ratioFields=[['Mv','mv'],['Ticks','ticks'],['Tail','tail'],['Rc','rc'],['Page','page'],['Loaded','loaded'],['Swap','swap']]
function ratioChange(patch){
  ratioState=ratioSettings({...ratioState,...patch})
  renderRatio()
}
for(const key of Object.keys(ratioNames)){
  const b=document.createElement('button')
  b.dataset.example=key
  b.onclick=()=>ratioChange(RATIO_EXAMPLES[key])
  el('ratioExamples').append(b)
}
PACKED_PROFILES.forEach((r,i)=>el('ratioProfile').add(new Option('',String(i))))
el('ratioProfile').onchange=e=>ratioChange({profile:Number(e.target.value)})
for(const [id,k] of ratioFields){
  const f=el('ratio'+id)
  f.onchange=()=>{
    if(f.reportValidity())ratioChange({[k]:f.valueAsNumber})
    else f.value=ratioState[k]
  }
}
el('ratioCursor').oninput=e=>ratioChange({cursor:e.target.valueAsNumber})
el('ratioRead').onclick=()=>ratioChange({cursor:1})
el('ratioDigitEnd').onclick=()=>ratioChange({cursor:15})
el('ratioDone').onclick=()=>ratioChange({cursor:16})
el('ratioClear').onclick=()=>ratioChange({loaded:ratioState.page,swap:0,bits:[]})
el('ratioSync').onclick=()=>ratioChange({page:ratioState.mv>>8,loaded:ratioState.mv>>8})
el('ratioGate').onclick=()=>{
  const {profile,mv,ticks,tail,rc}=ratioState
  gateChange({profile,mv,ticks,tail,rc,cancel:0,cursor:null})
  jumpLab('gateLab')
}
el('ratioLoad').onclick=()=>{
  const f=el('ratioFrame')
  if(f.reportValidity())ratioChange(ratioFrame(RATIO_REPLAY,f.valueAsNumber))
}
el('ratioExport').onclick=()=>save('ratio-clocks.csv',ratioCsv(ratioView),'text/csv')
for(let i=47;i>=0;i--){
  const b=document.createElement('button')
  b.dataset.bit=i
  b.dataset.kind=i>=28?'check':i>=14?'b':'a'
  b.onclick=()=>{
    const bits=new Set(ratioState.bits)
    if(bits.has(i))bits.delete(i)
    else bits.add(i)
    ratioChange({bits:[...bits].sort((a,b)=>a-b)})
  }
  el('ratioBits').append(b)
}
function ratioProducts(v){
  const {at,settings:s}=v
  let svg='<svg width="100%" viewBox="0 0 556 214">'
  for(const [i,n] of [at.left,at.right].entries()){
    const y=34+78*i
    const color=i?'#ffb371':'#55e3cf'
    svg+='<text x="16" y="'+y+'">'+(i?'ra':'(N+B)b')+'</text><text x="538" y="'+y+'" text-anchor="end">'+n+'</text>'
    for(let j=0;j<28;j++){
      const x=16+18.75*j,bit=(n>>(27-j))&1
      svg+='<rect x="'+x+'" y="'+(y+10)+'" width="16" height="27" rx="2" fill="'+(bit?color:'#27465a')+'"/>'+
        '<text x="'+(x+8)+'" y="'+(y+30)+'" text-anchor="middle" style="font-size:15px;fill:'+(bit?'#0e2b3e':'#aec6d0')+'">'+bit+'</text>'
    }
  }
  for(let t=0;t<=16;t++){
    const active=t===s.cursor,x=16+t*31
    svg+='<rect x="'+x+'" y="168" width="28" height="33" rx="4" fill="'+(active?'#ffb371':'#29495b')+'"/>'+
      '<text x="'+(x+14)+'" y="190" text-anchor="middle" style="font-size:15px;fill:'+(active?'#163346':'#d4e7ef')+'">'+t+'</text>'
  }
  const box=el('ratioScope')
  box.innerHTML=svg+'</svg>'
  box.onclick=e=>{
    const {x,y}=new DOMPoint(e.clientX,e.clientY).matrixTransform(box.querySelector('svg').getScreenCTM().inverse())
    if(y>=162&&x>=16&&x<543)ratioChange({cursor:Math.floor((x-16)/31)})
  }
  text('ratioDigit',at.bit===null?tr('右积 − 左积 ','Right − left ')+at.margin:
    tr('第 ','Bit ')+at.bit+tr(' 位 · 输入 ',' · Inputs ')+at.n+' / '+at.r+tr(' · 差 ',' · Δ ')+at.margin)
}
function renderRatio(){
  const v=ratioView=ratioStudy(PACKED_DATA,ratioState)
  const {settings:s,output,at,clean,nominal,source}=v
  el('ratioExamples').setAttribute('aria-label',tr('整数比较示例','Comparison examples'))
  for(const b of el('ratioExamples').children){
    const k=b.dataset.example
    b.textContent=tr(...ratioNames[k])
    b.setAttribute('aria-pressed',Object.entries(RATIO_EXAMPLES[k]).every(([key,value])=>
      key==='cursor'||(key==='bits'?s.bits.join(',')===value.join(','):s[key]===value)))
  }
  for(const [i,r] of PACKED_PROFILES.entries())el('ratioProfile').options[i].text=
    i+' '+(r.model==='stretch'?tr('伸长','Stretch'):tr('应力','Stress'))+' '+r.lengthUm+'µm '+r.pct+'%g '+r.shuntPct+'%Cg₀'
  el('ratioProfile').value=s.profile
  for(const [id,key] of ratioFields)el('ratio'+id).value=s[key]
  el('ratioCursor').value=s.cursor
  el('ratioSync').disabled=!s.mv||s.mv>24000
  el('ratioClear').disabled=!s.bits.length&&!s.swap&&s.page===s.loaded
  const verdict=[tr('等待','Pending'),tr('放行','Pass'),tr('无结论','Inconclusive'),tr('参数越界','Invalid'),tr('存储故障','Word fault'),tr('超过 8 RC','Beyond 8 RC')]
  const label=i=>i+' · '+verdict[i]
  const summary=[
    [tr('无故障终值','Clean final'),label(clean.status),clean.pass],
    [tr('本拍状态','This clock'),label(at.status),at.status===1&&!v.extra],
    [tr('最终判定对照','Final comparison'),v.extra?tr('误放行','False pass'):v.silent?tr('漏检','Undetected'):
      output.status===4?tr('已拦截','Detected'):tr('一致','Match'),!v.silent]]
  el('ratioSummary').innerHTML=summary.map(([key,value,ok])=>
    '<div data-ok="'+ok+'"><span>'+key+'</span><b>'+value+'</b></div>').join('')
  const phase=[tr('接收','Accept'),tr('读表','Read')][s.cursor]??(s.cursor===16?tr('判定','Verdict'):tr('累加','Accumulate'))
  text('ratioPhase',phase+' · '+s.cursor+' / 16')
  text('ratioAddress',tr('地址 ','Row ')+v.index+' → '+v.address)
  ratioProducts(v)
  const fraction=f=>f?f[0]+' / '+f[1]:'—'
  const rows=[[tr('配置页通过端点','Configured limit'),fraction(nominal.bracket)],
    [tr('缩减后','Stored limit'),fraction(nominal.cut)],[tr('读出来源','Read source'),source.profile+' · '+source.mv+' mV'],
    [tr('收到的分数','Received fraction'),s.cursor?fraction([output.decoded.a,output.decoded.b]):'—']]
  el('ratioDetails').innerHTML=rows.map(([key,value])=>'<div><span>'+key+'</span><b>'+value+'</b></div>').join('')
  text('ratioSyndrome',tr('综合征 ','Syndrome ')+(s.cursor?at.syndrome:'—')+tr(' · 翻转 ',' · Flips ')+s.bits.length)
  text('ratioWordHex','0x'+v.word)
  const word=BigInt('0x'+v.word)
  el('ratioBits').setAttribute('aria-label',tr('逐位注入故障','Inject storage faults'))
  for(const b of el('ratioBits').children){
    const j=Number(b.dataset.bit),bit=Number((word>>BigInt(j))&1n)
    const name=j>=28?tr('校验','Check'):j>=14?tr('分母','Denominator'):tr('分子','Numerator')
    b.setAttribute('aria-pressed',s.bits.includes(j))
    b.setAttribute('aria-label',name+tr(' · 位 ',' · bit ')+j+' = '+bit)
    b.innerHTML='<small>'+j+'</small><b>'+bit+'</b>'
  }
  text('ratioExplain',tr('47–28 校验，27–14 分母，13–0 分子。','47–28 check, 27–14 denominator, 13–0 numerator. ')+
    (v.extra?tr('故障未检出，放行超过原判据的请求。','An undetected fault admits a request outside the original bound.'):
    s.page!==s.loaded?tr('装错页超出同页错址保证。','A different ROM image lies outside the same-page guarantee.'):
    tr('固定地址检出 1–7 位翻转。同页错址叠加至多 3 位翻转仍能检出。','Detects 1–7 flips at the intended address and up to 3 flips with a wrong row on the same page.')))
  text('ratioImage',tr('配置第 ','Configured page ')+s.page+tr(' 页 · ',' · ')+Math.max(1,s.page*256)+'–'+Math.min(24000,s.page*256+255)+' mV')
}

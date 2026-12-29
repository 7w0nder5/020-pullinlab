// Orthographic schematic. z is deliberately magnified to show the moving gap.
// Generate the fixed layers once and update only the moving assembly and flexures.
const project = (x,y,z) => [210+(x-y)*0.91, 211+(x+y)*0.425-z]
const pt = (...p) => project(...p).map(n=>n.toFixed(2)).join(',')
const shape = (coords, paint) => `<polygon points="${coords.map(p=>pt(...p)).join(' ')}" ${paint}/>`
function block(x,y,w,h,z,depth,paint,edge,side,stroke) {
  const a=x+w,b=y+h
  return shape([[x,b,z],[a,b,z],[a,b,z-depth],[x,b,z-depth]],`fill="${edge}"`)
    +shape([[a,y,z],[a,b,z],[a,b,z-depth],[a,y,z-depth]],`fill="${side}"`)
    +shape([[x,y,z],[a,y,z],[a,b,z],[x,b,z]],`fill="${paint}" stroke="${stroke}" stroke-width=".9"`)
}
function plateScene(){
  let grid='', slots='', back='', front='', etch='', stops=''
  for (let n=-100;n<=100;n+=10) {
    grid+=`M${pt(-113,n,1)} L${pt(113,n,1)} M${pt(n,-101,1)} L${pt(n,101,1)} `
  }
  for(let i=-3;i<=3;i++)for(let j=-3;j<=3;j++){
    const [x,y]=project(i*15,j*15,0)
    slots+=`<ellipse cx="${x}" cy="${y+0.8}" rx="4.2" ry="2.1" fill="#ffe5b5"/>
      <ellipse cx="${x}" cy="${y}" rx="4.2" ry="2.1" fill="#412b20"/>
      <ellipse cx="${x}" cy="${y+.7}" rx="3.6" ry="1.25" fill="#1d3841"/>`
  }
  for (const a of [-1,1])for (const b of [-1,1]){
    const x=a*103, y=b*39
    const contact=block(x-9,y-11,18,22,73,72,'#aac5d0','#3c6073','#577688','#d5e5ee')
      +block(x-10,y-12,20,24,77,4,'url(#gold)','#996034','#9f5a28','#ffdcab')
    if (a<0) back+=contact
    else front+=contact
    stops+=block(a*55-5,b*55-5,10,10,17,12,'#e8e9ce','#526d79','#7793a0','#a0c9c7')
    etch+=`M${pt(x,y,1)} L${pt(x,b*80,1)} L${pt(a*65,b*80,1)} L${pt(a*52,b*93,1)} `
    etch+=`M${pt(x-a*6,y,1)} L${pt(x-a*6,b*74,1)} L${pt(a*62,b*74,1)} L${pt(a*46,b*90,1)} `
  }
  return `<svg viewBox="0 0 420 316" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="gold" x2=".85" y2=".6"><stop stop-color="#ef9f4c"/><stop offset=".31" stop-color="#ffcd89"/><stop offset=".53" stop-color="#ffe0ac"/><stop offset=".77" stop-color="#ffc474"/><stop offset="1" stop-color="#ed8f3d"/></linearGradient>
    <linearGradient id="board" x2=".85" y2=".65"><stop stop-color="#193747"/><stop offset=".6" stop-color="#254a59"/><stop offset="1" stop-color="#335c6c"/></linearGradient>
    <linearGradient id="metal" x2="0" y2="1"><stop stop-color="#288985"/><stop offset="1" stop-color="#53d9c2"/></linearGradient>
    <pattern id="speck" width="13" height="13" patternUnits="userSpaceOnUse"><circle cx="6" cy="6" r=".75" fill="#90bece" opacity=".25"/></pattern>
    <filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="5"/></filter>
  </defs>
  <rect x="0" y="0" width="420" height="316" fill="url(#speck)"/>
  ${block(-113,-101,226,202,0,12,'url(#board)','#0d2a3a','#153143','#588799')}
  <path d="${grid}" stroke="#7eacbc" opacity=".23" stroke-width=".65"/>
  <path d="${etch}" stroke="#81acbb" opacity=".79" stroke-width="1.5" fill="none"/>
  ${block(-66,-66,132,132,5,4,'url(#metal)','#156367','#165f60','#b5f8e6')}
  <path d="M${pt(-66,66,6)} L${pt(66,66,6)} L${pt(66,-66,6)}" fill="none" stroke="#79fff1" stroke-width="2"/>
  <g filter="url(#soft)">${shape([[-61,-61,6],[-61,61,6],[61,61,6],[61,-61,6]],'fill="#0a2734" opacity=".64"')}</g>
  ${stops}${back}
  <g id="rearFlex" fill="none" stroke-linejoin="round" stroke-linecap="round"></g>
  <g id="floating">
  ${block(-60,-60,120,120,0,6,'url(#gold)','#c07638','#9a572e','#ffe4aa')}
  ${shape([[-54,-54,0],[-54,54,0],[54,54,0],[54,-54,0]],'fill="none" stroke="#d68336" stroke-width=".85"')}
  ${slots}
  </g>
  ${front}
  <g id="frontFlex" fill="none" stroke-linejoin="round" stroke-linecap="round"></g>
  <g stroke="#a1bfcb" stroke-width="1.2" stroke-dasharray="3 3"><path id="topLine"/><path d="M326 211 H392"/></g>
  <path id="heightMark" stroke="#e2f6ff" fill="none" stroke-width="1.5"/>
  <text id="distanceMark" x="396" text-anchor="start" fill="#e2f6ff" font-family="Georgia" font-style="italic" font-size="17">d</text>
  </svg>`
}
function setPlate(u) {
  const move=60*(1-u)
  const z=11+move
  document.getElementById('floating').setAttribute('transform',`translate(0 -${z})`)
  let flex='', front=''
  for (const sx of [-1,1]) for (const sy of [-1,1]){
    const path=[[103,39],[93,39],[93,23],[85,23],[85,56],[77,56],[77,23],[69,23],[69,39],[59,39]]
      .map(([x,y],i)=>(i?'L':'M')+pt(sx*x,sy*y,z+(77-z)*iWeight(x))).join(' ')
    const beam=`<path d="${path}" stroke="#774926" stroke-width="5.7" transform="translate(0 2.5)"/>
      <path d="${path}" stroke="#e6a358" stroke-width="5"/>
      <path d="${path}" stroke="#ffe0a1" stroke-width="2.5"/>`
    if (sx<0) flex+=beam
    else front+=beam
  }
  document.getElementById('rearFlex').innerHTML=flex
  document.getElementById('frontFlex').innerHTML=front
  const y=211-move
  document.getElementById('heightMark').setAttribute('d',`M384 ${y} V211 M379 ${y} h10 M379 211 h10`)
  document.getElementById('topLine').setAttribute('d',`M319 ${y} H392`)
  document.getElementById('distanceMark').setAttribute('y',211-move/2+5)
}
function iWeight(x){ return (x-59)/44 }

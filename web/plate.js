// Section through the lumped parallel-plate model. The vertical coordinate
// measures fractions of g. Plate width, thickness and spring shape are schematic.
function plateScene(){
  return `<svg viewBox="0 0 328 248" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <pattern id="sectionHatch" width="6" height="6" patternUnits="userSpaceOnUse">
        <path d="M-1 1l2 -2M0 6l6 -6M5 7l2 -2" stroke="#8898a2" stroke-width="1"/>
      </pattern>
      <marker id="tip" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M0 1L8 4 0 7Z" fill="#253e4d"/>
      </marker>
    </defs>
    <g fill="none" stroke="#253e4d" stroke-width="1.4">
      <path d="M55 10h220v10H55zM55 211h220v11H55z" stroke="none" fill="url(#sectionHatch)"/>
      <path d="M55 20h220M55 211h220"/>
      <g stroke-linejoin="round" stroke-width="2">
        <g id="rearFlex"><path/></g>
        <g id="frontFlex"><path/></g>
      </g>
      <path d="M67 201h196v10H67z" fill="#234968"/>
      <path d="M69 201v-25h16v25M245 201v-25h16v25" stroke-width="1.3" fill="url(#sectionHatch)"/>
      <path d="M66 176h22M242 176h22" stroke="#ae4023" stroke-width="2"/>
      <path d="M39 76h251" stroke-dasharray="5 4" stroke="#87949b"/>
      <path d="M17 76h38M17 201h38M275 201h37" stroke-width="1" stroke="#87949b"/>
      <path id="topLine" stroke-width="1" stroke="#87949b"/>
      <g marker-start="url(#tip)" marker-end="url(#tip)">
        <path d="M27 78V199"/>
        <path id="heightMark"/>
      </g>
      <g id="floating">
        <rect x="59" y="-12" width="212" height="12" fill="#f3d5be" stroke="#a54325"/>
        <path d="M59 0h212" stroke="#a54325" stroke-width="2.2"/>
      </g>
    </g>
    <g fill="#253e4d" font-family="Cambria,serif" font-size="20" font-style="italic">
      <text x="7" y="144">g</text><text x="307" id="distanceMark">d</text>
    </g>
    <text x="165" y="44" text-anchor="middle" id="travelMark" font-size="16" font-family="Consolas,monospace" fill="#a54325"/>
    <text x="165" y="240" text-anchor="middle" font-size="15" id="stopMark" fill="#43525b"/>
  </svg>`
}
function setPlate(u,d) {
  const y=76+125*u
  el('floating').setAttribute('transform',`translate(0 ${y})`)
  const spring=x=>{
    const dy=(y-46)/10
    let path=`M${x} 20V27`
    for(let i=1;i<10;i++)path+=`L${x+(i%2?8:-8)} ${27+i*dy}`
    return path+`L${x} ${y-19}V${y-12}`
  }
  el('rearFlex').firstElementChild.setAttribute('d',spring(86))
  el('frontFlex').firstElementChild.setAttribute('d',spring(244))
  el('heightMark').setAttribute('d',`M298 ${y+2}V199`)
  el('topLine').setAttribute('d',`M275 ${y}H312`)
  el('distanceMark').setAttribute('y',(y+201)/2+6)
  text('travelMark','x/g = '+fmt(100*u,1)+'%')
  text('stopMark',tr('限位','Stop')+'  x = '+fmt(STOP*d.gapUm,2)+' µm')
}

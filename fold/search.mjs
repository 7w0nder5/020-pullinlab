// Find a sparse linear voltage contribution to the 11 stored tag bits.
// A row of the constraint system is one zero-syndrome support of size four.
const positions=Array.from({length:30},(_,i)=>i+1).filter(i=>i&(i-1))
export function collisions(){
  const rows=[]
  for(let a=1;a<=28;a++)for(let b=a+1;b<=29;b++)for(let c=b+1;c<=30;c++){
    const d=(a^b^c)||31
    if(d<=c||d===31&&(a^b^c)!==0)continue
    const support=[a,b,c,d]
    let value=0,tag=0
    for(const p of support){
      const k=positions.indexOf(p)
      if(k>=14)tag|=1<<(k-14)
      else if(k>=0)value|=1<<k
    }
    rows.push({support,value,tag})
  }
  return rows
}
export function contribution(value,columns){
  let tag=0
  for(let i=0;i<14;i++)if(value&(1<<i))tag^=columns[i]
  return tag
}
function search(rows,budget,fanIn){
  const order=[10,11,12,13,7,1,2,4,5,8,9,0,3,6]
  const constraints=order.map(()=>[])
  for(const {value,tag} of rows)if(value){
    const last=order.findLastIndex(i=>value&(1<<i))
    const terms=order.slice(0,last).filter(i=>value&(1<<i))
    constraints[last].push({terms,tag})
  }
  let nodes=0
  const columns=Array(14).fill(0),counts=Array(11).fill(0)
  function visit(level,extra){
    if(level===14)return true
    nodes++
    const banned=new Set(constraints[level].map(({terms,tag})=>terms.reduce((m,i)=>m^columns[i],tag)))
    const index=order[level]
    for(let a=0;a<11;a++){
      if(counts[a]>=fanIn)continue
      for(let b=-1;b<(extra?a:0);b++){
        if(b>=0&&counts[b]>=fanIn)continue
        const mask=(1<<a)|(b<0?0:1<<b)
        if(banned.has(mask))continue
        columns[index]=mask
        counts[a]++
        if(b>=0)counts[b]++
        if(visit(level+1,extra-Number(b>=0)))return true
        if(b>=0)counts[b]--
        counts[a]--
      }
    }
    return false
  }
  const found=visit(0,budget-14)
  return {nodes,found,columns:found?columns:null,counts:found?counts:null}
}
export function solveFold(){
  const rows=collisions()
  if(rows.length!==1085)throw Error('Incomplete weight-four list')
  const forced=positions.slice(0,14).map((_,j)=>j).filter(j=>rows.some(r=>r.value===(1<<j)&&!r.tag))
  if(forced.length!==13||forced.includes(10))throw Error('Unexpected forced-column set')
  // With column 10 absent, all 11 one-wire choices for each of columns
  // 11, 12 and 13 are forbidden. This branch needs at least 16 wires.
  const blocked=[11,12,13].map(i=>{
    const hit=rows.filter(r=>r.value===(1<<i)||r.value===((1<<i)|1024))
    return Array.from({length:11},(_,j)=>hit.find(r=>r.tag===1<<j)?.support)
  })
  if(!blocked.flat().every(Boolean))throw Error('Invalid lower bound')
  const fourteen=search(rows,14,14)
  if(fourteen.found)throw Error('Smaller design exists')
  const fifteen=search(rows,15,2)
  if(!fifteen.found||rows.some(r=>contribution(r.value,fifteen.columns)===r.tag))
    throw Error('The wiring did not eliminate all collisions')
  return {total:rows.length,direct:rows.filter(r=>!r.tag).length,forced,blocked,fourteen,fifteen}
}

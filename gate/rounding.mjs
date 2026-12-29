// Count durations an entirely different way: sum the number below
// each ratio threshold, then difference the resulting cumulative counts.
export function gateHistogram(){
  const count=8191*64*16383
  const cumulative=Array(8255).fill(0)
  for(let duration=1;duration<=8254;duration++){
    const sum=k=>k<=0?0:k*(k+1)/2
    cumulative[duration]=sum(duration)-sum(duration-64)-sum(duration-8191)
  }
  const checked=[],floor=[],noTail=[]
  let a=0,b=0,c=0
  for(let w=0;w<=8192;w++){
    let x=count,y=count,z=count
    const last=w===0?16383:Math.min(16383,Math.floor((8254*1024-1)/w))
    for(let r=1;r<=last;r++){
      const cap=(w*r)>>10
      const more=((w+1)*r-1)>>10
      x-=524224-cumulative[cap]
      if(more<8254)y-=524224-cumulative[more]
      if(cap<8191)z-=(8191-cap)*64
    }
    checked.push(x-a);floor.push(y-b);noTail.push(z-c)
    a=x;b=y;c=z
  }
  checked.push(count-a);floor.push(count-b);noTail.push(count-c)
  return {triples:count,checked,floor,noTail}
}

export function gateTotals(grid,tables){
  return tables.map(table=>{
    const sum=key=>grid[key].slice(0,8193).reduce((n,f,w)=>n+f*table[w],0)
    const checked=sum('checked')
    return {checked,floor:sum('floor')-checked,noTail:sum('noTail')-checked}
  })
}

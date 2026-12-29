import {POPULATION_SIZE,POP_WORDS,POP_DELAYS,POP_LOADS,populationIndex,populationCase,phaseCount} from './population.mjs'
import {PHASES} from './readout.mjs'

// The fastest varying axis in the archive is damping. Each 256-word
// span has fixed rise time and voltage, so long constant spans compress well.
export function atlasOffset(id){
  populationCase(id)
  return (id&~8191)|((id&31)<<8)|((id>>5)&255)
}

export function atlasId(offset){
  if(!Number.isInteger(offset)||offset<0||offset>=POPULATION_SIZE)throw new RangeError('Invalid atlas offset')
  return (offset&~8191)|((offset&255)<<5)|((offset>>8)&31)
}

export const ATLAS_HEADER=8+4*(POP_WORDS+1)
export const ATLAS_MAX_BYTES=ATLAS_HEADER+POP_WORDS*POPULATION_SIZE*8

// Input is the inflated PL20MAP1 stream. The directory indexes two
// parallel uint32 arrays: phase masks and positive run lengths.
export function readAtlas(bytes){
  if(!(bytes instanceof Uint8Array)||bytes.length<ATLAS_HEADER||bytes.length>ATLAS_MAX_BYTES||
     String.fromCharCode(...bytes.subarray(0,8))!=='PL20MAP1')throw Error('Invalid atlas header')
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const at=i=>view.getUint32(8+4*i,true)
  const entries=at(POP_WORDS)
  if(at(0)!==0||bytes.length!==ATLAS_HEADER+8*entries)throw Error('Invalid atlas size')
  const base=POP_WORDS+1
  for(let j=0;j<POP_WORDS;j++){
    const first=at(j),end=at(j+1)
    if(first>=end||end>entries||end-first>POPULATION_SIZE)throw Error('Invalid atlas directory')
    let total=0
    for(let i=first;i<end;i++){
      const size=at(base+entries+i),word=at(base+i)
      if(!size||(!j&&word>1)||(i>first&&word===at(base+i-1)))throw Error('Invalid atlas run')
      total+=size
    }
    if(total!==POPULATION_SIZE)throw Error('Incomplete atlas column')
  }
  function expand(j,target=new Uint32Array(POPULATION_SIZE)){
    if(!Number.isInteger(j)||j<0||j>=POP_WORDS||!(target instanceof Uint32Array)||
       target.length!==POPULATION_SIZE)throw new RangeError('Invalid atlas destination')
    let pos=0
    for(let i=at(j),end=at(j+1);i<end;i++){
      const next=pos+at(base+entries+i)
      target.fill(at(base+i),pos,next)
      pos=next
    }
    return target
  }
  return {entries,expand}
}

// riseMin/riseMax are quarter-period indices. phase = -1 includes all offsets.
export const DEFAULT_ATLAS=Object.freeze({left:1,right:3,delay:32,load:16,
  riseMin:0,riseMax:31,voltageMin:85,voltageMax:116,dampingMin:0,dampingMax:255,phase:-1})

export function atlasSettings(value){
  const fields=Object.keys(DEFAULT_ATLAS)
  if(!value||typeof value!=='object'||Array.isArray(value)||fields.length!==Object.keys(value).length||
     fields.some(k=>!Object.hasOwn(value,k)||!Number.isInteger(value[k])))throw new TypeError('Invalid atlas settings')
  const {left,right,delay,load,riseMin,riseMax,voltageMin,voltageMax,dampingMin,dampingMax,phase}=value
  populationIndex(left,delay,load)
  populationIndex(right,delay,load)
  if(left===right||riseMin<0||riseMin>riseMax||riseMax>31||voltageMin<85||voltageMin>voltageMax||
     voltageMax>116||dampingMin<0||dampingMin>dampingMax||dampingMax>255||phase< -1||phase>=PHASES)
    throw new RangeError('Invalid atlas range')
  return {left,right,delay,load,riseMin,riseMax,voltageMin,voltageMax,dampingMin,dampingMax,phase}
}

function emptyAtlasBin(){
  return {paths:0,total:0,both:0,neither:0,leftOnly:0,rightOnly:0,
    leftPaths:0,rightPaths:0,mixedPaths:0,firstLeft:null,firstRight:null}
}

function recordAtlasBin(bin,id,phases,both,leftOnly,rightOnly,a,b){
  bin.paths++
  bin.total+=phases
  bin.both+=both
  bin.neither+=phases-both-leftOnly-rightOnly
  bin.leftOnly+=leftOnly
  bin.rightOnly+=rightOnly
  if(a){
    bin.leftPaths++
    if(!bin.firstLeft||id<bin.firstLeft.id)bin.firstLeft={id,phase:31-Math.clz32(a&-a)}
  }
  if(b){
    bin.rightPaths++
    if(!bin.firstRight||id<bin.firstRight.id)bin.firstRight={id,phase:31-Math.clz32(b&-b)}
  }
  if(a&&b)bin.mixedPaths++
}

// Expand two columns at a time, keeping the resident working set near 2 MiB.
// Every filter is evaluated on paired phase bits, before counting.
export function compareAtlas(atlas,input=DEFAULT_ATLAS){
  const settings=atlasSettings(input)
  const {left,right,riseMin,riseMax,voltageMin,voltageMax,dampingMin,dampingMax,phase}=settings
  const mask=phase<0?-1:1<<phase,phases=phase<0?PHASES:1
  const cols=[new Uint32Array(POPULATION_SIZE),new Uint32Array(POPULATION_SIZE)]
  const bins=n=>Array.from({length:n},emptyAtlasBin)
  const rise=bins(32),voltage=bins(32),damping=bins(32)
  const cells=[]
  let selected
  for(const load of POP_LOADS)for(const delay of POP_DELAYS){
    const cell={delay,load,...emptyAtlasBin()}
    cells.push(cell)
    const detail=delay===settings.delay&&load===settings.load
    if(detail)selected=cell
    const a=atlas.expand(populationIndex(left,delay,load).stop,cols[0])
    const b=atlas.expand(populationIndex(right,delay,load).stop,cols[1])
    for(let r=riseMin;r<=riseMax;r++)for(let v=voltageMin-85;v<=voltageMax-85;v++){
      const offset=(r<<13)|(v<<8)
      for(let d=dampingMin;d<=dampingMax;d++){
        const id=(r<<13)|(d<<5)|v
        const x=a[offset+d]&mask,y=b[offset+d]&mask
        const u=x&~y,w=y&~x
        const both=phaseCount((x&y)>>>0),l=phaseCount(u>>>0),h=phaseCount(w>>>0)
        recordAtlasBin(cell,id,phases,both,l,h,u,w)
        if(detail){
          recordAtlasBin(rise[r],id,phases,both,l,h,u,w)
          recordAtlasBin(voltage[v],id,phases,both,l,h,u,w)
          recordAtlasBin(damping[d>>3],id,phases,both,l,h,u,w)
        }
      }
    }
  }
  return {settings,cells,selected,rise,voltage,damping}
}

export function atlasCsv(result){
  const {settings,cells,rise,voltage,damping}=result
  const keys=Object.keys(DEFAULT_ATLAS)
  const rows=[keys.join(',')+',axis,low,high,paths,total,both,neither,leftOnly,rightOnly,leftPaths,rightPaths,mixedPaths,firstLeftId,firstLeftPhase,firstRightId,firstRightPhase']
  function add(bin,axis,low,high){
    if(!bin.paths)return
    const {firstLeft:a,firstRight:b}=bin
    const config=axis==='grid'?{...settings,load:bin.load,delay:bin.delay}:settings
    rows.push([...keys.map(k=>config[k]),axis,low,high,bin.paths,bin.total,bin.both,bin.neither,
      bin.leftOnly,bin.rightOnly,bin.leftPaths,bin.rightPaths,bin.mixedPaths,a?.id,a?.phase,b?.id,b?.phase].join(','))
  }
  for(const cell of cells)add(cell,'grid','','')
  rise.forEach((bin,i)=>add(bin,'rise',i,i))
  voltage.forEach((bin,i)=>add(bin,'voltage',85+i,85+i))
  damping.forEach((bin,i)=>add(bin,'damping',Math.max(i*8,settings.dampingMin),Math.min(i*8+7,settings.dampingMax)))
  return rows.join('\r\n')+'\r\n'
}


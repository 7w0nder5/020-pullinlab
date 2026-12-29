import {NOISE_RULES} from './noise.mjs'
import {CUT_DELAYS} from './cutoff.mjs'

export const UART_CASES=Object.freeze([9,171,173,23248])
export const UART_FRAMES=UART_CASES.length*32*NOISE_RULES.length*CUT_DELAYS.length
export const UART_LENGTH=8+UART_FRAMES*16
export const UART_TICKS=15000000
export const UART_DEFAULT=Object.freeze({errorPpm:0,phase:0,byte:0})
export const UART_FIELDS=Object.freeze(['id','id','id','id','phase','rule','delay','delay','trip','trip','cut','cut','run','flags','index','samples'])

export function uartSettings(value){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==3||
     Object.keys(UART_DEFAULT).some(k=>!Object.hasOwn(value,k)||!Number.isInteger(value[k])))
    throw new TypeError('Invalid receiver settings')
  const {errorPpm,phase,byte}=value
  if(Math.abs(errorPpm)>100000||phase<0||phase>15||byte<0||byte>=UART_LENGTH)
    throw new RangeError('Receiver settings out of range')
  return {errorPpm,phase,byte}
}

export function uartFrameIndex(id,phase,rule,delay){
  const slot=UART_CASES.indexOf(id),k=CUT_DELAYS.indexOf(delay)
  if(slot<0||!Number.isInteger(phase)||phase<0||phase>31||!Number.isInteger(rule)||
     rule<0||rule>=NOISE_RULES.length||k<0)throw new RangeError('Unknown UART frame')
  return ((slot*32+phase)*NOISE_RULES.length+rule)*CUT_DELAYS.length+k
}

export function uartFrame(bytes,frame){
  if(!(bytes instanceof Uint8Array)||bytes.length!==UART_LENGTH||
     !Number.isInteger(frame)||frame<0||frame>=UART_FRAMES)throw new RangeError('Invalid UART frame')
  const offset=8+frame*16,view=new DataView(bytes.buffer,bytes.byteOffset+offset,16)
  const id=view.getUint32(0),phase=view.getUint8(4),rule=view.getUint8(5),delay=view.getUint16(6)
  if(uartFrameIndex(id,phase,rule,delay)!==frame)throw Error('Frame order mismatch')
  const trip=view.getUint16(8),cut=view.getUint16(10),run=view.getUint8(12)
  const flags=view.getUint8(13),index=view.getUint8(14),samples=view.getUint8(15)
  const alarm=trip!==65535,active=cut!==65535
  if(flags!==5*Number(alarm)+8*Number(active)||run>NOISE_RULES[rule][1]||
     samples===0||samples>32||index>=samples||
     (alarm?trip!==index*32+phase||index+1<NOISE_RULES[rule][1]:index!==0||run===NOISE_RULES[rule][1])||
     (active&&(!alarm||cut!==trip+delay)))throw Error('Frame fields disagree')
  return {frame,offset,id,phase,rule,delay,trip:alarm?trip:null,cut:active?cut:null,run,flags,index,samples}
}

// Deltas count 12 MHz board clocks. Initial TX is high. Alternating edges
// provide an independent nominal decode of every symbol including idle gaps.
export function unpackTx(deltas){
  if(!(deltas instanceof Uint8Array)||!deltas.length||deltas.length%4||deltas.length>UART_LENGTH*20)
    throw Error('Invalid edge count')
  const view=new DataView(deltas.buffer,deltas.byteOffset,deltas.byteLength)
  const edges=new Uint32Array(deltas.length/2)
  let t=0
  for(let i=0;i<edges.length;i++){
    const duration=view.getUint16(2*i,true)
    if(!duration||(t+=duration)>=UART_TICKS)throw Error('Bad edge interval')
    edges[i]=t
  }
  const starts=new Uint32Array(UART_LENGTH),bytes=new Uint8Array(UART_LENGTH)
  let k=0,end=0
  for(let i=0;i<bytes.length;i++){
    const tick=edges[k]
    if(k>=edges.length||k%2||tick<end)throw Error('Missing or overlapping byte '+i)
    starts[i]=tick
    end=tick+120
    for(let bit=0;bit<10;bit++){
      if(edges[k]===tick+12*bit)k++
      if(edges[k]<tick+12*(bit+1))throw Error('Unexpected transition within a UART bit')
      const level=1-(k&1)
      if(bit===0&&level||bit===9&&!level)throw Error('Bad UART framing')
      if(bit>0&&bit<9)bytes[i]|=level<<(bit-1)
    }
  }
  if(k!==edges.length||end>UART_TICKS)throw Error('Extra or truncated TX data')
  if(String.fromCharCode(...bytes.subarray(0,8))!=='PL20v001')throw Error('Invalid UART stream header')
  for(let frame=0;frame<UART_FRAMES;frame++)uartFrame(bytes,frame)
  return {edges,starts,bytes}
}

// Receiver sample k occurs at (16*k+phase)/(256*baud) seconds. All
// intermediate integer products are bounded below 2^53. If an edge and
// a sample coincide the new level wins. The rate always exceeds 12 MHz,
// so the receiver sees each falling edge unless it is busy with a byte.
function receiverClock(errorPpm,phase){
  const scale=256*(1000000+errorPpm)
  return {
    detect:tick=>Math.ceil((tick*scale-phase*12000000)/192000000),
    position:k=>(16*k+phase)*12000000/scale
  }
}

export function receiveTx(capture,input=UART_DEFAULT){
  const settings=uartSettings(input)
  const {edges,starts,bytes}=capture
  const {detect,position}=receiverClock(settings.errorPpm,settings.phase)
  const received=new Int16Array(bytes.length).fill(-1)
  const stop=new Uint8Array(bytes.length)
  let good=0,badData=0,badStop=0,extra=0,busyThrough=-1,i=0
  for(let j=0;j<edges.length;j+=2){
    const start=edges[j],d=detect(start)
    if(d<=busyThrough)continue
    while(i<starts.length&&starts[i]<start)i++
    let k=j+1,value=0,level=0
    for(let bit=1;bit<=9;bit++){
      const tick=Math.floor(position(d+8+16*bit))
      while(k<edges.length&&edges[k]<=tick)k++
      level=1-(k&1)
      if(bit<=8)value|=level<<(bit-1)
    }
    busyThrough=d+152
    if(starts[i]!==start){extra++;continue}
    received[i]=value
    stop[i]=level
    if(!level)badStop++
    else if(value!==bytes[i])badData++
    else good++
  }
  let first=null,missed=0
  for(let j=0;j<bytes.length;j++){
    if(received[j]<0)missed++
    if(first===null&&(!stop[j]||received[j]!==bytes[j]))first=j
  }
  return {settings,received,stop,good,badData,badStop,missed,extra,first}
}

export function txProbe(capture,run,byte=run.settings.byte){
  uartSettings({...run.settings,byte})
  const {starts,bytes,edges}=capture
  const {detect,position}=receiverClock(run.settings.errorPpm,run.settings.phase)
  const start=starts[byte],d=detect(start)
  let lo=0,hi=edges.length
  while(lo<hi){
    const mid=(lo+hi)>>>1
    if(edges[mid]<start)lo=mid+1
    else hi=mid
  }
  const events=[]
  for(let k=lo;k<edges.length&&edges[k]<start+144;k++)events.push(edges[k]-start)
  const samples=[]
  if(run.received[byte]>=0){
    let k=lo
    for(let bit=0;bit<10;bit++){
      const x=position(d+8+16*bit)-start
      while(k<edges.length&&edges[k]<=start+x)k++
      const value=1-(k&1)
      const expected=bit===0?0:bit===9?1:(bytes[byte]>>(bit-1))&1
      samples.push({bit,x,value,expected,inside:x>=bit*12&&x<(bit+1)*12})
    }
  }
  const frame=byte<8?null:uartFrame(bytes,Math.floor((byte-8)/16))
  return {byte,start,events,samples,frame,field:frame?UART_FIELDS[byte-frame.offset]:'header',
    original:bytes[byte],received:run.received[byte],stop:!!run.stop[byte]}
}

export function txCsv(capture,run){
  const rows=['byte,frame,field,tx_start_tick,source,received,status,error_ppm,phase']
  const {errorPpm,phase}=run.settings
  for(let i=0;i<capture.bytes.length;i++){
    const v=run.received[i],expected=capture.bytes[i],j=i-8
    rows.push([i,j<0?'':Math.floor(j/16),j<0?'header':UART_FIELDS[j%16],capture.starts[i],expected,v<0?'':v,
      v<0?'missed':!run.stop[i]?'stop':v===expected?'ok':'data',errorPpm,phase].join(','))
  }
  return rows.join('\r\n')+'\r\n'
}


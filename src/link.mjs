import {UART_CASES,UART_LENGTH,UART_FRAMES,UART_TICKS} from './uart.mjs'
import {CUT_DELAYS} from './cutoff.mjs'
import {NOISE_RULES} from './noise.mjs'

export const LINK_SCENARIOS=Object.freeze(['clean','captured','bad_stop','dropped_byte','header_interference','false_start'])
export const LINK_DEFAULT=Object.freeze({scenario:'captured',pulse:23})
const LINK_HEADER=Object.freeze([80,76,50,48,118,48,48,49])
const LINK_LENGTH=Object.freeze({clean:UART_LENGTH,captured:UART_LENGTH,bad_stop:48,dropped_byte:48,
  header_interference:32,false_start:25})
export function linkSettings(value){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==2||
     !Object.hasOwn(value,'scenario')||!Object.hasOwn(value,'pulse'))throw new TypeError('Invalid link fields')
  const {scenario,pulse}=value
  if(!LINK_SCENARIOS.includes(scenario)||!Number.isInteger(pulse)||pulse<0||pulse>=LINK_LENGTH[scenario])
    throw new RangeError('Invalid link settings')
  return {scenario,pulse}
}

// Synthetic streams use the same vectors as link/run.py. The RTL bench
// releases reset, then starts drive_level at the following falling edge.
// The first active rising edge and 24 more idle clocks precede bit zero.
export function linkStimulus(capture,scenario){
  if(!LINK_SCENARIOS.includes(scenario))throw new RangeError('Unknown link scenario')
  const {edges,bytes}=capture
  if(!(bytes instanceof Uint8Array)||bytes.length!==UART_LENGTH||
     LINK_HEADER.some((v,i)=>bytes[i]!==v))throw new Error('Invalid PL20v001 replay')
  if(scenario==='captured'){
    if(!(edges instanceof Uint32Array)||!edges.length)throw new TypeError('Missing pin edges')
    return {scenario,edges,bytes,ticks:UART_TICKS,stopFaultByte:null,gapAfterByte:null,startGlitchBeforeByte:null}
  }
  const first=bytes.subarray(0,24)
  let data=bytes,stopFaultByte=null,gapAfterByte=null,startGlitchBeforeByte=null
  switch(scenario){
    case 'bad_stop':
      data=Uint8Array.of(...first,...first)
      stopFaultByte=gapAfterByte=8
      break
    case 'dropped_byte':
      data=Uint8Array.of(...LINK_HEADER,...bytes.subarray(9,25),...first)
      gapAfterByte=23
      break
    case 'header_interference':
      data=Uint8Array.of(80,76,50,88,118,48,48,49,...first)
      break
    case 'false_start':
      data=first
      startGlitchBeforeByte=0
      break
  }
  let tick=25,level=1
  const transitions=[]
  function send(bit,duration=12){
    if(level!==bit){transitions.push(tick);level=bit}
    tick+=duration
  }
  for(let i=0;i<data.length;i++){
    if(i===startGlitchBeforeByte){send(0,3);send(1)}
    send(0)
    for(let k=0;k<8;k++)send((data[i]>>k)&1)
    send(i===stopFaultByte?0:1)
    if(i===gapAfterByte)send(1,24)
  }
  return {scenario,edges:Uint32Array.from(transitions),bytes:data,ticks:tick,stopFaultByte,gapAfterByte,startGlitchBeforeByte}
}

// Scan in pin time. A pin sample reaches the receiver decision logic two
// edges later, then the parser consumes the registered result one edge later.
export function linkDemodulate(edges,ticks){
  if(!(edges instanceof Uint32Array)||!Number.isSafeInteger(ticks)||ticks<1||ticks>UART_TICKS)
    throw new RangeError('Invalid link trace')
  for(let i=0;i<edges.length;i++)
    if(edges[i]>=ticks||i>0&&edges[i]<=edges[i-1])throw new RangeError('Invalid link edge')
  let i=0,available=0
  const pulses=[]
  function level(at){
    while(i<edges.length&&edges[i]<=at)i++
    return 1-(i&1)
  }
  while(available<ticks){
    const start=level(available)===0?available:edges[i]
    if(start===undefined||start+6>=ticks)break
    if(level(start+6)){
      pulses.push({start,rxTick:start+8,byte:null,uartError:1})
      available=start+7
      continue
    }
    if(start+114>=ticks)break
    let byte=0
    for(let bit=0;bit<8;bit++)byte|=level(start+18+bit*12)<<bit
    const stop=level(start+114)
    pulses.push({start,rxTick:start+116,byte:stop?byte:null,uartError:stop?0:2})
    available=start+115
    if(!stop){
      if(level(available))available++
      else if(i<edges.length)available=edges[i]+1
      else break
    }
  }
  return pulses
}

// Validate field-level constraints before comparing coordinates. The parser
// masks reserved bits for the data path but rejects them in the record.
export function linkRecord(bytes,frame){
  if(!(bytes instanceof Uint8Array)||bytes.length!==16||!Number.isInteger(frame)||frame<0||frame>=UART_FRAMES)
    throw new RangeError('Invalid record input')
  const data=new DataView(bytes.buffer,bytes.byteOffset,16)
  const id=data.getUint32(0),phase=bytes[4],rule=bytes[5],delay=data.getUint16(6)
  const trip=data.getUint16(8),cut=data.getUint16(10),run=bytes[12],flags=bytes[13],index=bytes[14],samples=bytes[15]
  const fields=[frame,id,phase,rule,delay,trip,cut,run,flags,index,samples]
  const slot=UART_CASES.indexOf(id),delaySlot=CUT_DELAYS.indexOf(delay)
  const alarm=trip!==65535,active=cut!==65535
  const hold=NOISE_RULES[rule]?.[1]
  if(slot<0||phase>=32||hold===undefined||delaySlot<0||run>hold||
     samples<1||samples>32||index>=samples||flags!==(alarm?5:0)+(active?8:0)||
     (alarm?trip!==32*index+phase||index+1<hold:index!==0||run>=hold)||
     active&&(!alarm||trip+delay!==cut))return {fields,error:4}
  const target=((slot*32+phase)*NOISE_RULES.length+rule)*CUT_DELAYS.length+delaySlot
  return {fields,error:target===frame?0:5}
}
export function linkParse(pulses){
  const record=new Uint8Array(16),events=[]
  let synced=false,header=0,offset=0,next=0,received=0,latched=0
  let frames=0,syncs=0,errors=0,completions=0
  const rows=[]
  for(const pulse of pulses){
    const {byte,uartError,rxTick}=pulse
    const before=received,position=synced?offset:header
    const expecting=synced?'record':'header'
    let code=uartError,flags=0,fields=null
    if(!code){
      received++
      if(!synced){
        if(byte===LINK_HEADER[header]){
          if(++header===8){
            synced=true
            header=offset=next=latched=0
            flags=1
            syncs++
            events.push(['SYNC',received])
          }
        }else{
          if(header!==0)code=3
          header=Number(byte===LINK_HEADER[0])
        }
      }else{
        record[offset++]=byte
        if(offset===16){
          offset=0
          const result=linkRecord(record,next)
          code=result.error
          if(!code){
            fields=result.fields
            flags=4
            frames++
            latched=next
            events.push(['FRAME',...fields])
            if(++next===UART_FRAMES){
              completions++
              flags|=8
              synced=false
              events.push(['COMPLETE',latched,received])
            }
          }
        }
      }
    }
    if(code){
      if(code!==3){
        synced=false
        header=offset=next=latched=0
      }
      flags=2
      errors++
      events.push(['ERROR',code,before])
    }
    rows.push({...pulse,parserTick:rxTick+1,expecting,position,before,received,
      synced,header,offset,flags,code,fields,latched})
  }
  events.push(['SUMMARY',frames,errors,syncs,completions,received])
  return {rows,events,frames,errors,syncs,completions,received,synced}
}
export function linkReplay(capture,scenario){
  const stimulus=linkStimulus(capture,scenario)
  const pulses=linkDemodulate(stimulus.edges,stimulus.ticks)
  if(pulses.length!==LINK_LENGTH[scenario])throw Error('Unexpected receiver pulse count')
  return {stimulus,...linkParse(pulses)}
}
export function linkProbe(replay,index){
  const {stimulus:{edges,scenario},rows}=replay
  linkSettings({scenario,pulse:index})
  const row=rows[index],{start,rxTick}=row
  const first=Math.max(0,start-6),last=start+123
  let lo=0,hi=edges.length
  while(lo<hi){
    const mid=(lo+hi)>>>1
    if(edges[mid]<first)lo=mid+1
    else hi=mid
  }
  const levels=[]
  for(let tick=first;tick<=last;tick++){
    if(edges[lo]===tick)lo++
    levels.push(1-(lo&1))
  }
  const samples=[]
  for(let i=0;i<10;i++){
    const tick=start+6+12*i
    if(tick+2>rxTick)break
    samples.push({tick,logicTick:tick+2,level:levels[tick-first]})
  }
  return {row,first,last,levels,samples}
}
export function linkCsv(replay){
  const lines=['scenario,pulse,start_tick,rx_tick,parser_tick,byte,uart_error,expected,position,received_before,received_after,synced,header_count,record_count,sync_acquired,error_code,record_valid,stream_complete,frame,case_id,phase,rule,delay_ticks,first_alarm_tick,cut_tick,final_run_length,flags,first_index,valid_samples']
  for(const [i,r] of replay.rows.entries()){
    lines.push([replay.stimulus.scenario,i,r.start,r.rxTick,r.parserTick,r.byte,r.uartError,r.expecting,r.position,
      r.before,r.received,Number(r.synced),r.header,r.offset,Number(!!(r.flags&1)),r.code,
      Number(!!(r.flags&4)),Number(!!(r.flags&8)),...(r.fields??Array(11))].join(','))
  }
  return lines.join('\r\n')+'\r\n'
}

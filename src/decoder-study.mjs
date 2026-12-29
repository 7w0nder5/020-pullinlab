import {DECODER_LIMITS,decoderSettings,decodeBounds} from './decoder.mjs'

export const DECODER_STEPS=Object.freeze(['accept','join','lower','upper','hold','transfer','idle'])
export function decoderSequence(data){
  if(!(data instanceof Uint8Array)||data.length!==29096)throw new RangeError('Invalid decoder stream size')
  const view=new DataView(data.buffer,data.byteOffset,data.byteLength)
  if(String.fromCharCode(...data.subarray(0,8))!=='PL20D001')throw new RangeError('Invalid decoder stream header')
  const rows=[],byCode=new Map()
  const [amin,amax,bmin,bmax]=DECODER_LIMITS
  let previous=-1
  for(let offset=8;offset<data.length;offset+=8){
    const [first,second,lower,upper]=[0,2,4,6].map(n=>view.getUint16(offset+n))
    const slot=(first-amin)*(bmax-bmin+1)+second-bmin
    if(first<amin||first>amax||second<bmin||second>bmax||slot<=previous||
       lower>=upper||upper>52429)throw new RangeError('Invalid decoder stream record')
    previous=slot
    const id=rows.length
    // Starts of adjacent unreported pairs are five edges apart. Each
    // preceding reported word costs 961 clocks instead of five.
    const tick=970+slot*5+id*956
    const row={first,second,lower,upper,id,slot,offset,tick}
    rows.push(row)
    byCode.set(first*8192+second,row)
  }
  return {rows,byCode}
}

export function decoderReading(table,sequence,input){
  const settings=decoderSettings(input)
  const result=decodeBounds(table,settings)
  const {first,second}=settings
  const frame=sequence.byCode.get(first*8192+second)??null
  if((result.status===0)!==Boolean(frame)||frame&&(frame.lower!==result.fixed[0]||frame.upper!==result.fixed[1]))
    throw Error('Decoder disagrees with the reference stream')
  const steps=Array.from({length:result.nextEdge+1},(_,edge)=>{
    const stage=edge<4?edge:edge<result.returnEdge?4:edge===result.returnEdge?5:6
    const response=stage===4||stage===5
    return {edge,stage:DECODER_STEPS[stage],request:stage===0,ready:stage===0||stage===6,
      response,take:stage===5,status:response?result.status:null,tail:response?result.tail:null,
      lower:response?result.fixed[0]:null,upper:response?result.fixed[1]:null}
  })
  const width=result.fixed[1]-result.fixed[0]
  const padding=result.real?width/65536-(result.real[1]-result.real[0]):null
  return {...result,frame,steps,width,padding}
}

export function decoderStepsCsv(reading){
  const lines=['first,second,edge,stage,request,ready,response,take,status,tail,lower_q16,upper_q16']
  const {settings:{first,second},steps}=reading
  for(const {edge,stage,request,ready,response,take,status,tail,lower,upper} of steps)
    lines.push([first,second,edge,stage,+request,+ready,+response,+take,status,tail===null?null:+tail,lower,upper].join(','))
  return lines.join('\n')+'\n'
}
export function decoderFramesCsv(sequence){
  const lines=['id,slot,first,second,lower_q16,upper_q16,offset,first_tx_tick']
  for(const {id,slot,first,second,lower,upper,offset,tick} of sequence.rows)
    lines.push([id,slot,first,second,lower,upper,offset,tick].join(','))
  return lines.join('\n')+'\n'
}

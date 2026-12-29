import {UART_LENGTH,UART_FRAMES,UART_FIELDS} from './uart.mjs'
import {linkRecord} from './link.mjs'
import {CUT_DELAYS} from './cutoff.mjs'

export const FAULT_DEFAULT=Object.freeze({frame:0,offset:15,bit:0,repeat:false})
export const GROUP_FIELDS=Object.freeze(['run','samples','trip','index','flags'])
const GROUP_WIDTH=CUT_DELAYS.length
export function faultSettings(x){
  if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==4||
    !Object.keys(FAULT_DEFAULT).every(k=>Object.hasOwn(x,k)))throw new TypeError('Invalid fault fields')
  const {frame,offset,bit,repeat}=x
  if(![frame,offset,bit].every(Number.isInteger)||frame<0||frame>=UART_FRAMES||offset<0||offset>15||
    bit<0||bit>7||typeof repeat!=='boolean')throw new RangeError('Invalid record edit')
  return {frame,offset,bit,repeat}
}

function faultBytes(bytes){
  if(!(bytes instanceof Uint8Array)||bytes.length!==UART_LENGTH)throw new TypeError('Invalid source stream')
}
function faultRecord(bytes,index){
  const start=8+16*index
  return new Uint8Array(bytes.subarray(start,start+16))
}

// The five compared fields are independent of cutoff delay. The cut tick
// and flags[3] do depend on delay. Differences are accumulated per group.
export function groupDifference(a,b){
  return Number(a[7]!==b[7])|Number(a[10]!==b[10])<<1|Number(a[5]!==b[5])<<2|
    Number(a[9]!==b[9])<<3|Number((a[8]&7)!==(b[8]&7))<<4
}
export function faultStudy(bytes,input=FAULT_DEFAULT){
  faultBytes(bytes)
  const settings=faultSettings(input)
  const {frame,offset,bit,repeat}=settings
  const slot=frame%GROUP_WIDTH,begin=frame-slot
  const rows=[]
  let mask=0,first=null,error=null
  for(let i=0;i<GROUP_WIDTH;i++){
    const index=begin+i,source=faultRecord(bytes,index),edited=source.slice()
    const original=linkRecord(source,index)
    if(original.error)throw Error('Invalid source frame '+index)
    const changed=repeat||i===slot
    if(changed)edited[offset]^=1<<bit
    const {fields,error:code}=linkRecord(edited,index)
    const consumed=error===null
    const row={index,slot:i,changed,source,edited,original:original.fields,fields,
      consumed,code:consumed?code:null,difference:null,mask:null}
    if(consumed){
      if(code)error={code,slot:i,index,position:8+16*index+15}
      else{
        row.difference=i===0?0:groupDifference(rows[0].fields,fields)
        mask|=row.difference
        row.mask=mask
        if(first===null&&mask)first=i
      }
    }
    rows.push(row)
  }
  const action=error?error.code===4?'fields':'order':mask?'mismatch':'consistent'
  return {settings,slot,begin,rows,selected:rows[slot],action,first,mask:error?null:mask,error}
}

// Enumerate every frame/byte/bit once. A single edited record is compared
// with nine equal pristine signatures. For an edit to slot zero, the first
// opportunity to observe any difference is slot one.
export function faultGrid(bytes){
  faultBytes(bytes)
  const cells=Array.from({length:128},(_,i)=>({offset:i>>3,bit:i&7,fields:0,order:0,mismatch:0,consistent:0,
    firstFrame:null}))
  const results=new Uint8Array(128*UART_FRAMES*3)
  const totals={fields:0,order:0,mismatch:0,consistent:0}
  let base
  for(let frame=0;frame<UART_FRAMES;frame++){
    const original=faultRecord(bytes,frame)
    const clean=linkRecord(original,frame)
    if(clean.error)throw Error('Invalid source frame '+frame)
    const slot=frame%GROUP_WIDTH
    if(!slot)base=clean.fields
    else if(groupDifference(base,clean.fields))throw Error('Inconsistent source group at '+frame)
    for(let position=0;position<128;position++){
      const cell=cells[position]
      original[cell.offset]^=1<<cell.bit
      const {error,fields}=linkRecord(original,frame)
      original[cell.offset]^=1<<cell.bit
      const mask=error?0:groupDifference(base,fields)
      const outcome=error===4?'fields':error===5?'order':mask?'mismatch':'consistent'
      const j=(frame*128+position)*3
      results[j]=error
      results[j+1]=mask
      results[j+2]=mask?Math.max(1,slot):0
      cell[outcome]++
      totals[outcome]++
      if(!error&&cell.firstFrame===null)cell.firstFrame=frame
    }
  }
  return {cells,results,totals}
}

export function faultNext(grid,input){
  const {frame,offset,bit}=faultSettings(input)
  const position=offset*8+bit
  for(let i=1;i<=UART_FRAMES;i++){
    const index=(frame+i)%UART_FRAMES
    if(grid.results[(index*128+position)*3]===0)return index
  }
  return null
}
export function faultGridCsv(grid){
  const lines=['offset,field,bit,field_error,order_error,group_mismatch,unchanged_signature,first_parser_pass_frame']
  for(const r of grid.cells)lines.push([r.offset,UART_FIELDS[r.offset],r.bit,r.fields,r.order,r.mismatch,r.consistent,r.firstFrame].join(','))
  return lines.join('\r\n')+'\r\n'
}
export function faultGroupCsv(study){
  const lines=['frame,slot,offset,bit,repeat,changed,source_byte,edited_byte,processed,error_code,difference,accumulated,'+
    'case_id,phase,rule,delay,trip,cut,run,flags,first_index,valid_samples']
  const {offset,bit,repeat}=study.settings
  for(const r of study.rows)lines.push([r.index,r.slot,offset,bit,Number(repeat),Number(r.changed),
    r.source[offset],r.edited[offset],Number(r.consumed),r.code,r.difference,r.mask,...r.fields.slice(1)].join(','))
  return lines.join('\r\n')+'\r\n'
}

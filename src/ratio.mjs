import {durationBracket} from './duration.mjs'
import {ratioCut,ratioEncode,ratioCheckBits,ratioDecision,ratioTrace,RATIO_PAGE,RATIO_COUNT} from '../ratio/model.mjs'

export const RATIO_DEFAULT=Object.freeze({profile:0,mv:14762,ticks:1024,tail:0,rc:1025,
  page:RATIO_PAGE,loaded:RATIO_PAGE,swap:0,bits:Object.freeze([]),cursor:16})
export const RATIO_EXAMPLES=Object.freeze({
  first:RATIO_DEFAULT,
  excess:{...RATIO_DEFAULT,mv:14663,ticks:128,rc:127},
  equal:{...RATIO_DEFAULT,mv:14761,rc:1024},
  stop:{...RATIO_DEFAULT,mv:14761,rc:1024,tail:1},
  seven:{...RATIO_DEFAULT,mv:14592,ticks:6349,rc:5679,bits:[0,1,2,6,9,24,25]},
  eight:{...RATIO_DEFAULT,mv:14592,ticks:6349,rc:5679,bits:[0,1,2,6,9,24,25,33]},
  mixed:{...RATIO_DEFAULT,mv:14592,ticks:4830,rc:4594,swap:1776,bits:[0,1,3,37]},
  cross:{...RATIO_DEFAULT,page:60,loaded:57,mv:15541,ticks:6799,rc:6703,swap:181,bits:[0,2]},
  page:{...RATIO_DEFAULT,mv:14848,profile:7,ticks:128,rc:128},
  last:{...RATIO_DEFAULT,mv:24000,profile:7,ticks:8191,tail:63,rc:16383,page:93,loaded:93}
})
export function ratioSettings(s){
  if(!s||typeof s!=='object'||Array.isArray(s)||Object.keys(s).length!==10||
     !Object.keys(RATIO_DEFAULT).every(k=>Object.hasOwn(s,k)))throw new TypeError('Invalid ratio fields')
  const {profile,mv,ticks,tail,rc,page,loaded,swap,bits,cursor}=s
  for(const [v,max] of [[profile,7],[mv,32767],[ticks,8191],[tail,63],[rc,16383],
                       [page,RATIO_COUNT-1],[loaded,RATIO_COUNT-1],[swap,2047],[cursor,16]]){
    if(!Number.isInteger(v)||v<0||v>max)throw new RangeError('Invalid ratio setting')
  }
  if(!Array.isArray(bits)||bits.length>48)throw Error('Invalid storage faults')
  for(const [i,v] of bits.entries())if(!Number.isInteger(v)||v<0||v>47||i&&v<=bits[i-1])
    throw Error('Bit numbers must be strictly increasing')
  return {profile,mv,ticks,tail,rc,page,loaded,swap,bits:[...bits],cursor}
}
export function ratioFrame(frames,index){
  if(!Number.isInteger(index)||index<0||index>=256||!Array.isArray(frames)||frames.length!==256||
    !/^[0-9a-f]{16}$/.test(frames[index]))throw Error('Invalid ratio replay')
  let word=BigInt('0x'+frames[index])
  function pop(n){
    const k=BigInt(n),v=Number(word&((1n<<k)-1n))
    word>>=k
    return v
  }
  const bits=[[],[0],[0,14],[0,1,3,37]][pop(2)]
  const swap=pop(11),mv=pop(15),rc=pop(14),tail=pop(6),ticks=pop(13),profile=pop(3)
  return ratioSettings({profile,mv,ticks,tail,rc,swap,bits,page:RATIO_PAGE,loaded:RATIO_PAGE,cursor:16})
}
function ratioEntry(data,page,address){
  const profile=address>>8,mv=(page<<8)|(address&255)
  let bracket=null,cut=null,word
  if(mv>0&&mv<=24000){
    bracket=durationBracket(data.energy[profile],profile,mv)
    cut=ratioCut(bracket[0],bracket[1])
    word=ratioEncode(cut[0],cut[1],profile,mv)
  }else word=BigInt(ratioCheckBits(0,0,profile,mv))<<28n
  return {profile,mv,bracket,cut,word:word.toString(16).padStart(12,'0')}
}
export function ratioStudy(data,input=RATIO_DEFAULT){
  const settings=ratioSettings(input)
  const {profile,mv,rc,page,loaded,swap,bits,cursor}=settings
  const index=(profile<<8)|(mv&255),address=index^swap
  const nominal=ratioEntry(data,page,index)
  const source=swap||loaded!==page?ratioEntry(data,loaded,address):nominal
  const mask=bits.reduce((v,i)=>v|(1n<<BigInt(i)),0n)
  const raw=BigInt('0x'+source.word)^mask
  const word=raw.toString(16).padStart(12,'0')
  const clean=ratioDecision(settings,BigInt('0x'+nominal.word),page)
  const output=ratioDecision(settings,raw,page)
  const {a,b}=output.decoded
  const trace=ratioTrace(a,b,output.total,rc)
  if(trace[13].left!==output.left||trace[13].right!==output.right)throw Error('Serial product mismatch')
  const rows=Array.from({length:17},(_,t)=>{
    const digit=t>=2&&t<16?trace[t-2]:null
    const last=t<2?null:trace[Math.min(13,t-2)]
    const left=last?.left??0,right=last?.right??0
    return {t,bit:digit?.bit??null,n:digit?.n??null,r:digit?.r??null,
      left,right,margin:right-left,syndrome:t?output.decoded.syndrome:0,
      status:t===16?output.status:0}
  })
  return {settings,index,address,nominal,source,word,clean,output,rows,at:rows[cursor],
    silent:!!(bits.length||swap||loaded!==page)&&output.status!==3&&output.decoded.ok,
    extra:!clean.pass&&output.pass}
}
export function ratioCsv(view){
  const {page,loaded,profile,mv,ticks,tail,rc,swap,bits}=view.settings
  const result=['page,loaded,profile,mv,ticks,tail,rc,address_xor,flipped_bits,read_address,received_hex,clock,bit,n_bit,r_bit,left,right,margin,syndrome,status,clean_final_status']
  for(const {t,bit,n,r,left,right,margin,syndrome,status} of view.rows)
    result.push([page,loaded,profile,mv,ticks,tail,rc,swap,bits.join(' '),view.address,'0x'+view.word,
      t,bit,n,r,left,right,margin,syndrome,status,view.clean.status].join(','))
  return result.join('\n')+'\n'
}

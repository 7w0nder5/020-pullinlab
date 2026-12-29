import {packedLookup} from '../packed/model.mjs'

export const GATE_STATUS=Object.freeze({complete:1,unproved:2,invalid:3,cancelled:4,timeout:5})
export function gateWidth(ticks,tail,rc){
  if(!Number.isInteger(ticks)||ticks<0||ticks>8191||!Number.isInteger(tail)||tail<0||tail>63||
    !Number.isInteger(rc)||rc<0||rc>16383)throw Error('Invalid gate timing')
  const numerator=(ticks+tail)*1024
  const width=rc?Math.ceil(numerator/rc):null
  return {numerator,width,wire:width===null||width>8192?16383:width}
}
export function gatePlan(data,{profile,ticks,tail,rc,mv,cancel}){
  if(!Number.isInteger(cancel)||cancel<0||cancel>8191)throw Error('Invalid cancellation edge')
  const {numerator,width,wire}=gateWidth(ticks,tail,rc)
  const q=packedLookup(data,profile,wire,mv)
  const invalid=q.invalid||ticks===0||mv===0
  const latency=invalid?0:q.latency
  const decision=invalid?25:26+latency
  const authorized=!invalid&&q.proved
  const naturalEnd=decision+(authorized?ticks:0)
  const aborted=cancel>0&&(cancel<naturalEnd||!authorized&&cancel===decision)
  const end=aborted?cancel:naturalEnd
  const start=authorized&&end>decision?decision:null
  const high=start===null?0:end-start
  const status=aborted?4:invalid?3:authorized?1:2
  const limit=invalid||end<=decision&&aborted?0:q.limit
  // A cancellation on the divider or launch edge hides the width result.
  const widthOut=aborted&&end<=25?0:wire
  return {numerator,width,wire,latency,decision,naturalEnd,authorized,end,start,high,status,limit,widthOut}
}

export function gateFrames(data){
  const rows=[]
  for(let profile=0;profile<8;profile++){
    const anchors=[
      [128,0,128],[128,0,127],[128,1,128],[128,1,129],
      [1,0,1],[512,0,512],[512,1,512],[513,0,512],
      [1,0,0],[0,0,1],[8191,63,1],[8191,1,1024],
      [1024,0,1024],[593,0,1024],[2192,0,1024],[8191,0,16383]
    ]
    for(let j=0;j<32;j++){
      const [ticks,tail,rc]=anchors[j>>1]
      const {wire}=gateWidth(ticks,tail,rc)
      const limit=packedLookup(data,profile,wire,0).limit
      let mv=Math.max(limit,1)+(j&1),cancel=0
      if(j===2||j===4)mv=14761
      if(j===5)mv=0
      if(j===7)mv=32767
      if(j===9||j===11||j===23||j===29||j===31){
        mv=Math.max(limit,1)
        cancel=({9:1,11:25,23:26,29:54,31:63})[j]
      }
      const request={profile,ticks,tail,rc,mv,cancel}
      rows.push({request,plan:gatePlan(data,request)})
    }
  }
  return rows
}

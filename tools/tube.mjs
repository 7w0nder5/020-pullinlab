import {parseArgs} from 'node:util'
import {tubeInputs} from './tube-files.mjs'
import {tubeStudy,TUBE_EXAMPLES,tubeTicksCsv,tubeSamplesCsv} from '../src/tube.mjs'
try{
  const {values:v}=parseArgs({options:{
    case:{type:'string'},order:{type:'string'},index:{type:'string'},cap:{type:'string'},
    samples:{type:'boolean'},csv:{type:'boolean'}
  }})
  const key=v.case??'missed'
  if(!Object.hasOwn(TUBE_EXAMPLES,key))throw Error('Unknown peak example')
  const settings={...TUBE_EXAMPLES[key]}
  if(v.order!==undefined)settings.order=v.order
  for(const name of ['index','cap']){
    if(v[name]===undefined)continue
    if(!/^(0|[1-9]\d*)$/.test(v[name]))throw Error('Expected an integer for '+name)
    settings[name]=Number(v[name])
  }
  if(v.samples&&!v.csv)throw Error('Use --samples with --csv')
  const {orders,summary}=tubeInputs()
  const result=tubeStudy(summary,settings)
  if(v.csv)process.stdout.write(v.samples?tubeSamplesCsv(result):tubeTicksCsv(orders[settings.order]))
  else console.log(JSON.stringify(result,(k,x)=>k==='samples'?x.length:x,2))
}catch(error){console.error(error.message);process.exitCode=2}


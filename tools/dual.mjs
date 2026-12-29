import {parseArgs} from 'node:util'
import {readFileSync} from 'node:fs'
import {DEFAULTS} from '../src/lab.mjs'
import {METER_DEFAULT} from '../src/meter.mjs'
import {DUAL_DEFAULT,prepareDual,dualCsv,dualScale} from '../src/dual.mjs'

try{
  const flags=['device','meter','positionMilli',...Object.keys(DUAL_DEFAULT)]
  const {values}=parseArgs({options:{...Object.fromEntries(flags.map(k=>[k,{type:'string'}])),csv:{type:'boolean'}}})
  const get=(key,base)=>values[key]===undefined?base:JSON.parse(readFileSync(values[key],'utf8'))
  const meter=get('meter',METER_DEFAULT),config=get('device',DEFAULTS)
  const integer=(key,base)=>{
    if(values[key]===undefined)return base
    if(!/^(0|-?[1-9]\d*)$/.test(values[key]))throw Error('Expected integer '+key)
    return Number(values[key])
  }
  const settings={...DUAL_DEFAULT}
  for(const k of Object.keys(settings))settings[k]=k==='focus'?(values[k]??settings[k]):integer(k,settings[k])
  const scale=dualScale(config,meter)
  const view=prepareDual(meter).inspect(settings,integer('positionMilli',meter.positionMilli))
  const {ranking,...details}=view
  if(values.csv)process.stdout.write(dualCsv(config,meter,view))
  else console.log(JSON.stringify({...details,scale,best:ranking.best,single:ranking.single,pair:ranking.pair,
    plans:ranking.rows.length,frontier:ranking.frontier.length},null,2))
}catch(error){console.error(error.message);process.exitCode=2}

import {readFileSync} from 'node:fs'
import {parseArgs} from 'node:util'
import {FLEX_DEFAULT,flexSettings,flexStudy,flexInputs,flexProfile,flexCsv} from '../src/flex-study.mjs'

const {values}=parseArgs({options:{model:{type:'string'},lengthUm:{type:'string'},order:{type:'string'},
  midpointPct:{type:'string'},csv:{type:'boolean'},profile:{type:'boolean'}}})
if(values.csv&&(values.profile||values.midpointPct!==undefined))throw Error('CSV exports the entire branch')
const read=name=>JSON.parse(readFileSync(new URL('../validation/'+name,import.meta.url)))
const inputs=flexInputs(read('beam-reference.json'),read('flex-reference.json'))
const settings={...FLEX_DEFAULT}
if(values.model!==undefined)settings.model=values.model
for(const key of ['lengthUm','order','midpointPct'])if(values[key]!==undefined){
  settings[key]=Number(values[key])
  if(String(settings[key])!==values[key])throw Error('Expected a decimal integer for '+key)
}
const result=flexStudy(inputs,flexSettings(settings))
const p=settings.midpointPct===null?result.fold:result.path[settings.midpointPct]
if(values.csv)process.stdout.write(flexCsv(result))
else if(values.profile)console.log(JSON.stringify(flexProfile(p),null,2))
else console.log(JSON.stringify({settings,reference:result.ref,selected:p,
  convergence:result.convergence.map(({order,errorV,fold})=>({order,errorV,voltage:fold.voltage,u:fold.u}))},null,2))


import {readFileSync} from 'node:fs'
import {parseArgs} from 'node:util'
import {flexInputs} from '../src/flex-study.mjs'
import {BARRIER_EXAMPLES,barrierFamily,barrierSettings,barrierStudy,barrierCsv,barrierRecord} from '../src/barrier.mjs'

try{
  const {values}=parseArgs({options:{
    case:{type:'string'},model:{type:'string'},lengthUm:{type:'string'},mv:{type:'string'},pct:{type:'string'},
    ends:{type:'string'},csv:{type:'boolean'},record:{type:'boolean'}
  }})
  const key=values.case??'edge'
  if(!Object.hasOwn(BARRIER_EXAMPLES,key))throw Error('Unknown energy example')
  if(values.csv&&values.record)throw Error('Choose one export')
  const setup={...BARRIER_EXAMPLES[key]}
  if(values.model!==undefined)setup.model=values.model
  if(values.ends!==undefined){
    if(!['0','1'].includes(values.ends))throw Error('Use --ends 0 or 1')
    setup.ends=values.ends==='1'
  }
  for(const name of ['lengthUm','mv','pct'])if(values[name]!==undefined){
    if(!/^(0|[1-9]\d*)$/.test(values[name]))throw Error('Expected decimal integer for '+name)
    setup[name]=Number(values[name])
  }
  const settings=barrierSettings(setup)
  const read=name=>JSON.parse(readFileSync(new URL('../'+name+'.json',import.meta.url)))
  const inputs=flexInputs(read('validation/beam-reference'),read('validation/flex-reference'))
  const family=barrierFamily(inputs,read('barrier/bounds').families,settings.model,settings.lengthUm)
  const study=barrierStudy(family,settings)
  if(values.csv)process.stdout.write(barrierCsv(study))
  else if(values.record)process.stdout.write(barrierRecord(study))
  else{
    const {tight,selected,result:{proved,checks,margins},maxima}=study
    console.log(JSON.stringify({settings,proved,checks,margins,limitMv:selected.limit,tightestPct:tight,
      maxima:maxima.map(({pct,limit})=>({pct,limitMv:limit}))},null,2))
  }
}catch(error){console.error(error.message);process.exitCode=2}

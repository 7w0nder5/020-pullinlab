import {readFileSync} from 'node:fs'
import {parseArgs} from 'node:util'
import {gunzipSync} from 'node:zlib'
import {PORT_EXAMPLES,portStudy,portCsv,portSweepCsv} from '../src/port.mjs'

try{
  const names=['lengthUm','fit','count','mv','pct','width','shuntPct','sourceDiv','drainDiv','dampingMilli','cursor']
  const options=Object.fromEntries(['case','model',...names].map(k=>[k,{type:'string'}]))
  const {values}=parseArgs({options:{...options,csv:{type:'boolean'},sweep:{type:'boolean'}}})
  const key=values.case??'late'
  if(!Object.hasOwn(PORT_EXAMPLES,key))throw Error('Unknown circuit example')
  const setup={...PORT_EXAMPLES[key]}
  if(values.model!==undefined)setup.model=values.model
  for(const name of names)if(values[name]!==undefined){
    const v=values[name]
    if(name==='cursor'&&['cut','peak','end'].includes(v))setup[name]=v
    else{
      if(!/^(0|[1-9]\d*)$/.test(v))throw Error('Expected decimal integer for '+name)
      setup[name]=Number(v)
    }
  }
  if(values.sweep&&!values.csv)throw Error('Use --csv --sweep')
  const read=name=>readFileSync(new URL('../'+name,import.meta.url))
  const refit=JSON.parse(read('validation/refit.json')),families=JSON.parse(gunzipSync(read('pulse/mechanical.gz')))
  const study=portStudy(refit,families,setup)
  if(values.csv)process.stdout.write(values.sweep?portSweepCsv(study):portCsv(study))
  else{
    const {settings,proof,run,at,runs}=study
    const point=p=>{if(p===null)return null;const {x,v,...r}=p;return r}
    const sweep=runs.map(r=>({div:r.div,hit:r.hit,peak:r.peak.u,drain:r.final.drain,error:r.error}))
    console.log(JSON.stringify({settings,bound:proof.chosen.joint,scheduled:run.switchTime,hit:run.hit,steps:run.steps,history:run.history,unresolved:!!run.unresolved,
      cut:point(run.cut),peak:point(run.peak),final:point(run.final),at:point(at),sweep},null,2))
  }
}catch(error){console.error(error.message);process.exitCode=2}

import {readFileSync} from 'node:fs'
import {parseArgs} from 'node:util'
import {flexInputs} from '../src/flex-study.mjs'
import {RING_EXAMPLES,ringStudy,ringCsv,ringShapeCsv,ringReferences} from '../src/ring.mjs'
import {ringCheckpoints} from '../motion/audit.mjs'

try{
  const {values}=parseArgs({options:{
    case:{type:'string'},model:{type:'string'},lengthUm:{type:'string'},count:{type:'string'},
    voltagePermille:{type:'string'},dampingMilli:{type:'string'},tick:{type:'string'},
    csv:{type:'boolean'},shape:{type:'boolean'}
  }})
  const name=values.case??'split'
  if(!Object.hasOwn(RING_EXAMPLES,name))throw Error('Unknown beam transient')
  if(values.shape&&!values.csv)throw Error('Use --shape with --csv')
  const setup={...RING_EXAMPLES[name]}
  if(values.model!==undefined)setup.model=values.model
  for(const key of ['lengthUm','voltagePermille','dampingMilli','count','tick'])if(values[key]!==undefined){
    if(!/^(0|[1-9]\d*)$/.test(values[key]))throw Error('Expected decimal integer for '+key)
    setup[key]=Number(values[key])
  }
  const read=name=>JSON.parse(readFileSync(new URL('../validation/'+name,import.meta.url)))
  const inputs=flexInputs(read('beam-reference.json'),read('flex-reference.json'))
  const study=ringStudy(inputs,setup)
  const {settings,basis,one,many,index,current:{x,v,...point}}=study
  const summary=run=>({count:run.count,peak:run.rows[run.peak].u,peakCycles:run.rows[run.peak].cycles,
    hit:run.hit,balance:run.error,iterations:run.iterations})
  if(values.csv)process.stdout.write(values.shape?ringShapeCsv(study):ringCsv(study))
  else console.log(JSON.stringify({settings,volts:basis.fold.voltage*settings.voltagePermille/1000,
    index,point,one:summary(one),many:summary(many),independent:ringReferences(ringCheckpoints(),settings)},null,2))
}catch(error){console.error(error.message);process.exitCode=2}

import {readFileSync} from 'node:fs'
import {parseArgs} from 'node:util'
import {flexInputs} from '../src/flex-study.mjs'
import {SPECTRUM_EXAMPLES,spectrumStudy,spectrumCsv,spectrumShapeCsv} from '../src/spectrum.mjs'

try{
  const {values}=parseArgs({options:{
    case:{type:'string'},model:{type:'string'},lengthUm:{type:'string'},mode:{type:'string'},
    level:{type:'string'},splitPct:{type:'string'},csv:{type:'boolean'},shape:{type:'boolean'}
  }})
  const name=values.case??'odd'
  if(!Object.hasOwn(SPECTRUM_EXAMPLES,name))throw Error('Unknown spectrum example')
  if(values.shape&&!values.csv)throw Error('Use --shape with --csv')
  const setup={...SPECTRUM_EXAMPLES[name]}
  if(values.model!==undefined)setup.model=values.model
  for(const key of ['lengthUm','level','mode','splitPct'])if(values[key]!==undefined){
    if(!/^(0|[1-9]\d*)$/.test(values[key]))throw Error('Expected decimal integer for '+key)
    setup[key]=Number(values[key])
  }
  const read=name=>JSON.parse(readFileSync(new URL('../validation/'+name,import.meta.url)))
  const inputs=flexInputs(read('beam-reference.json'),read('flex-reference.json'))
  const study=spectrumStudy(inputs,setup)
  const {settings,family,selected,branch,signal}=study
  if(values.csv)process.stdout.write(values.shape?spectrumShapeCsv(study):spectrumCsv(study))
  else console.log(JSON.stringify({settings,foldV:family.fold.voltage,biasV:selected.point.voltage,
    midpoint:selected.point.u,margin:selected.deficit,frequencies:selected.modes.map(m=>m.ratio),
    selected:branch.ratio,signal,fundamental:{factor:family.factor,estimate:selected.estimate,
      logSlope:selected.exponent}},null,2))
}catch(error){console.error(error.message);process.exitCode=2}

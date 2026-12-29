import {readFileSync} from 'node:fs'
import {parseArgs} from 'node:util'
import {beamStudy,beamCsv,beamSettings,BEAM_DEFAULT} from '../src/beam.mjs'
import {squaredBeamBasis,beamCombination,beamSpread,beamRepeatCsv,beamDiagnostic} from '../src/beam-spread.mjs'
const {values}=parseArgs({options:{model:{type:'string'},lengthUm:{type:'string'},all:{type:'boolean'},csv:{type:'boolean'},
  spread:{type:'boolean'},combination:{type:'string'},diagnostic:{type:'boolean'}}})
if(values.diagnostic&&(values.combination===undefined||values.csv))throw Error('Use --diagnostic with --combination only')
const modes=[values.csv&&values.combination===undefined,values.all,values.spread,values.combination!==undefined].filter(Boolean).length
if(modes>1||modes&&(values.model!==undefined||values.lengthUm!==undefined))
  throw Error('Select one beam, --all or --csv')
const settings={...BEAM_DEFAULT}
if(values.model!==undefined)settings.model=values.model
if(values.lengthUm!==undefined){
  settings.lengthUm=Number(values.lengthUm)
  if(String(settings.lengthUm)!==values.lengthUm)throw Error('Invalid length')
}
const {model,lengthUm}=beamSettings(settings)
const data=JSON.parse(readFileSync(new URL('../data/processed/beam-2012.json',import.meta.url)))
const study=beamStudy(data)
if(values.spread)console.log(JSON.stringify(beamSpread(data),null,2))
else if(values.combination!==undefined){
  const id=Number(values.combination)
  if(String(id)!==values.combination)throw Error('Invalid combination')
  if(values.csv)process.stdout.write(beamRepeatCsv(squaredBeamBasis(data),id))
  else if(values.diagnostic)console.log(JSON.stringify(beamDiagnostic(squaredBeamBasis(data),id),null,2))
  else console.log(JSON.stringify(beamCombination(squaredBeamBasis(data),id),null,2))
}
else if(values.csv)process.stdout.write(beamCsv(study))
else if(values.all)console.log(JSON.stringify(study,null,2))
else{
  const result=study.models.find(r=>r.model===model)
  const index=(lengthUm-220)/10
  console.log(JSON.stringify({source:data.source.doi,model,group:study.groups[index],held:result.held[index],
    rmse:result.rmse,mae:result.mae,worstUm:result.worstUm},null,2))
}


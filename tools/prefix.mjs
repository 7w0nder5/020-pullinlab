import {parseArgs} from 'node:util'
import {prefixStudy,prefixCsv} from '../src/prefix.mjs'
import {enduranceInputs} from './endurance-files.mjs'
import {enduranceBlock} from '../src/endurance.mjs'

try{
  const {values:v}=parseArgs({options:{
    wait:{type:'boolean'},differences:{type:'boolean'},csv:{type:'boolean'},help:{type:'boolean'}
  }})
  if(v.help){
    console.log('node tools/prefix.mjs [--wait] [--differences] [--csv]')
    console.log('Require the actual 511-tick cuts, cross-run differences on every output, or both.')
  }else{
    const study=prefixStudy(!!v.wait,!!v.differences)
    if(v.csv){
      const runs={main:enduranceInputs('main'),control:enduranceInputs('control')}
      process.stdout.write(prefixCsv(study,(profile,offset)=>enduranceBlock(runs[profile],offset)))
    }else console.log(JSON.stringify(study,null,2))
  }
}catch(error){console.error(error.message);process.exitCode=2}

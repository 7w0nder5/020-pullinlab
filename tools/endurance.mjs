import {parseArgs} from 'node:util'
import {ENDURANCE_EXAMPLES,endurancePreset,endurancePair,endurancePairCsv,enduranceDelta,enduranceCoverage,enduranceStudy,enduranceOffset,enduranceTicksCsv,enduranceMinutesCsv} from '../src/endurance.mjs'
import {enduranceInputs} from './endurance-files.mjs'

const usage=`Usage
  node tools/endurance.mjs [--profile main|control] [--case NAME] [--tick T]
                           [--offset B | --minute M --thread K] [--compare] [--csv]
  node tools/endurance.mjs [--profile main|control] --minutes --csv
  node tools/endurance.mjs --coverage

Cases: ${Object.keys(ENDURANCE_EXAMPLES).join(', ')}
The default is control, delay. Ticks and thread IDs start at zero. Minutes start at one.
--compare uses the same offset across two runs with different inputs.
--coverage reports shared offsets grouped by circuit trace availability.`

try{
  const {values:v}=parseArgs({options:{
    help:{type:'boolean'},case:{type:'string'},profile:{type:'string'},compare:{type:'boolean'},coverage:{type:'boolean'},offset:{type:'string'},tick:{type:'string'},
    minute:{type:'string'},thread:{type:'string'},minutes:{type:'boolean'},csv:{type:'boolean'}
  }})
  if(v.help){
    if(Object.keys(v).length!==1)throw Error('Use --help alone')
    console.log(usage)
  }else if(v.coverage){
    if(Object.keys(v).length!==1)throw Error('Use --coverage alone')
    console.log(JSON.stringify(enduranceCoverage(enduranceInputs('main'),enduranceInputs('control')),null,2))
  }else replay(v)
}catch(error){console.error(error.message);process.exitCode=2}

function replay(v){
  const key=v.case??'delay'
  if(!Object.hasOwn(ENDURANCE_EXAMPLES,key))throw Error('Unknown endurance example')
  if(v.minutes&&(!v.csv||Object.keys(v).some(k=>!['minutes','profile','csv'].includes(k))))throw Error('Use --minutes with --csv and optional --profile')
  if((v.minute===undefined)!==(v.thread===undefined)||v.minute!==undefined&&v.offset!==undefined)
    throw Error('Use either --offset or both --minute and --thread')
  const s=endurancePreset(v.profile??'control',key)
  const run=enduranceInputs(s.profile)
  for(const name of ['offset','tick','minute','thread']){
    if(v[name]===undefined)continue
    if(!/^(0|[1-9]\d*)$/.test(v[name]))throw Error('Expected an integer for '+name)
    if(name==='offset'||name==='tick')s[name]=Number(v[name])
  }
  if(v.minute!==undefined)s.offset=enduranceOffset(run,Number(v.minute),Number(v.thread))
  const study=enduranceStudy(run,s)
  if(v.compare){
    const pair=endurancePair(study.block,enduranceInputs(s.profile==='control'?'main':'control'))
    if(!pair)throw Error('Offset outside shared blocks')
    if(v.csv)process.stdout.write(endurancePairCsv(pair))
    else console.log(JSON.stringify({offset:s.offset,inputs:pair.samples.length,firstInput:pair.samples[0]??null,
      outputs:pair.changed.length,firstOutput:pair.changed[0]??null,differences:pair.differences,tick:s.tick,delta:enduranceDelta(pair,s.tick)},null,2))
  }else if(v.csv)process.stdout.write(v.minutes?enduranceMinutesCsv(run):enduranceTicksCsv(study))
  else{
    const {block,settings,counter,row,rtl,minute}=study
    const {offset,thread,matched,stats,events}=block
    console.log(JSON.stringify({settings,block:block.block,offset,thread,matched,stats,events,counter,row,rtl,
      minute:minute.minute,minuteEnd:minute.utc,activeWallSeconds:minute.activeWallSeconds},null,2))
  }
}

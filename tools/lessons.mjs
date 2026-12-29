import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {readPacked} from '../packed/read.mjs'
import {gateEnergy} from '../gate/read.mjs'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {parseArgs} from 'node:util'
import assert from 'node:assert/strict'
import {DEFAULTS} from '../src/lab.mjs'
import {IDEAL} from '../src/readout.mjs'
import {DEFAULT_DESIGN} from '../src/design.mjs'
import {DEFAULT_NOISE} from '../src/noise.mjs'
import {DEFAULT_CUTOFF} from '../src/cutoff.mjs'
import {DEFAULT_DISCHARGE} from '../src/discharge.mjs'
import {DEFAULT_COMPARISON} from '../src/comparison.mjs'
import {DEFAULT_ATLAS,readAtlas} from '../src/atlas.mjs'
import {UART_DEFAULT,unpackTx} from '../src/uart.mjs'
import {BEAM_DEFAULT,beamStudy} from '../src/beam.mjs'
import {squaredBeamBasis} from '../src/beam-spread.mjs'
import {FLEX_DEFAULT,flexInputs} from '../src/flex-study.mjs'
import {REFIT_DEFAULT} from '../src/refit.mjs'
import {PLAN_DEFAULT} from '../src/allocation.mjs'
import {WITNESS_DEFAULT} from '../src/witness.mjs'
import {readProofBundle,proofStimuli} from './proof-files.mjs'
import {LESSONS,lessonById,lessonValue} from '../src/lessons.mjs'
import {CURRENT_FORMAT,revisionFields,lessonProject,projectSetup} from '../src/project.mjs'
import {FAULT_DEFAULT} from '../src/faults.mjs'
import {METER_DEFAULT} from '../src/meter.mjs'
import {LOADING_DEFAULT} from '../src/loading.mjs'
import {DUAL_DEFAULT} from '../src/dual.mjs'
import {DECODER_DEFAULT} from '../src/decoder.mjs'
import {BURST_DEFAULT} from '../src/burst.mjs'
import {ENVELOPE_DEFAULT} from '../src/envelope.mjs'
import {TUBE_DEFAULT} from '../src/tube.mjs'
import {OBSERVER_DEFAULT,prepareObserver} from '../src/observer.mjs'
import {DIAGNOSIS_DEFAULT,prepareDiagnosis} from '../src/diagnosis.mjs'
import {ENDURANCE_DEFAULT} from '../src/endurance.mjs'
import {SPECTRUM_DEFAULT} from '../src/spectrum.mjs'
import {RING_DEFAULT} from '../src/ring.mjs'
import {BARRIER_DEFAULT} from '../src/barrier.mjs'
import {ROBUST_DEFAULT} from '../src/robust.mjs'
import {GUARD_DEFAULT} from '../src/guard.mjs'
import {FOLD_DEFAULT} from '../src/fold.mjs'
import {PULSE_DEFAULT} from '../src/pulse.mjs'
import {PORT_DEFAULT} from '../src/port.mjs'
import {PACKED_DEFAULT} from '../src/packed.mjs'
import {GATE_DEFAULT} from '../src/gate.mjs'
import {DURATION_DEFAULT} from '../src/duration.mjs'
import {RATIO_DEFAULT} from '../src/ratio.mjs'
import {tubeInputs} from './tube-files.mjs'
import {LINK_DEFAULT} from '../src/link.mjs'
import {RECOVERY_DEFAULT} from '../src/recovery.mjs'
import {SUPPLY_DEFAULT} from '../src/supply.mjs'

const bytes=path=>readFileSync(new URL('../'+path,import.meta.url))
const json=path=>JSON.parse(bytes(path))
export function lessonInputs(){
  const get=name=>json('validation/'+name+'.json')
  const beamFile=json('data/processed/beam-2012.json'),reference=get('beam-reference')
  return {study:get('study'),phases:get('phases'),paired:get('paired'),design:get('design'),
    atlas:readAtlas(gunzipSync(bytes('validation/atlas.gz'))),
    uart:unpackTx(gunzipSync(bytes('validation/uart-edges.gz'))),
    beam:beamStudy(beamFile),basis:squaredBeamBasis(beamFile),firstRepeat:reference.spread.minId,
    flex:flexInputs(reference,get('flex-reference')),refit:get('refit'),barrier:json('barrier/bounds.json').families,robust:JSON.parse(gunzipSync(bytes('robust/fits.gz'))).families,pulse:JSON.parse(gunzipSync(bytes('pulse/mechanical.gz'))),packed:{...readPacked(),energy:gateEnergy()},
    proof:proofStimuli(readProofBundle().evidence),tube:tubeInputs().summary,
    diagnosis:prepareDiagnosis(tubeInputs().orders),observer:prepareObserver(readFileSync(new URL('../observer/expected.bin',import.meta.url)))}
}
export function blankProject(data,language='zh-CN',format=CURRENT_FORMAT){
  const initial={format,language,section:'experiment',lesson:null,single:false,supply:SUPPLY_DEFAULT,
    recovery:RECOVERY_DEFAULT,link:LINK_DEFAULT,fault:FAULT_DEFAULT,meter:METER_DEFAULT,loading:LOADING_DEFAULT,dual:DUAL_DEFAULT,decoder:DECODER_DEFAULT,burst:BURST_DEFAULT,envelope:ENVELOPE_DEFAULT,tube:TUBE_DEFAULT,observer:OBSERVER_DEFAULT,diagnosis:DIAGNOSIS_DEFAULT,endurance:ENDURANCE_DEFAULT,spectrum:SPECTRUM_DEFAULT,ring:RING_DEFAULT,barrier:BARRIER_DEFAULT,robust:ROBUST_DEFAULT,guard:GUARD_DEFAULT,fold:FOLD_DEFAULT,pulse:PULSE_DEFAULT,port:PORT_DEFAULT,packed:PACKED_DEFAULT,gate:GATE_DEFAULT,duration:DURATION_DEFAULT,ratio:RATIO_DEFAULT,
    readout:{config:DEFAULTS,drive:'step',phase:0,front:IDEAL},
    display:{drive:'step',view:'travel',detail:false,tick:0,geometry:false},
    comparison:{profile:3,change:'newMiss',index:0},pins:[],design:DEFAULT_DESIGN,noise:DEFAULT_NOISE,
    cutoff:DEFAULT_CUTOFF,discharge:DEFAULT_DISCHARGE,policies:DEFAULT_COMPARISON,
    sensitivity:{side:'right',clock:null},atlas:{settings:DEFAULT_ATLAS,axis:'rise',bin:null},
    uart:UART_DEFAULT,beam:BEAM_DEFAULT,repeatId:data.firstRepeat,flex:FLEX_DEFAULT,
    refit:REFIT_DEFAULT,allocation:PLAN_DEFAULT,witness:WITNESS_DEFAULT}
  const contents=format===CURRENT_FORMAT?initial:Object.fromEntries(revisionFields(format).map(k=>[k,initial[k]]))
  return projectSetup(contents,data.paired)
}
export function lessonReport(data){
  const origin=blankProject(data)
  return LESSONS.map(({id,section,expected,places,unit})=>{
    const p=lessonProject(origin,id,data.paired)
    const reading=lessonValue(id,p,data)
    assert.equal(reading,expected,id)
    return {id,section,reading,places,unit}
  })
}
function main(){
  const {values}=parseArgs({options:{id:{type:'string'},check:{type:'boolean'},csv:{type:'boolean'},
    language:{type:'string'},list:{type:'boolean'}}})
  const {id,check,csv,list,language='zh-CN'}=values
  if([id,check,csv,list].filter(Boolean).length!==1||!['en','zh-CN'].includes(language))
    throw Error('Usage: node tools/lessons.mjs (--id 04C | --list | --csv | --check) [--language en|zh-CN]')
  if(list){
    for(const item of LESSONS)console.log(item.id,item.question[language==='en'?1:0])
    return
  }
  if(id)lessonById(id)
  const data=lessonInputs()
  if(id){
    const p=lessonProject(blankProject(data,language),id,data.paired)
    console.log(JSON.stringify(p,null,2))
    return
  }
  const rows=lessonReport(data)
  if(csv)process.stdout.write(['id,section,reading,places,unit',
    ...rows.map(r=>[r.id,r.section,r.reading.toFixed(r.places),r.places,r.unit].join(','))].join('\r\n')+'\r\n')
  else console.log(rows.length+' exercises checked across '+new Set(rows.map(r=>r.section)).size+' sections')
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{main()}catch(error){console.error(error.message);process.exitCode=2}
}

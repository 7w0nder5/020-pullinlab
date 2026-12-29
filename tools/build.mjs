import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import {execFileSync} from 'node:child_process'
import {gunzipSync} from 'node:zlib'
import { DEFAULTS, STOP, PERIODS } from '../src/lab.mjs'
import { PHASES } from '../src/readout.mjs'
import { FRONTS } from '../src/paired.mjs'
import { THRESHOLDS,LEAD_US,DESIGN_RESOLUTION } from '../src/design.mjs'
import {flexInputs} from '../src/flex-study.mjs'
import {tubeInputs} from './tube-files.mjs'
import {ringCheckpoints} from '../motion/audit.mjs'
import {readPacked} from '../packed/read.mjs'
import {gateEnergy} from '../gate/read.mjs'
import {readProofBundle,proofStimuli} from './proof-files.mjs'
const root=fileURLToPath(new URL('../',import.meta.url))
const text=path=>readFileSync(resolve(root,path),'utf8').replaceAll('\r\n','\n')
const study=JSON.parse(text('validation/study.json'))
const phases=JSON.parse(text('validation/phases.json'))
const paired=JSON.parse(text('validation/paired.json'))
const design=JSON.parse(text('validation/design.json'))
const noise=JSON.parse(text('validation/noise.json'))
const cutoff=JSON.parse(text('validation/cutoff.json'))
const discharge=JSON.parse(text('validation/discharge.json'))
for(const [key,value] of Object.entries({defaults:DEFAULTS,fronts:FRONTS,thresholds:THRESHOLDS,leadUs:LEAD_US,phases:PHASES,resolution:DESIGN_RESOLUTION}))
  if(JSON.stringify(design[key])!==JSON.stringify(value))throw Error('Regenerate validation/design.json')
if(paired.phases!==PHASES || JSON.stringify(paired.fronts)!==JSON.stringify(FRONTS) ||
   JSON.stringify(paired.defaults)!==JSON.stringify(DEFAULTS) ||
   paired.traces.length!==phases.traces.length ||
   paired.traces.some(({voltagePct,dampingMilli,drive,hitUs,ranges},i)=>{
     const row=study.rows[i>>1]
     return voltagePct!==row.voltagePct || dampingMilli!==row.dampingMilli ||
       drive!==(i%2?'ramp':'step') || hitUs!==row[drive+'HitUs'] || ranges.length!==FRONTS.length
   })) throw Error('Regenerate validation/paired.json')
if(phases.count!==PHASES || phases.traces.length!==study.rows.length*2 ||
   phases.traces.some((t,i)=>t.longest.length!==PHASES ||
     t.longest[0]!==study.rows[i>>1][t.drive+'Longest'])) throw Error('Regenerate validation/phases.json')
if (JSON.stringify(study.defaults)!==JSON.stringify(DEFAULTS) || study.stopFraction!==STOP ||
    study.cycles!==PERIODS || study.rows.length!==186) throw Error('Regenerate validation/study.json')
const modules=['lab','readout','paired','design','noise','cutoff','discharge','population','comparison','sensitivity','atlas','uart','beam','beam-spread','flex','flex-study','refit','allocation','witness','supply','recovery','link','faults','meter','loading','dual','decoder','decoder-study','burst','envelope','tube','observer','diagnosis','stress','endurance','prefix','spectrum','ring','barrier','robust','../guard/model','guard','../fold/model','fold','pulse','port','../packed/model','packed','../gate/model','gate','duration','../ratio/model','ratio','lessons','project','notebook','routes','measurement','report']
function inlineModule(name,i){
  const code=text('src/'+name+'.mjs').replace(/^import .* from '(?:\.\/([a-z0-9_-]+)|(\.\.\/(?:guard|fold|packed|gate|ratio)\/model))\.mjs'$/gm,(_,local,external)=>{
    const dependency=local??external
    if(!modules.slice(0,i).includes(dependency))throw Error('Missing or late module '+dependency+' in '+name)
    return ''
  }).replace(/^export /gm,'')
  if(/^(import|export)\b/m.test(code))throw Error('Unsupported module syntax in '+name)
  return code
}
const enduranceAsset=suffix=>JSON.stringify(Object.fromEntries(['main','control'].map(profile=>
  [profile,readFileSync(resolve(root,'stress/'+profile+suffix)).toString('base64')])))
const pieces={
  STYLE:['style','readout','paired','project','design','noise','cutoff','discharge','comparison','sensitivity','atlas','uart','beam','flex','refit','witness','supply','recovery','link','faults','meter','loading','dual','decoder','burst','envelope','tube','observer','diagnosis','endurance','prefix','spectrum','ring','barrier','robust','guard','fold','pulse','port','packed','gate','duration','ratio','notebook','routes','shell','measurement','report'].map(name=>text('web/'+name+'.css')).join('\n'),
  CORE:"'use strict'\n"+modules.map(inlineModule).join('\n'),
  CUTDATA:'const CUT_DATA = '+JSON.stringify(cutoff).replaceAll('<','\\u003c'),
  CUTOFF:text('web/cutoff.js'),
  RCDATA:'const RC_DATA = '+JSON.stringify(discharge).replaceAll('<','\\u003c'),
  DISCHARGE:text('web/discharge.js'),
  COMPARISON:text('web/comparison.js'),
  SENSITIVITY:text('web/sensitivity.js'),
  ATLASDATA:'const ATLAS_DATA = '+JSON.stringify(readFileSync(resolve(root,'validation/atlas.gz')).toString('base64')),
  ATLAS:text('web/atlas.js'),
  UARTDATA:'const UART_DATA = '+JSON.stringify(readFileSync(resolve(root,'validation/uart-edges.gz')).toString('base64')),
  UART:text('web/uart.js'),
  BEAMDATA:'const BEAM_DATA = '+JSON.stringify(JSON.parse(text('data/processed/beam-2012.json'))).replaceAll('<','\\u003c')+
    '\nconst REPEAT_DATA = '+JSON.stringify(JSON.parse(text('validation/beam-reference.json')).spread),
  BEAM:text('web/beam.js'),
  FLEXDATA:'const FLEX_DATA = '+JSON.stringify(flexInputs(JSON.parse(text('validation/beam-reference.json')),
    JSON.parse(text('validation/flex-reference.json')))).replaceAll('<','\\u003c'),
  FLEX:text('web/flex.js'),
  REFITDATA:'const REFIT_DATA = '+JSON.stringify(JSON.parse(text('validation/refit.json'))).replaceAll('<','\\u003c'),
  REFIT:text('web/refit.js'),
  WITNESSDATA:'const WITNESS_DATA = '+JSON.stringify(proofStimuli(readProofBundle().evidence)).replaceAll('<','\\u003c'),
  WITNESS:text('web/witness.js'),
  NOISEDATA:'const NOISE_DATA = '+JSON.stringify(noise).replaceAll('<','\\u003c'),
  NOISE:text('web/noise.js'),
  DESIGNDATA:'const DESIGN_DATA = '+JSON.stringify(design).replaceAll('<','\\u003c'),
  DESIGN:text('web/design.js'),
  PROJECT:text('web/project.js'),
  LESSONS:text('web/lessons.js'),
  NOTEBOOK:text('web/notebook.js'),
  SUPPLY:text('web/supply.js'),
  RECOVERY:text('web/recovery.js'),
  LINK:text('web/link.js'),
  FAULTS:text('web/faults.js'),
  METER:text('web/meter.js'),
  LOADING:text('web/loading.js'),
  DUAL:text('web/dual.js'),
  DECODERDATA:'const DECODER_DATA = '+JSON.stringify(readFileSync(resolve(root,'decoder/expected.bin')).toString('base64')),
  DECODER:text('web/decoder.js'),
  BURST:text('web/burst.js'),
  ENVELOPE:text('web/envelope.js'),
  TUBEDATA:'const TUBE_DATA = '+JSON.stringify(tubeInputs().orders).replaceAll('<','\\u003c'),
  TUBE:text('web/tube.js'),
  OBSERVERDATA:'const OBSERVER_DATA = '+JSON.stringify(readFileSync(resolve(root,'observer/expected.bin')).toString('base64')),
  OBSERVER:text('web/observer.js'),
  DIAGNOSISMAP:'const DIAGNOSIS_MAP = '+JSON.stringify(readFileSync(resolve(root,'diagnosis/map.bin')).toString('base64')),
  DIAGNOSIS:text('web/diagnosis.js'),
  ENDURANCELOG:'const ENDURANCE_LOG = '+enduranceAsset('.gz'),
  ENDURANCERTL:'const ENDURANCE_RTL = '+enduranceAsset('-rtl.gz'),
  ENDURANCE:text('web/endurance.js'),
  PREFIX:text('web/prefix.js'),
  SPECTRUM:text('web/spectrum.js'),
  RINGCHECKS:'const RING_CHECKS = '+JSON.stringify(ringCheckpoints()),
  RING:text('web/ring.js'),
  BARRIERDATA:'const BARRIER_DATA = '+JSON.stringify(JSON.parse(text('barrier/bounds.json')).families),
  BARRIER:text('web/barrier.js'),
  ROBUSTDATA:'const ROBUST_DATA = '+JSON.stringify(JSON.parse(gunzipSync(readFileSync(resolve(root,'robust/fits.gz')))).families),
  ROBUST:text('web/robust.js'),
  GUARDDATA:'const GUARD_DATA = '+JSON.stringify(readFileSync(resolve(root,'guard/expected.bin')).toString('base64')),
  GUARD:text('web/guard.js'),
  FOLDDATA:'const FOLD_DATA = '+JSON.stringify(text('fold/counts.csv')),
  FOLD:text('web/fold.js'),
  PULSEDATA:'const PULSE_DATA = '+JSON.stringify(JSON.parse(gunzipSync(readFileSync(resolve(root,'pulse/mechanical.gz'))))),
  PULSE:text('web/pulse.js'),
  PORT:text('web/port.js'),
  PACKEDDATA:'const PACKED_DATA = '+JSON.stringify({...readPacked(),energy:gateEnergy()}),
  PACKED:text('web/packed.js'),
  GATE:text('web/gate.js'),
  DURATION:text('web/duration.js'),
  RATIOREPLAY:'const RATIO_REPLAY = '+JSON.stringify(text('ratio/replay.hex').trim().split('\n')),
  RATIO:text('web/ratio.js'),
  PAIRDATA:'const PAIR_DATA = '+JSON.stringify(paired).replaceAll('<','\\u003c'),
  PAIRED:text('web/paired.js'),
  PHASEDATA:'const PHASE_DATA = '+JSON.stringify(phases).replaceAll('<','\\u003c'),
  READOUT:text('web/readout.js'),
  STUDY:'const STUDY = '+JSON.stringify(study).replaceAll('<','\\u003c'),
  DEVICE:text('web/plate.js'), PLOT:text('web/plot.js'), APP:text('web/app.js'),
  ROUTES:text('web/routes.js'),
  SHELL:text('web/shell.js'),
  MEASUREMENT:text('web/measurement.js'),
  REPORT:text('web/report.js'),
  SESSION:text('web/session.js')
}
// Exclude the 45 inactive panels from layout before the inline solver starts.
let html=text('web/index.html').replaceAll('<section class="scan','<section hidden class="scan')
const templateIds=new Set()
for(const [,id] of html.matchAll(/\sid="([^"]+)"/g)){
  if(templateIds.has(id))throw Error('Duplicate template id '+id)
  templateIds.add(id)
}
for(const [key,body] of Object.entries(pieces)){
  const tag='/*'+key+'*/'
  if (html.split(tag).length!==2 || /<\/(?:script|style)>/i.test(body)) throw Error(key)
  html=html.replace(tag,()=>body)
}
// A classic script silently permits later function declarations to
// replace earlier ones. Module grammar catches those collisions at build time.
const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
if(scripts.length!==1)throw Error('Expected one inline lab script')
execFileSync(process.execPath,['--input-type=module','--check'],{
  input:scripts[0][1],cwd:root,stdio:['pipe','ignore','inherit']
})
const output=resolve(root,'docs/index.html')
if(process.argv.includes('--check')){
  if(text('docs/index.html')!==html) throw Error('Run node tools/build.mjs')
}else{
  mkdirSync(resolve(root,'docs'),{recursive:true})
  writeFileSync(output,html)
}
console.log('PullInLab · docs/index.html · '+Buffer.byteLength(html)+' bytes')

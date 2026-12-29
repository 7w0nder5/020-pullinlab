import {PERIODS} from './lab.mjs'
import {readoutSetup} from './readout.mjs'
import {pairedAudit} from './paired.mjs'
import {designSettings} from './design.mjs'
import {noiseSettings} from './noise.mjs'
import {cutoffSettings} from './cutoff.mjs'
import {dischargeSettings} from './discharge.mjs'
import {comparisonSettings} from './comparison.mjs'
import {prepareSensitivity} from './sensitivity.mjs'
import {atlasSettings} from './atlas.mjs'
import {uartSettings} from './uart.mjs'
import {beamSettings} from './beam.mjs'
import {beamRepeatId} from './beam-spread.mjs'
import {flexSettings} from './flex-study.mjs'
import {refitSettings} from './refit.mjs'
import {planSettings} from './allocation.mjs'
import {witnessSettings} from './witness.mjs'
import {lessonById} from './lessons.mjs'
import {supplySettings} from './supply.mjs'
import {recoverySettings} from './recovery.mjs'
import {linkSettings} from './link.mjs'
import {faultSettings} from './faults.mjs'
import {meterSettings} from './meter.mjs'
import {loadingSettings} from './loading.mjs'
import {dualSettings} from './dual.mjs'
import {decoderSettings} from './decoder.mjs'
import {burstSettings} from './burst.mjs'
import {envelopeSettings} from './envelope.mjs'
import {tubeSettings} from './tube.mjs'
import {observerSettings} from './observer.mjs'
import {diagnosisSettings} from './diagnosis.mjs'
import {enduranceSettings} from './endurance.mjs'
import {spectrumSettings} from './spectrum.mjs'
import {ringSettings} from './ring.mjs'
import {barrierSettings} from './barrier.mjs'
import {robustSettings} from './robust.mjs'
import {guardSettings} from './guard.mjs'
import {foldSettings} from './fold.mjs'
import {pulseSettings} from './pulse.mjs'
import {portSettings} from './port.mjs'
import {packedSettings} from './packed.mjs'
import {gateSettings} from './gate.mjs'
import {durationSettings} from './duration.mjs'
import {ratioSettings} from './ratio.mjs'

export const SECTIONS=Object.freeze(['experiment','sweep','audit','phaseLab','flips','paired','design','noise','cutoff','discharge','comparison','sensitivity','atlas','uart','beam','repeats','flex','refit','allocation','proofLab','supply','recovery','linkLab','faultLab','meterLab','loadingLab','dualLab','decoderLab','burstLab','envelopeLab','tubeLab','observerLab','diagnosisLab','enduranceLab','spectrumLab','ringLab','barrierLab','robustLab','guardLab','foldLab','pulseLab','portLab','packedLab','gateLab','durationLab','ratioLab'])
export const PROJECT_FORMAT='PullInLab/1'
export const DESIGN_FORMAT='PullInLab/2'
export const NOISE_FORMAT='PullInLab/3'
export const CUTOFF_FORMAT='PullInLab/4'
export const DISCHARGE_FORMAT='PullInLab/5'
export const POLICIES_FORMAT='PullInLab/6'
export const SENSITIVITY_FORMAT='PullInLab/7'
export const ATLAS_FORMAT='PullInLab/8'
export const UART_FORMAT='PullInLab/9'
export const BEAM_FORMAT='PullInLab/10'
export const FLEX_FORMAT='PullInLab/11'
export const REFIT_FORMAT='PullInLab/12'
export const WITNESS_FORMAT='PullInLab/13'
export const SINGLE_FORMAT='PullInLab/14'
export const LESSON_FORMAT='PullInLab/15'
export const SUPPLY_FORMAT='PullInLab/16'
export const RECOVERY_FORMAT='PullInLab/17'
export const LINK_FORMAT='PullInLab/18'
export const FAULT_FORMAT='PullInLab/19'
export const METER_FORMAT='PullInLab/20'
export const LOADING_FORMAT='PullInLab/21'
export const DUAL_FORMAT='PullInLab/22'
export const DECODER_FORMAT='PullInLab/23'
export const BURST_FORMAT='PullInLab/24'
export const ENVELOPE_FORMAT='PullInLab/25'
export const TUBE_FORMAT='PullInLab/26'
export const OBSERVER_FORMAT='PullInLab/27'
export const DIAGNOSIS_FORMAT='PullInLab/28'
export const ENDURANCE_FORMAT='PullInLab/29'
export const SPECTRUM_FORMAT='PullInLab/30'
export const RING_FORMAT='PullInLab/31'
export const BARRIER_FORMAT='PullInLab/32'
export const ROBUST_FORMAT='PullInLab/33'
export const GUARD_FORMAT='PullInLab/34'
export const FOLD_FORMAT='PullInLab/35'
export const PULSE_FORMAT='PullInLab/36'
export const PORT_FORMAT='PullInLab/37'
export const PACKED_FORMAT='PullInLab/38'
export const GATE_FORMAT='PullInLab/39'
export const DURATION_FORMAT='PullInLab/40'
export const RATIO_FORMAT='PullInLab/41'
export const LAB_TOPICS=Object.freeze({
  device:['experiment','sweep','audit','tubeLab'],
  readout:['phaseLab','flips','paired','design','noise','meterLab','loadingLab','dualLab','burstLab','envelopeLab'],
  control:['cutoff','discharge','comparison','sensitivity','atlas','supply','recovery','gateLab','durationLab','ratioLab'],
  materials:['beam','repeats','flex','refit','allocation','spectrumLab','ringLab','barrierLab','robustLab','pulseLab','portLab'],
  digital:['uart','proofLab','linkLab','faultLab','decoderLab','observerLab','diagnosisLab','enduranceLab','guardLab','foldLab','packedLab']
})
export const PIN_LIMIT=8

// Exact project versions, with the fields introduced by each revision.
const revisions=[
  [PROJECT_FORMAT],[DESIGN_FORMAT,'design'],[NOISE_FORMAT,'noise'],[CUTOFF_FORMAT,'cutoff'],
  [DISCHARGE_FORMAT,'discharge'],[POLICIES_FORMAT,'policies'],[SENSITIVITY_FORMAT,'sensitivity'],
  [ATLAS_FORMAT,'atlas'],[UART_FORMAT,'uart'],[BEAM_FORMAT,'beam','repeatId'],[FLEX_FORMAT,'flex'],
  [REFIT_FORMAT,'refit','allocation'],[WITNESS_FORMAT,'witness'],[SINGLE_FORMAT,'single'],[LESSON_FORMAT,'lesson'],
  [SUPPLY_FORMAT,'supply'],[RECOVERY_FORMAT,'recovery'],[LINK_FORMAT,'link'],[FAULT_FORMAT,'fault'],[METER_FORMAT,'meter'],[LOADING_FORMAT,'loading'],[DUAL_FORMAT,'dual'],[DECODER_FORMAT,'decoder'],[BURST_FORMAT,'burst'],[ENVELOPE_FORMAT,'envelope'],[TUBE_FORMAT,'tube'],[OBSERVER_FORMAT,'observer'],[DIAGNOSIS_FORMAT,'diagnosis'],[ENDURANCE_FORMAT,'endurance'],[SPECTRUM_FORMAT,'spectrum'],[RING_FORMAT,'ring'],[BARRIER_FORMAT,'barrier'],[ROBUST_FORMAT,'robust'],[GUARD_FORMAT,'guard'],[FOLD_FORMAT,'fold'],[PULSE_FORMAT,'pulse'],[PORT_FORMAT,'port'],[PACKED_FORMAT,'packed'],[GATE_FORMAT,'gate'],[DURATION_FORMAT,'duration'],[RATIO_FORMAT,'ratio']
]
export const CURRENT_FORMAT=revisions.at(-1)[0]
const projectFields=new Map()
let revisionKeys=['format','language','section','readout','display','comparison','pins']
for(const [format,...fields] of revisions){
  revisionKeys=revisionKeys.concat(fields)
  projectFields.set(format,Object.freeze(revisionKeys))
}
export function revisionFields(format){
  if(!projectFields.has(format))throw new RangeError('Unsupported project')
  return projectFields.get(format)
}

function requireFields(value,keys) {
  if(!value || typeof value!=='object' || Array.isArray(value) ||
    Object.keys(value).length!==keys.length || keys.some(k=>!Object.hasOwn(value,k)))
    throw new TypeError('Incomplete object')
}

export function projectSetup(input,study) {
  const fields=revisionFields(input?.format)
  requireFields(input,fields)
  const {format,language,section,display,comparison,pins}=input
  if(!['zh-CN','en'].includes(language) || !SECTIONS.includes(section))
    throw new RangeError('Unsupported project')
  const readout=readoutSetup(input.readout)
  requireFields(display,['drive','view','detail','tick','geometry'])
  const {drive,view,detail,tick,geometry}=display
  if(!['step','ramp'].includes(drive) || !['travel','branch','sensor'].includes(view) ||
    typeof detail!=='boolean' || typeof geometry!=='boolean' ||
    !Number.isInteger(tick) || tick<0 || tick>PERIODS*128)
    throw new RangeError('Invalid display')
  if(!Array.isArray(pins) || pins.length>PIN_LIMIT) throw new RangeError('Invalid pins')
  const cleanPins=Array.from(pins,readoutSetup)
  requireFields(comparison,['profile','change','index'])
  const {profile,change,index}=comparison
  if(!Number.isInteger(profile) || profile<1 || profile>3 ||
     !['newMiss','suppressed','later','rescued','newFalse','earlier','same'].includes(change) ||
     !Number.isInteger(index) || index<0 ||
     index>=pairedAudit(study,readout.config.holdSamples).stats[profile][change])
    throw new RangeError('Invalid comparison')
  const extra={}
  if(fields.includes('lesson'))extra.lesson=input.lesson===null?null:lessonById(input.lesson).id
  if(fields.includes('single')){
    if(typeof input.single!=='boolean')throw new TypeError('Invalid section mode')
    extra.single=input.single
  }
  for(const [field,validate] of [['design',designSettings],['noise',noiseSettings],['cutoff',cutoffSettings],
    ['discharge',dischargeSettings],['policies',comparisonSettings],['uart',uartSettings],['beam',beamSettings],
    ['repeatId',beamRepeatId],['flex',flexSettings],['refit',refitSettings],['allocation',planSettings],
    ['witness',witnessSettings],['supply',supplySettings],['recovery',recoverySettings],['link',linkSettings],['fault',faultSettings],
    ['meter',meterSettings],['loading',loadingSettings],['dual',dualSettings],['decoder',decoderSettings],['burst',burstSettings],['envelope',envelopeSettings],['tube',tubeSettings],['observer',observerSettings],['diagnosis',diagnosisSettings],['endurance',enduranceSettings],['spectrum',spectrumSettings],['ring',ringSettings],['barrier',barrierSettings],['robust',robustSettings],['guard',guardSettings],['fold',foldSettings],['pulse',pulseSettings],['port',portSettings],['packed',packedSettings],['gate',gateSettings],['duration',durationSettings],['ratio',ratioSettings]])
    if(fields.includes(field))extra[field]=validate(input[field])
  if(fields.includes('atlas')){
    requireFields(input.atlas,['settings','axis','bin'])
    const {axis,bin}=input.atlas
    const settings=atlasSettings(input.atlas.settings)
    if(!['rise','voltage','damping'].includes(axis))throw new RangeError('Invalid atlas axis')
    const group=v=>axis==='rise'?v:axis==='voltage'?v-85:v>>3
    if(bin!==null&&(!Number.isInteger(bin)||bin<group(settings[axis+'Min'])||bin>group(settings[axis+'Max'])))
      throw new RangeError('Selected group outside the atlas filters')
    extra.atlas={settings,axis,bin}
  }
  if(fields.includes('sensitivity')){
    const policy=extra.policies
    requireFields(input.sensitivity,['side','clock'])
    const {side,clock}=input.sensitivity
    if(!['left','right'].includes(side))throw new RangeError('Invalid policy side')
    if(clock!==null){
      const {id,phase,delay,load}=policy
      prepareSensitivity(id).inspect({id,phase,delay,load,clock,rule:policy[side]})
    }
    extra.sensitivity={side,clock}
  }
  return {format,language,section,readout,display:{drive,view,detail,tick,geometry},
    comparison:{profile,change,index},pins:cleanPins,...extra}
}

export function lessonProject(project,id,study){
  const {setup,section}=lessonById(id)
  return projectSetup({...project,...setup,format:CURRENT_FORMAT,section,single:true,lesson:id},study)
}

// A share fragment carries only validated numeric settings and enumerated choices.
export function projectFragment(input,study) {
  return '#project='+encodeURIComponent(JSON.stringify(projectSetup(input,study)))
}

export function parseFragment(hash,study) {
  if(typeof hash!=='string' || hash.length>16384 || !hash.startsWith('#project='))
    throw new TypeError('Invalid project link')
  return projectSetup(JSON.parse(decodeURIComponent(hash.slice('#project='.length))),study)
}

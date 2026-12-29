import {readFileSync} from 'node:fs'
import {parseArgs} from 'node:util'
import assert from 'node:assert/strict'
import {noiseStudy,noiseExample,noiseCsv,NOISE_RULES,NOISE_LEAD} from '../src/noise.mjs'
import {readout} from '../src/readout.mjs'
import {DESIGN_RESOLUTION} from '../src/design.mjs'

const {values}=parseArgs({options:{check:{type:'boolean'},example:{type:'string'},csv:{type:'boolean'}}})
const archive=()=>JSON.parse(readFileSync(new URL('../validation/noise.json',import.meta.url)))
if(values.example!==undefined){
  if(values.check || !/^[0-3]$/.test(values.example))throw Error('Use --example 0..3 [--csv]')
  const rule=Number(values.example)
  const {readout:setup,noise}=noiseExample(archive(),rule)
  if(values.csv){
    const {config,drive,front,phase}=setup
    const {hitUs,phases}=readout(config,drive,front,DESIGN_RESOLUTION)
    process.stdout.write(noiseCsv(phases[phase].samples,hitUs,...NOISE_RULES[rule],noise.amplitude,NOISE_LEAD))
  }else process.stdout.write(JSON.stringify(setup,null,2)+'\n')
}else if(values.csv)throw Error('Provide --example 0..3 for --csv')
else if(values.check){
  const data=noiseStudy()
  assert.deepEqual(data,archive())
  console.table(data.examples.map(({values,spread,...item},i)=>({
    rule:NOISE_RULES[i].join('/'),...item,independent:values[0],fixed:values[2],spread
  })))
}else process.stdout.write(JSON.stringify(noiseStudy())+'\n')

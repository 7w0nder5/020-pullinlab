import {readFileSync} from 'node:fs'
import {parseArgs} from 'node:util'
import {DECODER_DEFAULT,decoderTable} from '../src/decoder.mjs'
import {decoderSequence,decoderReading,decoderStepsCsv,decoderFramesCsv} from '../src/decoder-study.mjs'

try{
  const fields=Object.keys(DECODER_DEFAULT)
  const {values}=parseArgs({options:{
    ...Object.fromEntries(fields.map(k=>[k,{type:'string'}])),
    csv:{type:'boolean'},frames:{type:'boolean'}
  }})
  const sequence=decoderSequence(readFileSync(new URL('../decoder/expected.bin',import.meta.url)))
  const settings={...DECODER_DEFAULT}
  for(const k of fields)if(values[k]!==undefined){
    if(!/^(0|[1-9]\d*)$/.test(values[k]))throw Error('Expected an integer for '+k)
    settings[k]=Number(values[k])
  }
  if(values.frames){
    if(!values.csv||fields.some(k=>values[k]!==undefined))throw Error('Use --frames with --csv alone')
    process.stdout.write(decoderFramesCsv(sequence))
  }else{
    const r=decoderReading(decoderTable(),sequence,settings)
    if(values.csv)process.stdout.write(decoderStepsCsv(r))
    else console.log(JSON.stringify(r,null,2))
  }
}catch(error){console.error(error.message);process.exitCode=2}

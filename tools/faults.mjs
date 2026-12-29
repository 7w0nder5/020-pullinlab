import {parseArgs} from 'node:util'
import {readFileSync} from 'node:fs'
import {FAULT_DEFAULT,faultSettings,faultGrid,faultStudy,faultGridCsv,faultGroupCsv} from '../src/faults.mjs'

try{
  const {values}=parseArgs({options:{frame:{type:'string'},offset:{type:'string'},bit:{type:'string'},
    repeat:{type:'boolean'},grid:{type:'boolean'},csv:{type:'boolean'}}})
  const bytes=readFileSync(new URL('../fpga/expected.bin',import.meta.url))
  if(values.grid){
    if(Object.keys(values).some(k=>!['csv','grid'].includes(k)))throw Error('Use --grid alone or with --csv')
    const grid=faultGrid(bytes)
    if(values.csv)process.stdout.write(faultGridCsv(grid))
    else console.log(JSON.stringify({totals:grid.totals,passingPositions:grid.cells.filter(c=>c.firstFrame!==null)},null,2))
  }else{
    const input={...FAULT_DEFAULT,repeat:values.repeat??false}
    for(const key of ['frame','offset','bit'])if(values[key]!==undefined){
      if(!/^(0|[1-9]\d*)$/.test(values[key]))throw Error('Expected an unsigned decimal integer')
      input[key]=Number(values[key])
    }
    const s=faultStudy(bytes,faultSettings(input))
    if(values.csv)process.stdout.write(faultGroupCsv(s))
    else console.log(JSON.stringify({settings:s.settings,action:s.action,first:s.first,mask:s.mask,error:s.error,
      records:s.rows.map(({source,edited,original,...r})=>({...r,before:source[input.offset],after:edited[input.offset]}))},null,2))
  }
}catch(error){console.error(error.message);process.exitCode=2}

import {parseArgs} from 'node:util'
import {readFileSync} from 'node:fs'
import {supplyCase,supplyPair,supplyCsv,supplySweep} from '../src/supply.mjs'

function main(){
  const {values:v}=parseArgs({options:{case:{type:'string'},config:{type:'string'},
    csv:{type:'boolean'},sweep:{type:'boolean'}}})
  if((v.case!==undefined)===(v.config!==undefined)||v.csv&&v.sweep)
    throw Error('Usage: node tools/supply.mjs (--case residual|safe|returnFlow|slow | --config FILE) [--csv|--sweep]')
  const input=v.config===undefined?supplyCase(v.case):JSON.parse(readFileSync(v.config,'utf8').replace(/^\uFEFF/,''))
  if(!input||typeof input!=='object'||Object.keys(input).length!==3||
    !['config','drive','supply'].every(k=>Object.hasOwn(input,k)))throw Error('Expected config, drive and supply')
  const {config,drive,supply}=input
  if(v.sweep)console.log(JSON.stringify(supplySweep(config,drive,supply),null,2))
  else{
    const pair=supplyPair(config,drive,supply)
    if(v.csv)process.stdout.write(supplyCsv(pair))
    else{
      const describe=({points,samples,...s})=>({...s,clocks:samples.length,
        minimumCurrent:points.reduce((a,b)=>b.currentNa<a.currentNa?b:a)})
      console.log(JSON.stringify({sustain:describe(pair.sustain),protect:describe(pair.protect)},null,2))
    }
  }
}
try{main()}catch(error){console.error(error.message);process.exitCode=2}

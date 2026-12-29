import {parseArgs} from 'node:util'
import {readProofBundle,checkProof,proofStimuli} from './proof-files.mjs'
import {WITNESS_LENGTHS,WITNESS_DEFAULT,witnessStudy,witnessCsv} from '../src/witness.mjs'

const {values}=parseArgs({options:{trace:{type:'string'},edge:{type:'string'},editEdge:{type:'string'},
  action:{type:'string'},csv:{type:'boolean'},all:{type:'boolean'}}})
if((values.editEdge===undefined)!==(values.action===undefined))throw Error('Specify both --editEdge and --action')
if(values.csv&&values.all||values.edge!==undefined&&(values.csv||values.all))throw Error('Select one output mode')
const {report,evidence}=readProofBundle()
checkProof(report,evidence)
const trace=values.trace??WITNESS_DEFAULT.trace
function integer(s){
  const value=Number(s)
  if(!Number.isInteger(value)||String(value)!==s)throw Error('Expected an integer edge')
  return value
}
const edge=values.edge===undefined?WITNESS_LENGTHS[trace]:integer(values.edge)
const edit=values.action===undefined?null:{action:values.action,edge:integer(values.editEdge)}
const result=witnessStudy(proofStimuli(evidence),{trace,edge,edit})
if(values.csv)process.stdout.write(witnessCsv(result))
else if(values.all)console.log(JSON.stringify(result,null,2))
else console.log(JSON.stringify({settings:result.settings,original:result.baseline[edge-1],
  current:result.current,changed:result.changed,fault:result.fault},null,2))

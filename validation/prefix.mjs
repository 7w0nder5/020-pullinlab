import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {stressPacked} from '../src/stress.mjs'
import {prefixStudy,prefixCsv} from '../src/prefix.mjs'
import {enduranceBlock} from '../src/endurance.mjs'
import {enduranceInputs} from '../tools/endurance-files.mjs'

const digest=b=>createHash('sha256').update(b).digest('hex')
const read=name=>readFileSync(new URL('../'+name,import.meta.url))
const expected='1ed0e26df7b8e7c08623aae4a5e99dc6b3518af6b2f131ef9955c722377c4532'

export function verifyPrefix(){
  const raw=read('stress/prefix.json')
  assert.equal(digest(raw),expected)
  const report=JSON.parse(raw)
  assert.equal(report.schema,1)
  for(const [path,hash] of Object.entries(report.sources))assert.equal(digest(read(path)),hash,path)
  const profiles=['main','control']
  const runs=Object.fromEntries(profiles.map(p=>[p,enduranceInputs(p)]))
  for(const p of profiles)assert.equal(report.genericSha256,JSON.parse(read('stress/'+p+'.json')).genericSha256)
  const groups=new Map()
  function block(profile,offset){
    const key=profile+'/'+offset
    if(!groups.has(key))groups.set(key,enduranceBlock(runs[profile],offset))
    return groups.get(key)
  }
  const cases=[],costs=[]
  for(const wait of [false,true])for(const differences of [false,true]){
    const plan=prefixStudy(wait,differences)
    const edges=2*plan.cost
    const binary=Buffer.alloc(edges*8)
    let i=0
    for(const profile of profiles)for(const {length,offset} of plan.choices){
      const sample=block(profile,offset)
      assert.ok(sample.matched)
      for(let j=0;j<length;j++){
        const [input,output]=stressPacked(sample.rows[j])
        const record=input|(output<<42n)|(BigInt(j===0)<<59n)
        binary.writeBigUInt64BE(record,8*i++)
      }
    }
    assert.equal(i,edges)
    const flags=[]
    if(wait)flags.push('--wait')
    if(differences)flags.push('--differences')
    cases.push({flags,csv:digest(prefixCsv(plan,block)),edges,starts:2*plan.choices.length,binary:digest(binary)})
    costs.push(plan.cost)
  }
  assert.deepEqual(cases,report.cases)
  const edges=cases.reduce((sum,r)=>sum+r.edges,0)
  const summary={edges,negativeChecks:8}
  assert.deepEqual(report.runs,{rtl:summary,generic:summary})
  return {costs,edgesPerImplementation:edges,negativeChecksPerImplementation:summary.negativeChecks}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(verifyPrefix())

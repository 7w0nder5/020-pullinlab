import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {foldFiles} from './generate.mjs'
import {foldEncode,foldTag} from './model.mjs'
import {collisions} from './search.mjs'
import {vectors} from './vectors.mjs'
import {archivedLimits} from '../guard/generate.mjs'
import {guardWire} from '../guard/audit.mjs'

const digest=b=>createHash('sha256').update(b).digest('hex')
const bytes=name=>readFileSync(new URL('../'+name,import.meta.url))

// Each zero-check support of size four has four three-error preimages.
// All other triples and quadruples are blocked by the original code.
// The decoded tag is the only request that could pass this corrupted word.
export function recount(bounds=archivedLimits()){
  const rows=bounds.map((v,i)=>[i,v,0,0,0,0,0,0,0,0])
  for(const {tag,value} of collisions()){
    for(const offset of [2,6]){
      const change=offset===2?tag:tag^foldTag(value)
      const index=offset+Number(change!==0)
      for(let source=0;source<1422;source++){
        const request=source^change
        const limit=bounds[source]^value
        if(request>=1422||limit>12000||limit<=bounds[request])continue
        rows[request][index]+=4
        rows[request][index+2]++
      }
    }
  }
  const totals=rows.reduce((s,r)=>s.map((v,k)=>v+r[k+2]),new Array(8).fill(0))
  const table='request,limit_mv,direct_3_same,direct_3_other,direct_4_same,direct_4_other,fold_3_same,fold_3_other,fold_4_same,fold_4_other\n'+rows.map(r=>r.join(',')).join('\n')+'\n'
  return {table,totals,higher:rows.filter(r=>r[7]>r[3]).length,lower:rows.filter(r=>r[7]<r[3]).length}
}
export function verifyFold(){
  const report=bytes('fold/hardware.json')
  assert.equal(digest(report),'88bcc8b336ab0c270a168cfd530dd6067fddbf459cbf29524fe2bebfef3b66b2')
  const data=JSON.parse(report)
  for(const [name,value] of Object.entries(data.sources))assert.equal(digest(bytes(name)),value,'Stale fold source '+name)
  const {out,summary}=foldFiles()
  for(const [name,value] of Object.entries(out))assert.ok(bytes('fold/'+name).equals(value),name)
  assert.deepEqual(summary.changed,[5,10])
  assert.deepEqual(data.reference,vectors())
  assert.deepEqual(data.rtl,{cycles:1086098,outputs:1085958})
  assert.deepEqual(data.generic,data.rtl)
  assert.deepEqual(data.board,{ticks:990000,bytes:8208,edges:32168,trailing:3495})
  assert.deepEqual(data.boardNetlist,data.board)
  assert.equal(data.synthesis.proofs,10)
  assert.equal(data.synthesis.cells.SB_RAM40_4K,25)
  assert.deepEqual(data.routes.map(r=>r.seed),[1,2,3])
  for(const r of data.routes){
    assert.equal(r.constraintMHz,12)
    assert.ok(r.achievedMHz>=12)
    assert.equal(r.bitstreamBytes,104090)
    assert.deepEqual(r.utilization.ICESTORM_RAM,{used:25,available:30})
    assert.deepEqual(r.utilization.ICESTORM_LC,{used:479,available:5280})
    assert.match(r.bitstreamSha256,/^[0-9a-f]{64}$/)
  }
  const edges=gunzipSync(bytes('fold/edges.gz'))
  assert.equal(digest(edges),data.edgesSha256)
  assert.equal(edges.length,data.board.edges*4)
  assert.ok(guardWire(edges).equals(out['expected.bin']))
  const weights={}
  for(let value=1;value<16384;value++){
    let n=0
    for(let word=foldEncode(0,value);word;word&=word-1)n++
    weights[n]=(weights[n]??0)+1
  }
  assert.deepEqual(JSON.parse(bytes('fold/distance.json')),{nodes:96552,weights})
  assert.equal(weights[6],105)
  assert.equal(Math.min(...Object.keys(weights).map(Number)),6)
  const {table,totals,higher,lower}=recount()
  assert.equal(digest(bytes('fold/counts.csv')),'521464c14310148bc0c659b0fc19ebdb0c52ea6c2d9d3e111d47b578f6f55f03')
  assert.equal(bytes('fold/counts.csv').toString('utf8'),table)
  assert.deepEqual(totals,[453392,1703280,113348,425820,0,1933772,0,483443])
  assert.deepEqual([higher,lower],[1050,361])
  return {...data.rtl,edges:data.board.edges,totals,higher,lower,fmax:data.routes.map(r=>r.achievedMHz)}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(verifyFold())

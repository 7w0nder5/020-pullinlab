import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {robustMaterials} from '../src/robust.mjs'
import {pulseBracket,pulseBudget,pulseLimit} from '../src/pulse.mjs'

const bytes=name=>readFileSync(new URL('../'+name,import.meta.url))
const hash=b=>createHash('sha256').update(b).digest('hex')
export function verifyPulse(){
  const raw=bytes('pulse/mechanical.gz'),grid=bytes('pulse/voltage.gz')
  assert.equal(hash(raw),'5a82da4c227d5ae56ca4f23c317f0663c63768a84b4b7784137b80e70829872c')
  assert.equal(hash(grid),'2b695cea45df88e295ea063ef2d26ec44f8cd93080d2d810384065b9004fd07a')
  const refit=JSON.parse(bytes('validation/refit.json'))
  const families=JSON.parse(gunzipSync(raw))
  const {widths,shunts,limits}=JSON.parse(gunzipSync(grid))
  assert.deepEqual(widths,[1,256,512,1024,2048,4096,8192,null])
  assert.deepEqual(shunts,[0,25,100,200])
  let tests=0,cutoffs=0,maxWidth=0
  assert.equal(families.length,18)
  for(const [j,{model,lengthUm,rows}] of families.entries()){
    assert.equal(model,j<9?'stress':'stretch')
    assert.equal(lengthUm,220+(j%9)*10)
    assert.equal(rows.length,79)
    const {fits}=robustMaterials(refit,model,lengthUm)
    for(const [k,row] of rows.entries()){
      assert.equal(row.length,10)
      for(const [i,x] of row.entries()){
        assert.deepEqual(pulseBracket(fits[i],k+1,x[0]),x)
        maxWidth=Math.max(maxWidth,x[3]-x[2])
        tests++
      }
      const energy=Math.min(...row.map(r=>r[2]))
      for(const shunt of shunts)for(const width of widths){
        const b=pulseBudget(k+1,shunt,width)
        const v=pulseLimit(energy,b)
        assert.equal(v,limits[cutoffs])
        const cap=BigInt(energy)*b.den
        assert(BigInt(v)**2n*b.n*1000000n<cap)
        assert(BigInt(v+1)**2n*b.n*1000000n>=cap)
        cutoffs++
      }
    }
  }
  assert.deepEqual([tests,cutoffs,maxWidth,limits.length],[14220,45504,2,45504])
  return {tests,cutoffs,maxWidth}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(verifyPulse())

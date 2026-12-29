import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {fileURLToPath} from 'node:url'
import {guardAddress,guardKey,guardBounds,guardEncode,guardDecode,guardLookup} from '../guard/model.mjs'
import {guardWire,verifyGuard} from '../guard/audit.mjs'
import {guardMasks} from '../guard/generate.mjs'
import {GUARD_DEFAULT,GUARD_EXAMPLES,guardSettings,guardStudy,prepareGuard,guardTriples,guardTripleCsv,guardCsv} from '../src/guard.mjs'
import {projectSetup,revisionFields,GUARD_FORMAT,ROBUST_FORMAT} from '../src/project.mjs'
import {lessonInputs,blankProject} from '../tools/lessons.mjs'
import {lessonValue} from '../src/lessons.mjs'

const bytes=name=>readFileSync(new URL('../'+name,import.meta.url))
const families=JSON.parse(gunzipSync(bytes('robust/fits.gz'))).families
const raw=bytes('guard/expected.bin')
const edges=gunzipSync(bytes('validation/guard-edges.gz'))
const {bounds,rows}=prepareGuard(families,raw)
const cli=fileURLToPath(new URL('../tools/guard.mjs',import.meta.url))
const run=(...args)=>execFileSync(process.execPath,[cli,...args],{encoding:'utf8'})

test('the ROM address covers each beam, length and travel combination exactly once',()=>{
  for(const [addr,v] of bounds.entries()){
    const {model,lengthUm,pct}=guardKey(addr)
    assert.equal(guardAddress(model,lengthUm,pct),addr)
    const f=families.find(r=>r.model===model&&r.lengthUm===lengthUm)
    assert.equal(v,Math.min(...f.values.slice(0,-1).map(row=>row[pct-1][4])))
  }
  assert.equal(bounds[935],9957)
  assert.throws(()=>guardKey(1422))
  assert.throws(()=>guardAddress('stress',225,1))
  assert.throws(()=>guardBounds(families.slice(1)))
  assert.throws(()=>guardBounds([...families,families[0]]))
})
test('all 44,082 single flips restore the complete word including overall parity',()=>{
  for(const [addr,v] of bounds.entries()){
    const word=guardEncode(addr,v)
    for(let i=0;i<31;i++){
      const r=guardDecode(word^(1<<i),addr,v)
      assert(r.proved&&r.changed===i+1&&r.limit===v&&r.status===1&&r.repaired===word)
    }
  }
})
test('all 661,230 double flips refuse even a request at zero volts',()=>{
  const masks=guardMasks().slice(32)
  assert.equal(new Set(masks).size,465)
  for(const [addr,v] of bounds.entries()){
    const word=guardEncode(addr,v)
    for(const mask of masks){
      const r=guardDecode(word^mask,addr,0)
      assert(!r.proved&&r.status===2&&r.syndrome!==0&&r.limit===0&&!r.changed)
    }
  }
})
test('wrong addresses and unused padding cannot pass the tag check',()=>{
  for(let addr=0;addr<1422;addr++)for(let i=0;i<11;i++){
    const r=guardLookup(bounds,addr,addr^(1<<i),0,1<<i)
    assert(r.status===3&&!r.proved&&r.limit===0)
  }
  assert.equal(guardLookup(bounds,0,2047,0,0).tag,2047)
})
test('range errors suppress the output and have defined precedence',()=>{
  for(const [request,mv,mask] of [[1422,0,0],[2047,12000,1],[935,12001,3],[0,16383,0]]){
    const r=guardLookup(bounds,request,0,mv,mask)
    assert(r.status===4&&!r.proved&&r.limit===0)
  }
  const r=guardDecode(guardEncode(31,12001),31,0)
  assert(r.status===5&&!r.proved&&r.limit===0)
  assert.throws(()=>guardEncode(2048,0))
  assert.throws(()=>guardDecode(2147483648,0,0))
})
test('a three-bit error can look like repaired parity and falsely raise the limit',()=>{
  const r=guardStudy(bounds,GUARD_EXAMPLES.triple)
  assert.deepEqual(r.vertices,[1,4,5])
  assert(r.overclaim&&r.changedLimit&&r.decoded.changed===31&&r.decoded.syndrome===0)
  assert.equal(r.decoded.limit,9959)
  const bad=guardStudy(bounds,GUARD_EXAMPLES.missing)
  assert.equal(bad.decoded.syndrome,31)
  assert(!bad.decoded.proved&&bad.decoded.status===2)
})
test('three-bit counts separate rejected words from accepted wrong values',()=>{
  const a=guardTriples(bounds,935,9957)
  const b=guardTriples(bounds,935,9958)
  assert.deepEqual(a.counts,[0,668,155,3584,0,88])
  assert.equal(a.counts.reduce((v,n)=>v+n,0),4495)
  assert.deepEqual([a.overclaims,a.underclaims,b.overclaims,b.underclaims],[0,520,148,0])
  assert.throws(()=>guardTriples(bounds,2047,0))
  assert.throws(()=>guardTriples(bounds,0,12001))
})
test('every archived demonstration matches a specific transmitted query and response',()=>{
  for(const s of Object.values(GUARD_EXAMPLES)){
    assert.deepEqual(s,rows[s.frame].settings)
    assert.deepEqual(rows[s.frame].decoded,guardStudy(bounds,s).decoded)
  }
  assert.equal(rows[0].start,1932)
  assert.equal(rows[511].stop,986504)
  assert.deepEqual(rows.filter(r=>r.overclaim).map(r=>r.settings.frame),[5])
})
test('framing, idle, intra-bit changes and stale or missing transitions fail wire replay',()=>{
  assert.deepEqual(guardWire(edges),raw)
  for(const offset of [0,4,48,edges.length-4]){
    const changed=Buffer.from(edges)
    changed.writeUInt32LE(changed.readUInt32LE(offset)+1,offset)
    assert.throws(()=>guardWire(changed))
  }
  assert.throws(()=>guardWire(edges.subarray(1)))
  assert.throws(()=>guardWire(Buffer.concat([edges,Buffer.alloc(4)])))
})
test('the parser validates record offsets, reserved bits, limits and byte counts',()=>{
  for(const i of [1,8,12,14,16,28,30,31,8207]){
    const b=Buffer.from(raw)
    b[i]^=1
    assert.throws(()=>prepareGuard(families,b))
  }
  assert.throws(()=>prepareGuard(families,raw.subarray(0,-1)))
})
test('the stored core, generic simulation and wire record agree',()=>{
  const r=verifyGuard()
  assert.deepEqual([r.cycles,r.outputs,r.edges],[726498,726358,32176])
})
test('settings reject partial inputs, extra fields and non-integral masks',()=>{
  for(const patch of [{extra:1},{mv:-1},{frame:512},{source:2048},{request:0.1},{flips:2**31},{flips:'3'}])
    assert.throws(()=>guardSettings({...GUARD_DEFAULT,...patch}))
  assert.throws(()=>guardSettings({frame:0}))
})
test('both CSV exports have fixed widths and match the CLI byte for byte',()=>{
  const replay=guardCsv(rows),triples=guardTripleCsv(bounds,935,9958)
  assert.equal(run('--csv'),replay)
  assert.equal(run('--case','next','--triples','--csv'),triples)
  for(const [csv,n,k] of [[replay,513,16],[triples,4496,11]]){
    const lines=csv.trim().split('\n')
    assert.equal(lines.length,n)
    assert(lines.every(row=>row.split(',').length===k))
  }
})
test('CLI distinguishes matched addresses and rejects ambiguous replays',()=>{
  assert.deepEqual(JSON.parse(run('--frame','5')),guardStudy(bounds,GUARD_EXAMPLES.triple))
  assert.equal(JSON.parse(run('--request','0')).settings.source,0)
  for(const args of [['--case','toString'],['--frame','00'],['--frame','512'],['--flips','-1'],
    ['--case','clean','--frame','0'],['--case','address','--triples'],['--mv','0','--csv']])
    assert.equal(spawnSync(process.execPath,[cli,...args]).status,2)
})
test('edited exercises report no reading for blocked limits and invalid sweeps',()=>{
  const data={robust:families}
  assert.equal(lessonValue('39D',{guard:GUARD_EXAMPLES.double},data),null)
  assert.equal(lessonValue('39F',{guard:rows[8].settings},data),null)
  assert.equal(lessonValue('39F',{guard:rows[9].settings},data),null)
})
test('project revision 34 preserves the replay cursor and the custom fault',()=>{
  const d=lessonInputs(),old=blankProject(d,'en',ROBUST_FORMAT)
  assert.deepEqual(revisionFields(GUARD_FORMAT),[...revisionFields(ROBUST_FORMAT),'guard'])
  assert.deepEqual(projectSetup(old,d.paired),old)
  assert.throws(()=>projectSetup({...old,guard:GUARD_DEFAULT},d.paired))
  const setup={...old,section:'guardLab',format:GUARD_FORMAT,guard:GUARD_EXAMPLES.triple}
  assert.deepEqual(projectSetup(setup,d.paired),setup)
  assert.throws(()=>projectSetup({...setup,guard:{...GUARD_DEFAULT,flips:-1}},d.paired))
})

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {atlasSettings,DEFAULT_ATLAS,atlasOffset,atlasId,readAtlas,compareAtlas,atlasCsv,ATLAS_HEADER,ATLAS_MAX_BYTES} from '../src/atlas.mjs'
import {populationRecord,POPULATION_SIZE,POP_WORDS} from '../src/population.mjs'
import {comparisonPair} from '../src/comparison.mjs'

const bytes=gunzipSync(readFileSync(new URL('../validation/atlas.gz',import.meta.url)),{maxOutputLength:ATLAS_MAX_BYTES})
const atlas=readAtlas(bytes)
const full=compareAtlas(atlas)
const settings=delta=>({...DEFAULT_ATLAS,...delta})
const cli=(...args)=>execFileSync(process.execPath,[fileURLToPath(new URL('../tools/atlas.mjs',import.meta.url)),...args],
  {encoding:'utf8',stdio:['ignore','pipe','pipe']})

test('all 262144 IDs round-trip in damping-major storage',()=>{
  for(let id=0;id<POPULATION_SIZE;id++){
    const k=atlasOffset(id)
    assert.equal(k,(id>>13)*8192+id%32*256+Math.floor(id/32)%256)
    assert.equal(atlasId(k),id)
  }
  for(const invalid of [-1,'0',NaN,262144,2.1])assert.throws(()=>atlasId(invalid))
})

test('atlas directory, lengths, flags, run canonicalization and boundaries are mandatory',()=>{
  for(const broken of [null,bytes.subarray(1),bytes.subarray(0,-1),bytes.subarray(0,31)])assert.throws(()=>readAtlas(broken))
  for(const [offset,value] of [[0,123],[8,1],[12,0],[12,atlas.entries+1],[ATLAS_HEADER,2],
    [ATLAS_HEADER+4,bytes.readUInt32LE(ATLAS_HEADER)],[ATLAS_HEADER+4*atlas.entries,0],[bytes.length-4,262145]]){
    const copy=Buffer.from(bytes)
    copy.writeUInt32LE(value,offset)
    assert.throws(()=>readAtlas(copy))
  }
  for(const j of [-1,85,'2',0.5])assert.throws(()=>atlas.expand(j))
  assert.throws(()=>atlas.expand(2,new Uint32Array(10)))
})

test('the compressed data preserves all 85 words for selected direct mechanical runs',()=>{
  const paths=[0,8,9,171,173,23248,83023,90991,160331,262143].map(id=>({id,words:populationRecord(id)}))
  const col=new Uint32Array(POPULATION_SIZE)
  for(let j=0;j<POP_WORDS;j++){
    assert.equal(atlas.expand(j,col),col)
    for(const {id,words} of paths)assert.equal(col[atlasOffset(id)],words[j],id+' word '+j)
  }
})

test('filters reject empty intervals, wrong units, repeated rules, extra or missing fields',()=>{
  assert.deepEqual(atlasSettings(DEFAULT_ATLAS),DEFAULT_ATLAS)
  for(const bad of [{left:3},{right:4},{delay:8},{load:8},{riseMin:1,riseMax:0},{voltageMin:84},
    {voltageMax:117},{dampingMin:-1},{dampingMax:256},{dampingMin:9,dampingMax:8},
    {voltageMin:89,voltageMax:88},{riseMax:32},{riseMin:-1},{phase:-2},{phase:32},{phase:'1'},
    {riseMin:.5},{id:1},{phase:NaN}])assert.throws(()=>atlasSettings(settings(bad)))
  assert.throws(()=>atlasSettings({}))
})

test('paired outcomes exhaust each cell, counting both directions before subtraction',()=>{
  assert.equal(full.cells.length,16)
  assert.equal(new Set(full.cells.map(b=>b.load+'/'+b.delay)).size,16)
  for(const bin of full.cells){
    assert.equal(bin.total,8388608)
    assert.equal(bin.paths,262144)
    assert.equal(bin.both+bin.neither+bin.leftOnly+bin.rightOnly,bin.total)
    assert.ok(bin.mixedPaths<=Math.min(bin.leftPaths,bin.rightPaths))
  }
  assert.deepEqual(full.selected,{delay:32,load:16,paths:262144,total:8388608,both:3845632,neither:4412557,
    leftOnly:70705,rightOnly:59714,leftPaths:12233,rightPaths:8965,mixedPaths:0,
    firstLeft:{id:8,phase:0},firstRight:{id:23248,phase:14}})
  assert.deepEqual([full.cells[0].leftOnly,full.cells[0].rightOnly],[2161581,0])
  assert.deepEqual([full.cells[15].leftOnly,full.cells[15].rightOnly],[546,314533])
})

test('every directional witness from all 16 cells replays on the actual mechanical path',()=>{
  const cache=new Map()
  for(const {delay,load,firstLeft,firstRight} of full.cells){
    for(const [caseName,w] of [['leftOnly',firstLeft],['rightOnly',firstRight]]){
      if(!w)continue
      if(!cache.has(w.id))cache.set(w.id,populationRecord(w.id))
      const pair=comparisonPair(cache.get(w.id),{...w,left:1,right:3,delay,load})
      assert.equal(pair.phases[w.phase],caseName)
    }
  }
})

test('the net direction switches between the 3.00 and 3.25 cycle bins',()=>{
  assert.deepEqual([0,12,13,31].map(i=>[full.rise[i].leftOnly,full.rise[i].rightOnly]),
    [[7103,0],[1768,1603],[1650,1757],[968,3395]])
  for(const [i,bin] of full.rise.entries())assert.equal(bin.leftOnly>bin.rightOnly,i<=12)
})

test('every strata partition sums to the selected comparison including clipped damping bins',()=>{
  const filtered=compareAtlas(atlas,settings({riseMin:4,riseMax:10,voltageMin:91,voltageMax:115,
    dampingMin:5,dampingMax:34,delay:16,load:4}))
  assert.equal(filtered.selected.paths,7*25*30)
  assert.equal(filtered.damping[0].paths,7*25*3)
  assert.equal(filtered.damping[4].paths,7*25*3)
  for(const run of [full,filtered])for(const axis of [run.rise,run.voltage,run.damping]){
    for(const field of ['paths','total','both','neither','leftOnly','rightOnly','leftPaths','rightPaths','mixedPaths'])
      assert.equal(axis.reduce((sum,b)=>sum+b[field],0),run.selected[field])
  }
})

test('swapping A and B swaps directional counts and earliest witnesses',()=>{
  const reversed=compareAtlas(atlas,settings({left:3,right:1}))
  for(const [i,bin] of reversed.cells.entries()){
    const forward=full.cells[i]
    assert.deepEqual([bin.both,bin.neither,bin.leftOnly,bin.rightOnly,bin.firstLeft,bin.firstRight],
      [forward.both,forward.neither,forward.rightOnly,forward.leftOnly,forward.firstRight,forward.firstLeft])
  }
})

test('each selected phase agrees with a direct clock replay including the sign bit',()=>{
  const id=23248,record=populationRecord(id)
  for(const phase of [0,14,31]){
    const result=compareAtlas(atlas,settings({riseMin:2,riseMax:2,voltageMin:101,voltageMax:101,
      dampingMin:214,dampingMax:214,phase}))
    for(const bin of result.cells){
      assert.equal(bin.total,1)
      const pair=comparisonPair(record,{id,phase,left:1,right:3,delay:bin.delay,load:bin.load})
      assert.equal(bin[pair.phases[phase]],1)
      for(const w of [bin.firstLeft,bin.firstRight])if(w)assert.deepEqual(w,{id,phase})
    }
  }
})

test('a path can count in both directions if the two masks cross within it',()=>{
  const artificial={expand(j,col){
    col.fill(0)
    col[0]=j<53?0x80000000:1
    return col
  }}
  const bin=compareAtlas(artificial,settings({riseMax:0,dampingMax:0,voltageMax:85})).selected
  assert.equal(bin.mixedPaths,1)
  assert.deepEqual(bin.firstLeft,{id:0,phase:31})
  assert.deepEqual(bin.firstRight,{id:0,phase:0})
  assert.equal(bin.neither,30)
})

test('CSV and CLI retain filters, grid order, empty witnesses and clipping at both ends',()=>{
  assert.equal(cli('--csv'),atlasCsv(full))
  const lines=atlasCsv(full).trimEnd().split('\r\n')
  assert.equal(lines.length,1+16+32*3)
  assert.ok(lines.every(line=>line.split(',').length===lines[0].split(',').length))
  assert.ok(lines[1].endsWith(',9,0,,'))
  const clipped=cli('--dampingMin','7','--dampingMax','8','--csv')
  assert.match(clipped,/,damping,7,7,/)
  assert.match(clipped,/,damping,8,8,/)
  assert.throws(()=>cli('--phase','01'))
  assert.throws(()=>cli('--phase','32'))
})


import {createHash} from 'node:crypto'
import {endianness} from 'node:os'
import {parseArgs} from 'node:util'
import {resolve} from 'node:path'
import {readFileSync,writeFileSync} from 'node:fs'
import {gzipSync,gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {POPULATION_SIZE,POP_WORDS} from '../src/population.mjs'
import {atlasId,readAtlas,ATLAS_HEADER} from '../src/atlas.mjs'

const {values:{source,out}}=parseArgs({options:{source:{type:'string'},out:{type:'string'}}})
if(!source||!out)throw Error('Use --source BLOCK_DIRECTORY --out FILE')
if(endianness()!=='LE')throw Error('Block ingestion requires a little-endian host')
const digest=b=>createHash('sha256').update(b).digest('hex')
const json=path=>JSON.parse(readFileSync(path))
const {size,total,words,sourceSha256,format,resolution}=json(resolve(source,'schema.json'))
assert.ok(['PullInLab/population/1','PullInLab/population-reference/1'].includes(format))
assert.deepEqual([size,total,words],[256,1024,POP_WORDS])
for(const [path,hash] of Object.entries(sourceSha256))assert.equal(digest(readFileSync(path)),hash,path)
const raw=Buffer.alloc(POPULATION_SIZE*POP_WORDS*4)
for(let i=0;i<total;i++){
  const path=resolve(source,String(i).padStart(4,'0'))
  const info=json(path+'.json')
  const length=size*words*4
  const block=gunzipSync(readFileSync(path+'.bin.gz'),{maxOutputLength:length})
  assert.equal(block.length,length)
  assert.equal(info.first,i*size)
  assert.equal(digest(block),info.sha256)
  block.copy(raw,i*length)
}
const records=new Uint32Array(raw.buffer,raw.byteOffset,raw.length/4)
const origins=Uint32Array.from({length:POPULATION_SIZE},(_,k)=>atlasId(k)*POP_WORDS)
const header=Buffer.alloc(ATLAS_HEADER)
header.write('PL20MAP1')
const masks=[],sizes=[]
for(let col=0;col<POP_WORDS;col++){
  let previous=-1
  for(let k=0;k<POPULATION_SIZE;k++){
    const v=records[origins[k]+col]
    if(previous===v)sizes[sizes.length-1]++
    else{masks.push(v);sizes.push(1);previous=v}
  }
  header.writeUInt32LE(masks.length,8+(col+1)*4)
}
const bytes=Buffer.concat([header,...[masks,sizes].map(a=>Buffer.from(Uint32Array.from(a).buffer))])
const archive=gzipSync(bytes,{level:9})
const atlas=readAtlas(gunzipSync(archive))
const column=new Uint32Array(POPULATION_SIZE)
for(let col=0;col<POP_WORDS;col++){
  atlas.expand(col,column)
  for(let k=0;k<POPULATION_SIZE;k++){
    if(column[k]!==records[origins[k]+col])throw Error('Column round-trip failed at '+col+', '+k)
  }
}
writeFileSync(out,archive,{flag:'wx'})
console.log(JSON.stringify({format,resolution,rawBytes:raw.length,sha256:digest(raw),
  entries:atlas.entries,packedBytes:bytes.length,gzipBytes:archive.length,archiveSha256:digest(archive)}))


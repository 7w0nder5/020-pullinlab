import {existsSync,mkdirSync,writeFileSync,readFileSync,renameSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {gzipSync,gunzipSync} from 'node:zlib'
import {parseArgs} from 'node:util'
import {createHash} from 'node:crypto'
import {endianness} from 'node:os'
import assert from 'node:assert/strict'
import {POPULATION_SIZE,POP_WORDS,populationRecord,populationCase,populationScores} from '../src/population.mjs'

const {values}=parseArgs({options:{resolution:{type:'string',default:'1024'},id:{type:'string'},
  out:{type:'string'},start:{type:'string',default:'0'},count:{type:'string'},check:{type:'boolean'}}})
function integer(value,min,max){
  const n=Number(value)
  if(!Number.isSafeInteger(n)||String(n)!==value||n<min||n>max)throw new RangeError('Invalid integer '+value)
  return n
}
const resolution=integer(values.resolution,1024,2048)
if(![1024,2048].includes(resolution))throw Error('Use --resolution 1024 or 2048')
if(values.id!==undefined){
  if(values.out||values.start!=='0'||values.count||values.check)throw Error('Choose one record or a batch')
  const id=integer(values.id,0,POPULATION_SIZE-1)
  const record=populationRecord(id,resolution)
  console.log(JSON.stringify({id,resolution,...populationCase(id),record:[...record],
    reference:populationScores(record,0,32,16)}))
}else{
  if(!values.out)throw Error('Use --id NUMBER or --out DIRECTORY [--start BLOCK --count BLOCKS --check]')
  if(endianness()!=='LE')throw Error('Raw population records require little-endian storage')
  const size=256,total=POPULATION_SIZE/size
  const start=integer(values.start,0,total-1)
  const count=values.count===undefined?total-start:integer(values.count,1,total-start)
  const root=fileURLToPath(new URL('../',import.meta.url))
  const dir=resolve(values.out)
  const sha=b=>createHash('sha256').update(b).digest('hex')
  const files=['src/lab.mjs','src/readout.mjs','src/paired.mjs','src/design.mjs','src/noise.mjs',
    'src/cutoff.mjs','src/discharge.mjs','src/population.mjs','tools/population.mjs']
  const sourceSha256=Object.fromEntries(files.map(name=>[name,sha(readFileSync(resolve(root,name)))]))
  const schema={format:'PullInLab/population/1',resolution,size,total,words:POP_WORDS,sourceSha256}
  const index=resolve(dir,'schema.json')
  if(existsSync(index)||values.check)assert.deepEqual(JSON.parse(readFileSync(index)),schema)
  else{
    mkdirSync(dir,{recursive:true})
    writeFileSync(index,JSON.stringify(schema,null,2)+'\n',{flag:'wx'})
  }
  const started=performance.now()
  let computed=0
  for(let block=start;block<start+count;block++){
    const stem=resolve(dir,String(block).padStart(4,'0'))
    const binary=stem+'.bin.gz',meta=stem+'.json'
    const first=block*size
    if(existsSync(meta)||values.check){
      const saved=JSON.parse(readFileSync(meta))
      const raw=gunzipSync(readFileSync(binary),{maxOutputLength:size*POP_WORDS*4})
      assert.equal(raw.length,size*POP_WORDS*4)
      assert.equal(saved.first,first)
      assert.equal(saved.sha256,sha(raw))
      if(!values.check)continue
    }
    const before=new Date().toISOString(),begin=performance.now()
    const records=new Uint32Array(size*POP_WORDS)
    for(let i=0;i<size;i++)records.set(populationRecord(first+i,resolution),i*POP_WORDS)
    const raw=Buffer.from(records.buffer)
    const info={first,sha256:sha(raw),before,after:new Date().toISOString(),ms:performance.now()-begin,node:process.version}
    if(values.check)assert.equal(info.sha256,JSON.parse(readFileSync(meta)).sha256)
    else{
      // The metadata is the completion marker. Interrupted blocks are rebuilt.
      const temp=stem+'.'+process.pid+'.part'
      writeFileSync(temp,gzipSync(raw,{level:9}),{flag:'wx'})
      renameSync(temp,binary)
      writeFileSync(temp,JSON.stringify(info)+'\n',{flag:'wx'})
      renameSync(temp,meta)
    }
    computed++
    if(computed===1||computed%32===0)console.log(JSON.stringify({block,...info}))
  }
  console.log(JSON.stringify({dir,resolution,computed,checked:count,elapsedMs:performance.now()-started}))
}


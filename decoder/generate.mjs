import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {decoderTable,decoderAudit,decoderStream,DECODER_LIMITS} from '../src/decoder.mjs'

const digest=b=>createHash('sha256').update(b).digest('hex')
export function decoderFiles(){
  const t=decoderTable(),{rows,accepted,tailCount,widest,extra,falsePairs}=decoderAudit(t)
  assert.deepEqual([accepted,tailCount,widest,falsePairs.length],[3636,6,322,14])
  const packed=entries=>entries.map(([[lo,hi]])=>lo*2048+hi)
  function hex(values,depth,digits){
    assert.ok(values.length<=depth)
    return Buffer.from(Array.from({length:depth},(_,i)=>(values[i]??0).toString(16).padStart(digits,'0')).join('\n')+'\n')
  }
  const out={
    'short.hex':hex(packed(t.first),512,6),
    'long.hex':hex(packed(t.second),1024,6),
    'floor.hex':hex(t.word,2048,4),
    'expected.bin':Buffer.from(decoderStream(rows))
  }
  const [a,b,c,d]=DECODER_LIMITS
  const rectangle=(b-a+1)*(d-c+1)
  const summary={schema:1,limits:DECODER_LIMITS,cuts:t.cuts.length,rectangle,
    accepted,tailCount,widest,extra,falsePairs,header:out['expected.bin'].toString('ascii',0,8),
    files:Object.fromEntries(Object.entries(out).map(([k,v])=>[k,digest(v)]))}
  out['generation.json']=Buffer.from(JSON.stringify(summary,null,2)+'\n')
  return {out,summary}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2)
  if(args.length!==1||!['--check','--write'].includes(args[0]))throw Error('Use --check or --write')
  const {out,summary}=decoderFiles()
  for(const [name,b] of Object.entries(out)){
    const path=new URL(name,import.meta.url)
    if(args[0]==='--write')writeFileSync(path,b)
    else assert.ok(b.equals(readFileSync(path)),name+' changed')
  }
  console.log(JSON.stringify(summary))
}

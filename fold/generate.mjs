import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {archivedLimits,guardReplay} from '../guard/generate.mjs'
import {foldEncode,foldLookup,FOLD_COLUMNS} from './model.mjs'
import {solveFold} from './search.mjs'

const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const read=name=>readFileSync(new URL('../'+name,import.meta.url))
const hex=words=>Buffer.from(words.map(x=>x.toString(16).padStart(8,'0')).join('\n')+'\n')
function wireMap(){
  const lines=[]
  for(let k=0;k<11;k++){
    const taps=FOLD_COLUMNS.flatMap((m,i)=>m&(1<<k)?['value['+i+']']:[])
    lines.push('  assign mix['+k+']='+taps.join('^')+';')
  }
  return lines.join('\n')
}
// Both builds use identical clocking, memory width, serializer and stimulus.
// Keep the original module names and compile each build in its own directory.
function derived(name,from,to){
  const s=read('guard/'+name).toString('utf8').replaceAll('\r\n','\n')
  assert.equal(s.split(from).length,2,'Unexpected source layout '+name)
  return Buffer.from(s.replace(from,to))
}
export function foldFiles(){
  const wiring=solveFold()
  assert.deepEqual(wiring.fifteen.columns,FOLD_COLUMNS)
  const bounds=archivedLimits()
  const words=Array.from({length:2048},(_,i)=>i<1422?foldEncode(i,bounds[i]):foldEncode(2047,0))
  const rows=guardReplay(bounds)
  const original=read('guard/expected.bin')
  const expected=Buffer.from(original)
  expected.write('PL20G002',0,'ascii')
  const changed=[],counts=[0,0,0,0,0,0]
  for(const [id,{request,source,mv,flips}] of rows.entries()){
    const {status,syndrome,odd,limit,proved}=foldLookup(bounds,request,source,mv,flips)
    const p=16*(id+1)
    assert.deepEqual([0,2,4,6].map(k=>original.readUInt16BE(p+k)),[id,request,source,mv])
    assert.equal(original.readUInt32BE(p+8),flips)
    assert.ok(!proved||mv<=bounds[request])
    counts[status]++
    expected.writeUInt16BE(limit,p+12)
    expected.writeUInt16BE((syndrome<<5)|(odd<<4)|(status<<1)|Number(proved),p+14)
    if(!expected.subarray(p+12,p+16).equals(original.subarray(p+12,p+16)))changed.push(id)
  }
  const mix=wireMap()
  const out={
    'bounds.hex':hex(words),'expected.bin':expected,
    'wiring.json':Buffer.from(JSON.stringify(wiring,null,2)+'\n'),
    'fold.sv':derived('guard.sv','  wire [10:0] tag=payload[24:14];',
      '  wire [10:0] mix;\n'+mix+'\n  wire [10:0] tag=payload[24:14]^mix;'),
    'board.sv':derived('board.sv','504c323047303031','504c323047303032'),
    'properties.sv':derived('properties.sv','  wire [24:0] payload={tag,value};',
      '  wire [10:0] mix;\n'+mix+'\n  wire [24:0] payload={tag^mix,value};')
  }
  const summary={schema:1,header:'PL20G002',records:rows.length,counts,changed,
    files:Object.fromEntries(Object.entries(out).map(([k,v])=>[k,hash(v)]))}
  out['generation.json']=Buffer.from(JSON.stringify(summary,null,2)+'\n')
  return {out,summary}
}



if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2)
  if(args.length!==1||!['--check','--write'].includes(args[0]))throw Error('Use --check or --write')
  const {out,summary}=foldFiles()
  for(const [name,bytes] of Object.entries(out)){
    const path=new URL(name,import.meta.url)
    if(args[0]==='--write')writeFileSync(path,bytes)
    else assert.ok(bytes.equals(readFileSync(path)),name+' changed')
  }
  console.log(JSON.stringify(summary))
}

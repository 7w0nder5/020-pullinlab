import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {tubeInputs} from '../tools/tube-files.mjs'
import {prepareDiagnosis,diagnosisBridges,diagnosisBits} from '../src/diagnosis.mjs'

const digest=b=>createHash('sha256').update(b).digest('hex')
const bytes=path=>readFileSync(new URL('../'+path,import.meta.url))

// Each omission j generates all substitutions at all other positions i
// that leave a compatible path. Record range differences instead of
// trying 8192 replacement codes in the inner loop.
export function substitutionMap(rows){
  const n=rows.length
  const delta=Array.from({length:n},()=>new Int16Array(8193))
  for(let j=0;j<n;j++){
    const {codes,firstConflict}=diagnosisBridges(rows,j)
    assert.equal(firstConflict,null)
    for(let i=0;i<n;i++)if(i!==j)for(const [a,b] of codes[i]){
      delta[i][a]++
      delta[i][b+1]--
    }
  }
  const {codes,firstConflict}=diagnosisBridges(rows)
  assert.equal(firstConflict,null)
  const counts=Buffer.alloc(n*8192*2)
  const allCodes=[0,0,0]
  for(const {id:i,code} of rows){
    const clean=new Uint8Array(8192)
    for(const [a,b] of codes[i])clean.fill(1,a,b+1)
    assert.equal(clean[code],1)
    let active=1
    for(let k=0;k<8192;k++){
      active+=delta[i][k]
      if(active<1||active>n||clean[k]&&active!==n)throw Error('Invalid correction count')
      if(k!==code)allCodes[clean[k]?0:active===1?1:2]++
      if(!clean[k])counts.writeUInt16LE(active,2*(8192*i+k))
    }
  }
  return {counts,allCodes}
}

export function diagnosisSweep(rows,visit){
  const {counts,allCodes}=substitutionMap(rows)
  const bits=[0,0,0,0]
  const mask=Buffer.alloc(rows.length*2)
  const hash=createHash('sha256')
  let maxDetectedWays=0
  for(const {id,code:original} of rows)for(let b=0;b<13;b++){
    const code=original^(1<<b)
    const {firstConflict,codes}=diagnosisBridges(rows,id,rows[id].support(code))
    let ways=0,positions=0,locations=0
    for(let j=0;j<rows.length;j++){
      const options=codes[j]
      if(options.length)locations++
      let allowed=options.length?diagnosisBits(id===j?code:rows[j].code,options):0
      if(j===id&&!(allowed&(1<<b)))throw Error('Lost true correction')
      mask.writeUInt16LE(allowed,j*2)
      if(allowed)positions++
      while(allowed){
        allowed&=allowed-1
        ways++
      }
    }
    assert.equal(counts.readUInt16LE(2*(8192*id+code)),firstConflict===null?0:locations)
    hash.update(mask)
    const kind=firstConflict===null?0:positions>1?1:ways>1?2:3
    bits[kind]++
    if(kind)maxDetectedWays=Math.max(maxDetectedWays,ways)
    if(visit)visit({id,original,code,bit:b,kind,firstConflict,locations,positions,ways})
  }
  return {allCodes,bits,maxDetectedWays,countSha256:digest(counts),flipSha256:hash.digest('hex')}
}
export function verifyDiagnosis(write=false){
  const proof=JSON.parse(bytes('diagnosis/reference.json'))
  assert.equal(proof.schema,1)
  for(const [path,hash] of Object.entries(proof.sources))assert.equal(digest(bytes(path)),hash,path)
  const data=prepareDiagnosis(tubeInputs().orders)
  const grid=Buffer.alloc(2*384*13)
  let index=0
  for(const order of ['AB','BA']){
    const result=diagnosisSweep(data[order],entry=>{grid[index++]=entry.kind})
    assert.deepEqual(result,proof.orders[order])
  }
  assert.equal(index,grid.length)
  if(write)writeFileSync(new URL('map.bin',import.meta.url),grid)
  else assert.deepEqual(grid,bytes('diagnosis/map.bin'))
  return proof.orders
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2)
  if(args.length&&!(args.length===1&&args[0]==='--write'))throw Error('Use --write or no flags')
  console.log(verifyDiagnosis(args.length===1))
}

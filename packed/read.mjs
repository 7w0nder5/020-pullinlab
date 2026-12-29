import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'

const bytes=file=>readFileSync(new URL(file,import.meta.url))
function image(file,n,k){
  const lines=bytes(file).toString('ascii').trim().split(/\r?\n/)
  assert.equal(lines.length,n)
  return lines.map(s=>{
    assert(s.length===k&&/^[0-9a-f]+$/.test(s))
    return parseInt(s,16)
  })
}
export function readPacked(){
  const blocks=image('blocks.hex',1024,9).map(n=>({
    base:Math.floor(n/2097152),bias:(n>>>15)&63,depth:(n>>>12)&7,offset:n&4095
  }))
  const stats=JSON.parse(bytes('generation.json')).stats
  const words=image('stream.hex',4096,4)
  assert(words.slice(stats.packed).every(n=>n===0))
  words.length=stats.packed
  for(const b of blocks)assert(b.depth<=6&&b.offset+4*b.depth<=words.length)
  return {blocks,words,stats}
}

export function packedEdges(){
  const raw=gunzipSync(bytes('edges.gz'))
  assert.equal(raw.length%4,0)
  return Array.from({length:raw.length/4},(_,i)=>raw.readUInt32LE(i*4))
}

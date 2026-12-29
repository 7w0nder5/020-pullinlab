import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {gzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const path=name=>new URL('../'+name,import.meta.url)
const text=name=>readFileSync(path(name),'utf8')
const digest=name=>createHash('sha256').update(readFileSync(path(name))).digest('hex')
export function archiveStress(profile){
  if(!['main','control'].includes(profile))throw Error('Select a profile')
  const root=profile==='control'?'out/endurance/control-5h/':'out/endurance/main-9h/'
  for(const name of ['run.lock','failure'])assert.ok(!existsSync(path(root+name)),name)
  const build=JSON.parse(text('out/endurance/build.json').replace(/^\uFEFF/,''))
  assert.equal(build.source,'endurance/controller_endurance.cpp')
  assert.equal(build.executable,'endurance/controller_endurance.exe')
  assert.equal(digest(build.source),build.sourceSha256)
  assert.equal(digest(build.executable),build.executableSha256)
  delete build.compilerPath
  const raw=text(root+'minutes.jsonl'),last=JSON.parse(raw.trimEnd().split('\n').at(-1))
  assert.equal(last.profile,profile)
  assert.equal(last.event,'complete')
  assert.equal(last.sourceSha256,build.sourceSha256)
  assert.deepEqual(JSON.parse(text(root+'resume.stdout.log')),last)
  assert.equal(text(root+'resume.stderr.log').trim(),'')
  const evidence={build,raw,checkpoint:text(root+'checkpoint.txt'),
    selftest:text('out/endurance/selftest-phase-a/selftest.json'),
    mutation:text('out/endurance/selftest-phase-a/mutation/failure.json')}
  assert.equal(JSON.parse(evidence.mutation).sourceSha256,build.sourceSha256)
  return Buffer.from(JSON.stringify(evidence))
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2)
  if(args.length!==2||args[1]!=='--write')throw Error('Use control or main and --write')
  const bytes=archiveStress(args[0])
  writeFileSync(new URL(args[0]+'.gz',import.meta.url),gzipSync(bytes,{level:9}))
  console.log(args[0],createHash('sha256').update(bytes).digest('hex'))
}

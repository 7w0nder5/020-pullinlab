import {readdirSync,readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {sep} from 'node:path'
import assert from 'node:assert/strict'

const root=new URL('../',import.meta.url)
const disk=readdirSync(new URL('tests/',root),{recursive:true})
  .filter(name=>name.endsWith('.test.mjs')).map(name=>'tests/'+name.split(sep).join('/')).sort()
const listed=readFileSync(new URL('tools/distribution.txt',root),'utf8').split(/\r?\n/)
  .filter(path=>path.startsWith('tests/')&&path.endsWith('.test.mjs')).sort()
assert.ok(disk.length>0)
assert.deepEqual(disk,listed,'Test files must match the offline package')
const result=spawnSync(process.execPath,['--test',...process.argv.slice(2),...listed],
  {cwd:fileURLToPath(root),stdio:'inherit'})
if(result.error)throw result.error
process.exitCode=result.status??1

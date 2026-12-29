import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'

const root=fileURLToPath(new URL('../',import.meta.url))
const flags=process.argv.slice(2)
if(flags.length>1 || (flags.length && flags[0]!=='--package'))
  throw Error('Usage: node tools/check.mjs [--package]')
const python=process.platform==='win32'?'python':'python3'
const run=(program,...args)=>execFileSync(program,args,{cwd:root,stdio:'inherit'})
const node=(...args)=>run(process.execPath,...args)

node('tools/build.mjs','--check')
const recomputed=execFileSync(process.execPath,['tools/study.mjs'],{cwd:root})
assert.deepEqual(JSON.parse(recomputed),JSON.parse(readFileSync(new URL('../validation/study.json',import.meta.url))))
node('tools/phases.mjs','--check')
node('tools/paired.mjs','--check')
node('tools/design.mjs','--check')
node('tools/noise.mjs','--check')
node('tools/cutoff.mjs','--check')
node('tools/discharge.mjs','--check')
node('tools/refit.mjs','--check')
node('tools/lessons.mjs','--check')
node('validation/witness-edits.mjs','--offline')
node('fpga/generate.mjs','--check','fpga')
node('validation/audit.mjs')
node('tools/run-tests.mjs')
if(flags.includes('--package')){
  run(python,'-B','-X','utf8','-c',`
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess
import sys
with TemporaryDirectory(prefix='pullinlab-local-') as directory:
    subprocess.run([sys.executable,'-B','-X','utf8','tools/package.py',directory],check=True)
    archive,=Path(directory).glob('*.zip')
    subprocess.run([sys.executable,'-B','-X','utf8','tools/verify_package.py',str(archive)],check=True)
`)
}
console.log('PullInLab checks passed')

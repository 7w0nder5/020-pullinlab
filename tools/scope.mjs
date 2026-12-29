import {readFileSync,realpathSync} from 'node:fs'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {resolve,extname,relative,isAbsolute,sep} from 'node:path'
import {createHash} from 'node:crypto'

// Compare only files in each project's own distribution manifest. Ignore
// built pages, data and binaries. Lines include nonblank comments.
const digest=b=>createHash('sha256').update(b).digest('hex')
export function scopeGroup(path){
  const ext=extname(path)
  if(ext==='.md')return 'manual'
  if(['.sv','.ys','.v','.sby','.pcf'].includes(ext))return 'logic'
  if(!['.mjs','.js','.py','.cpp','.hpp','.ps1','.c','.css'].includes(ext)&&path!=='web/index.html')
    return null
  if(path.startsWith('tests/'))return 'tests'
  if(path.startsWith('web/'))return 'interface'
  if(path.startsWith('src/'))return 'model'
  return 'tools'
}
export function sourceScope(root){
  const base=realpathSync(root)
  function read(path){
    if(!path||path.includes('\\')||path.includes(':')||path.split('/').some(x=>!x||x==='.'||x==='..'))
      throw Error('Invalid manifest path')
    const abs=realpathSync(resolve(base,path))
    const rel=relative(base,abs)
    if(isAbsolute(rel)||rel==='..'||rel.startsWith('..'+sep))throw Error('Outside root')
    return readFileSync(abs,'utf8').replaceAll('\r\n','\n')
  }
  const manifest=read('tools/distribution.txt')
  const paths=manifest.split('\n').map(s=>s.trim()).filter(s=>s&&!s.startsWith('#'))
  if(new Set(paths).size!==paths.length)throw Error('Duplicate manifest row')
  const {name,version}=JSON.parse(read('package.json'))
  const stats={},hashes=[]
  const increment=(k,lines,bytes)=>{
    const group=stats[k]??={files:0,nonblank:0,bytes:0}
    group.files++;group.nonblank+=lines;group.bytes+=bytes
  }
  for(const p of paths.sort()){
    const k=scopeGroup(p)
    if(!k)continue
    const data=read(p),n=data.split('\n').filter(s=>s.trim()).length,size=Buffer.byteLength(data)
    increment(k,n,size)
    if(k!=='manual'){
      increment('source',n,size)
      hashes.push(digest(data)+'  '+p+'\n')
    }
  }
  return {name,version,listed:paths.length,manifestSha256:digest(manifest),
    sourcesSha256:digest(hashes.join('')),stats}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const args=process.argv.slice(2)
  console.log(JSON.stringify((args.length?args:[fileURLToPath(new URL('../',import.meta.url))])
    .map(sourceScope),null,2))
}

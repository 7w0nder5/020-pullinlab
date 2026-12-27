import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { DEFAULTS, STOP, PERIODS } from '../src/lab.mjs'
const root=fileURLToPath(new URL('../',import.meta.url))
const text=path=>readFileSync(resolve(root,path),'utf8').replaceAll('\r\n','\n')
const study=JSON.parse(text('validation/study.json'))
if (JSON.stringify(study.defaults)!==JSON.stringify(DEFAULTS) || study.stopFraction!==STOP ||
    study.cycles!==PERIODS || study.rows.length!==186) throw Error('Regenerate validation/study.json')
const pieces={
  STYLE:text('web/style.css'),
  CORE:"'use strict'\n"+text('src/lab.mjs').replace(/^export /gm,''),
  STUDY:'const STUDY = '+JSON.stringify(study).replaceAll('<','\\u003c'),
  DEVICE:text('web/plate.js'), PLOT:text('web/plot.js'), APP:text('web/app.js'),
  SESSION:text('web/session.js')
}
let html=text('web/index.html')
for(const [key,body] of Object.entries(pieces)){
  const tag='/*'+key+'*/'
  if (html.split(tag).length!==2 || /<\/(?:script|style)>/i.test(body)) throw Error(key)
  html=html.replace(tag,()=>body)
}
const output=resolve(root,'docs/index.html')
if(process.argv.includes('--check')){
  if(text('docs/index.html')!==html) throw Error('Run node tools/build.mjs')
}else{
  mkdirSync(resolve(root,'docs'),{recursive:true})
  writeFileSync(output,html)
}
console.log('PullInLab · docs/index.html · '+Buffer.byteLength(html)+' bytes')

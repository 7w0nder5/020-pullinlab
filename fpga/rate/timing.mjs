// The standalone timing view uses only the checked-in replay stream.
import {readFileSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {replay} from './deadlines.mjs'

export function buildTiming(){
  const template=readFileSync(new URL('./view.html',import.meta.url),'utf8')
  const data=JSON.stringify(replay())
  return template.replace('/*REPLAY*/null',()=>data)
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url)
  writeFileSync(new URL('../../docs/rate.html',import.meta.url),buildTiming())

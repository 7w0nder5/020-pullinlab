import {readFileSync,statSync} from 'node:fs'
import {parseArgs} from 'node:util'
import {bookParse,bookVerify,bookStats,bookCsv,BOOK_BYTES} from '../src/notebook.mjs'
import {STUDY_ROUTES,routeProgress} from '../src/routes.mjs'
import {lessonInputs} from './lessons.mjs'

const usage='node tools/notebook.mjs FILE [--routes | --csv | --project ID]'
if(process.argv.length===3&&process.argv[2]==='--help'){
  console.log(usage)
  console.log('Recompute all saved readings before printing progress, routes, a CSV table or a single project.')
}else try{
  const {values:v,positionals}=parseArgs({allowPositionals:true,options:{routes:{type:'boolean'},csv:{type:'boolean'},project:{type:'string'}}})
  if(positionals.length!==1||Object.keys(v).length>1)
    throw Error('Use '+usage)
  const path=positionals[0]
  if(statSync(path).size>BOOK_BYTES)throw Error('Notebook size limit')
  const rows=bookParse(readFileSync(path,'utf8')),data=lessonInputs()
  const checked=rows.map(r=>bookVerify(r,data))
  if(v.routes)console.log(JSON.stringify(STUDY_ROUTES.map(route=>({title:route.title,...routeProgress(route,checked)})),null,2))
  else if(v.csv)process.stdout.write(bookCsv(checked))
  else if(v.project!==undefined){
    const match=checked.find(r=>r.id===v.project)
    if(!match)throw Error('No saved reading for '+v.project)
    console.log(JSON.stringify(match.project,null,2))
  }else console.log(JSON.stringify(bookStats(checked),null,2))
}catch(error){console.error(error.message);process.exitCode=2}

import {LESSONS,lessonById,lessonValue} from './lessons.mjs'
import {CURRENT_FORMAT,projectSetup} from './project.mjs'

export const BOOK_FORMAT='PullInLab-notebook/1'
export const BOOK_BYTES=8*1024*1024
export const BOOK_FILTERS=Object.freeze(['all','different','matched','blank','missing'])
function bookFields(input,names){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==names.length||
    !names.every(k=>Object.hasOwn(input,k)))throw new TypeError('Invalid notebook fields')
}
export function bookMatch(id,guess,reading){
  const {places}=lessonById(id)
  if(guess!==null&&!Number.isFinite(guess))throw Error('Invalid estimate')
  if(reading!==null&&!Number.isFinite(reading))throw Error('Invalid reading')
  if(reading===null)return 'missing'
  if(guess===null)return 'blank'
  return Number(guess.toFixed(places))===reading?'matched':'different'
}
export function bookEntry(project,guess,reading){
  const id=project.lesson
  const outcome=bookMatch(id,guess,reading)
  if(project.format!==CURRENT_FORMAT)throw Error('Unsupported notebook project revision')
  return {id,guess,reading,outcome,project:structuredClone(project)}
}
export function bookRecord(rows,entry){
  return [entry,...rows.filter(r=>r.id!==entry.id)]
}
export function bookStats(rows){
  const total=LESSONS.length,seen=new Set()
  const count={all:rows.length,different:0,matched:0,blank:0,missing:0}
  for(const r of rows){
    if(seen.has(r.id)||r.outcome!==bookMatch(r.id,r.guess,r.reading))throw Error('Invalid notebook result')
    count[r.outcome]++
    seen.add(r.id)
  }
  const next=LESSONS.find(x=>!seen.has(x.id))?.id??null
  return {total,count,next}
}
export function bookJson(rows){
  bookStats(rows)
  const body=JSON.stringify({format:BOOK_FORMAT,entries:rows})+'\n'
  if(new TextEncoder().encode(body).length>BOOK_BYTES)throw Error('Notebook size limit')
  return body
}
export function bookParse(body){
  if(typeof body!=='string'||body.length>BOOK_BYTES||new TextEncoder().encode(body).length>BOOK_BYTES)
    throw Error('Notebook size limit')
  const parsed=JSON.parse(body)
  bookFields(parsed,['format','entries'])
  if(parsed.format!==BOOK_FORMAT||!Array.isArray(parsed.entries)||parsed.entries.length>LESSONS.length)
    throw Error('Unsupported notebook')
  const seen=new Set()
  for(const r of parsed.entries){
    bookFields(r,['id','guess','reading','outcome','project'])
    if(seen.has(r.id)||r.id!==r.project?.lesson||r.project?.format!==CURRENT_FORMAT||
      r.outcome!==bookMatch(r.id,r.guess,r.reading))throw Error('Invalid notebook entry')
    seen.add(r.id)
  }
  return parsed.entries
}
export function bookVerify(row,data){
  const p=projectSetup(row.project,data.paired)
  if(row.id!==p.lesson||p.format!==CURRENT_FORMAT)throw Error('Invalid exercise project')
  const computed=lessonValue(row.id,p,data)
  if(computed!==row.reading||row.outcome!==bookMatch(row.id,row.guess,computed))
    throw Error('Reading mismatch '+row.id)
  return bookEntry(p,row.guess,computed)
}
export function bookCsv(rows){
  const lines=['id,section,guess,reading,original,places,unit,outcome']
  for(const r of rows){
    const {section,expected,places,unit}=lessonById(r.id)
    lines.push([r.id,section,r.guess,r.reading?.toFixed(places)??'',expected.toFixed(places),
      places,'"'+unit.replaceAll('"','""')+'"',r.outcome].join(','))
  }
  return lines.join('\r\n')+'\r\n'
}

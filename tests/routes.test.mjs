import {test} from 'node:test'
import assert from 'node:assert/strict'
import {STUDY_ROUTES,routeProgress} from '../src/routes.mjs'
import {SECTIONS} from '../src/project.mjs'
import {LESSONS} from '../src/lessons.mjs'

test('every lab and every exercise belongs to one study route',()=>{
  const ids=STUDY_ROUTES.flatMap(r=>r.sections)
  assert.equal(STUDY_ROUTES.length,8)
  assert.deepEqual(ids.toSorted(),SECTIONS.toSorted())
  for(const route of STUDY_ROUTES){
    assert.ok(route.task.every(Boolean)&&route.title.every(Boolean))
    const {items,total,checked,next}=routeProgress(route,[])
    assert.equal(checked,0)
    assert.equal(total,LESSONS.filter(x=>route.sections.includes(x.section)).length)
    assert.equal(next,items[0].next)
    for(const row of items)assert.equal(row.total,LESSONS.filter(x=>x.section===row.section).length)
  }
  assert.equal(STUDY_ROUTES.reduce((n,r)=>n+routeProgress(r,[]).total,0),LESSONS.length)
})

test('route sequence follows the question even when section numbers decrease',()=>{
  const route=STUDY_ROUTES.find(r=>r.sections.includes('enduranceLab'))
  const rows=[]
  for(const section of ['uart','linkLab','faultLab','proofLab','enduranceLab']){
    const cases=LESSONS.filter(x=>x.section===section)
    for(const item of cases){
      assert.equal(routeProgress(route,rows).next,item.id)
      rows.unshift({id:item.id,reading:item.expected,guess:null,outcome:'blank'})
    }
  }
  const p=routeProgress(route,rows)
  assert.equal(p.checked,26)
  assert.equal(p.next,null)
  assert.ok(p.items.every(item=>item.next===null))
})

test('progress counts a checked entry once, without asserting a correct estimate',()=>{
  const route=STUDY_ROUTES.at(-1)
  const rows=[{id:'46A',reading:null,guess:0,outcome:'missing'},
    {id:'39B',reading:2,guess:5,outcome:'different'},
    {id:'01A',reading:1,guess:null,outcome:'blank'}]
  const p=routeProgress(route,rows)
  assert.equal(p.checked,2)
  assert.equal(p.items.at(-1).next,'46B')
  assert.equal(p.next,'39A')
  assert.throws(()=>routeProgress(route,[...rows,rows[0]]))
  assert.throws(()=>routeProgress(route,[{...rows[0],outcome:'matched'}]))
  assert.throws(()=>routeProgress({...route},rows))
})

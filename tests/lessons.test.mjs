import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {LESSONS,lessonById,lessonValue} from '../src/lessons.mjs'
import {projectSetup,projectFragment,parseFragment,lessonProject,SINGLE_FORMAT,SECTIONS} from '../src/project.mjs'
import {lessonInputs,blankProject,lessonReport} from '../tools/lessons.mjs'

const cli=fileURLToPath(new URL('../tools/lessons.mjs',import.meta.url))
const data=lessonInputs(),project=blankProject(data)
const exercise=id=>lessonProject(project,id,data.paired)
const reading=p=>lessonValue(p.lesson,p,data)

test('exercise catalog covers every lab with unique setups and bilingual prompts',()=>{
  assert.equal(LESSONS.length,230)
  assert.equal(new Set(LESSONS.map(m=>m.id)).size,LESSONS.length)
  assert.equal(new Set(LESSONS.map(m=>JSON.stringify([m.section,m.setup]))).size,LESSONS.length)
  for(const [i,section] of SECTIONS.entries()){
    const group=LESSONS.filter(m=>m.section===section)
    assert.ok(group.length>=3,section)
    for(const m of group){
      assert.equal(m.id.slice(0,2),String(i+1).padStart(2,'0'))
      for(const parts of [m.question,m.tip]){
        assert.equal(parts.length,2)
        assert.match(parts[0],/\p{Script=Han}/u)
        assert.match(parts[1],/[A-Za-z]/)
      }
    }
  }
})

test('all exercise readings reproduce to the displayed precision',()=>{
  const rows=lessonReport(data)
  assert.equal(rows.length,LESSONS.length)
  assert.ok(rows.every(r=>Number.isFinite(r.reading)))
})

test('each exercise is an importable project with independently validated fields',()=>{
  const p=blankProject(data,'en')
  p.pins.push(structuredClone(p.readout))
  const copy=structuredClone(p)
  for(const m of LESSONS){
    const q=lessonProject(p,m.id,data.paired)
    assert.equal(q.language,'en')
    assert.equal(q.section,m.section)
    assert.equal(q.lesson,m.id)
    assert.equal(q.single,true)
    assert.deepEqual(q.pins,p.pins)
    for(const k of Object.keys(m.setup))assert.deepEqual(q[k],m.setup[k])
    assert.deepEqual(parseFragment(projectFragment(q,data.paired),data.paired),q)
    q.pins[0].phase=3
    q.readout.config.dampingMilli=499
    assert.deepEqual(p,copy)
  }
})

test('unknown, mistyped, inherited and missing exercise IDs fail closed',()=>{
  for(const id of ['04c','04C ','4C','__proto__','constructor',[],{},1,false,undefined]){
    assert.throws(()=>lessonById(id))
    assert.throws(()=>projectSetup({...project,lesson:id},data.paired))
  }
  const {lesson,...incomplete}=project
  assert.throws(()=>projectSetup(incomplete,data.paired))
  const old=blankProject(data,'zh-CN',SINGLE_FORMAT)
  assert.deepEqual(projectSetup(old,data.paired),old)
  assert.throws(()=>projectSetup({...old,lesson},data.paired))
})

test('edits recompute the current answer and represent a missing event explicitly',()=>{
  const p=exercise('04C')
  assert.equal(reading(p),4.18)
  p.readout.phase=9
  assert.equal(reading(p),null)
  p.readout.phase=10
  assert.equal(reading(p),140.9)
  assert.equal(reading(exercise('04C')),4.18)
  const altered=exercise('20B')
  altered.witness.edit={edge:3,action:'pause'}
  assert.equal(reading(altered),null)
  const a=exercise('13C')
  a.atlas.settings.phase=-1
  assert.equal(reading(a),59714)
})

test('a new policy exercise clears clocks belonging to a different physical path',()=>{
  const p=exercise('12A')
  p.sensitivity.clock=21
  const q=lessonProject(p,'11D',data.paired)
  assert.equal(q.sensitivity.clock,null)
  assert.equal(q.policies.id,171)
  assert.equal(reading(q),32)
  assert.equal(p.sensitivity.clock,21)
})

test('CLI exports parseable projects, a bilingual index and a complete CSV',()=>{
  const call=(...args)=>execFileSync(process.execPath,[cli,...args],{encoding:'utf8'})
  const p=JSON.parse(call('--language','en','--id','04C'))
  assert.deepEqual(p,{...exercise('04C'),language:'en'})
  for(const [i,language] of ['zh-CN','en'].entries()){
    const lines=call('--list','--language',language).trimEnd().split(/\r?\n/)
    assert.deepEqual(lines,LESSONS.map(m=>m.id+' '+m.question[i]))
  }
  const csv=call('--csv').trimEnd().split('\r\n')
  assert.equal(csv.length,LESSONS.length+1)
  assert.ok(csv.includes('04C,phaseLab,4.18,2,ns'))
  for(const args of [['--id','04c'],['--list','--id','04C'],['--list','--language','EN']])
    assert.equal(spawnSync(process.execPath,[cli,...args]).status,2)
})

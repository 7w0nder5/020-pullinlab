import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {STOP,DEFAULTS} from '../src/lab.mjs'
import {meterStudy,METER_DEFAULT,meterCode} from '../src/meter.mjs'
import {prepareDual,dualCsv,dualPulse,DUAL_DEFAULT,DUAL_PLANS,dualSettings,dualScale} from '../src/dual.mjs'
import {projectSetup,METER_FORMAT,LOADING_FORMAT,DUAL_FORMAT,revisionFields} from '../src/project.mjs'
import {blankProject,lessonInputs} from '../tools/lessons.mjs'

const d=prepareDual(METER_DEFAULT)
const inspect=(patch={},u=300)=>d.inspect({...DUAL_DEFAULT,...patch},u)
const cli=(...args)=>spawnSync(process.execPath,[fileURLToPath(new URL('../tools/dual.mjs',import.meta.url)),...args],{encoding:'utf8'})
const close=(x,y,t=1e-10)=>assert.ok(Math.abs(x-y)<t,x+' vs '+y)
function within(c,u){
  return (u>c.left||u===c.left&&c.leftClosed)&&(u<c.right||u===c.right&&c.rightClosed)
}

test('all schedules are canonical and charge plus reset fits the clock',()=>{
  const expected=new Set()
  for(let i=1;i<=31;i++)for(let j=0;j<=31;j++)
    if(i+j+(j?2:1)<=32)expected.add(j?[Math.min(i,j),Math.max(i,j)].join('/'):i+'/0')
  assert.equal(DUAL_PLANS.length,256)
  assert.equal(expected.size,DUAL_PLANS.length)
  for(const [i,p] of DUAL_PLANS.entries()){
    assert.equal(i,p.id)
    assert.ok(expected.delete(p.firstTicks+'/'+p.secondTicks))
    assert.equal(p.ticks,p.firstTicks+p.secondTicks+(p.secondTicks?2:1))
  }
  assert.equal(expected.size,0)
})

test('invalid budgets, offsets, noncanonical pairs and wrong field types are rejected',()=>{
  for(const patch of [{budget:11},{budget:33},{tolerance:3},{secondOffset:2},{firstTicks:-1},
      {firstTicks:8,secondTicks:2},{secondTicks:0,secondOffset:1},{firstOffset:'1'},{focus:'other'},{extra:0}])
    assert.throws(()=>dualSettings({...DUAL_DEFAULT,...patch}))
  for(const input of [[],null,{},Object.create(DUAL_DEFAULT)])assert.throws(()=>dualSettings(input))
  assert.throws(()=>d.decode(2,0,1,992,0))
  assert.throws(()=>d.rank(4,4))
  assert.throws(()=>inspect({},801))
})

test('individual pulse bands agree with the full continuous inverse at each code',()=>{
  for(const ticks of [1,2,8,31]){
    const pulse=d.pulse(ticks)
    for(let code=pulse.curve.minCode;code<=pulse.curve.maxCode;code++)
      assert.deepEqual(pulse.band(code,0),pulse.curve.inverse(code).cells)
    assert.deepEqual(pulse.band(8191,2),[])
  }
})

test('bands clip at both ends while preserving membership through the fold',()=>{
  const pulse=dualPulse(METER_DEFAULT,8)
  for(const target of [968,969,1023,1024,1109,1141,1143,1144])for(const error of [0,1,2,4]){
    const range=pulse.band(target,error)
    for(let i=0;i<=800;i++){
      const u=i/1000,code=meterCode(pulse.curve.rawAt(u))
      assert.equal(range.some(cell=>within(cell,u)),Math.abs(code-target)<=error)
    }
  }
})

test('two readings remove the default alias and reverse the left endpoint convention',()=>{
  const single=inspect({firstTicks:8,secondTicks:0,tolerance:0})
  const both=inspect({tolerance:0})
  assert.equal(single.first,1109)
  assert.equal(single.cells.length,2)
  assert.equal(both.cells.length,1)
  assert.equal(both.first,993)
  assert.equal(both.second,1109)
  assert.ok(!both.cells[0].leftClosed&&!both.cells[0].rightClosed)
  close(both.diameter*2000,5.189498409743809)
  assert.ok(within(both.cells[0],.3)&&!within(both.cells[0],.669))
  assert.ok(!single.cells.some(c=>within(c,single.midpoint)))
})

test('each simulated observation contains the true position for every allowed offset',()=>{
  for(const u of [0,1,149,300,520,669,763,800])
    for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++){
      const r=inspect({firstOffset:i,secondOffset:j,tolerance:2},u)
      assert.ok(r.cells.some(c=>within(c,u/1000)))
      assert.ok(Math.abs(u/1000-r.midpoint)<=r.radius+1e-14)
      assert.ok(r.diameter<=r.plan.diameter+1e-14)
    }
})

test('identical readings double the worst source work without reducing worst span',()=>{
  for(const e of [0,1,2])for(let i=1;i<=15;i++){
    const a=inspect({tolerance:e,firstTicks:i,secondTicks:0})
    const b=inspect({tolerance:e,firstTicks:i,secondTicks:i})
    assert.equal(b.plan.charge,2*a.plan.charge)
    assert.equal(a.plan.diameter,b.plan.diameter)
    assert.deepEqual(a.cells,b.cells)
  }
})

test('the witness for the winning pair realizes the supremum including its open edge',()=>{
  const result=inspect({firstTicks:1,secondTicks:29,focus:'worst'})
  assert.equal(result.plan.id,result.ranking.best.id)
  assert.deepEqual([result.first,result.second],[1023,1026])
  assert.equal(result.diameter,result.plan.diameter)
  assert.equal(result.cells.at(-1).rightClosed,false)
  close(result.plan.diameter*2000,9.792040846695617)
  close(result.ranking.single.diameter*2000,31.61701243578596)
})

test('additional time cannot increase the optimal error and higher tolerance cannot lower it',()=>{
  for(let budget=2;budget<=32;budget++){
    const r=d.rank(budget,1)
    if(budget>2)assert.ok(r.best.diameter<=d.rank(budget-1,1).best.diameter)
    assert.ok(d.rank(budget,0).best.diameter<=r.best.diameter)
    assert.ok(r.best.diameter<=d.rank(budget,2).best.diameter)
    assert.equal(r.pair===null,budget<4)
    assert.ok(r.rows.every(p=>p.ticks<=budget))
  }
})

test('every point on the energy frontier is undominated and every omitted point is covered',()=>{
  const {rows,frontier}=d.rank(32,1)
  assert.equal(frontier.length,27)
  for(const item of rows){
    const beats=other=>other.charge<=item.charge&&other.diameter<=item.diameter&&
      (other.charge<item.charge||other.diameter<item.diameter)
    assert.equal(frontier.includes(item),!rows.some(beats))
    assert.ok(frontier.includes(item)||frontier.some(beats))
  }
})

test('a slower high-stray circuit can favor a single reading',()=>{
  const engine=prepareDual({...METER_DEFAULT,holdRatio:8,parasiticPct:100})
  const {best,pair,single}=engine.rank(32,1)
  assert.equal(best,single)
  assert.ok(pair.diameter>single.diameter)
  close(single.diameter*2000,16.185210645565476)
})

test('worst source work equals the sum of the two end-of-stroke supply charges',()=>{
  const scale=dualScale(DEFAULTS,METER_DEFAULT)
  const source=trackTicks=>meterStudy(DEFAULTS,{...METER_DEFAULT,trackTicks,positionMilli:STOP*1000}).source
  for(const p of d.rank(32,1).rows)
    close(p.charge*scale.fj,source(p.firstTicks)+(p.secondTicks?source(p.secondTicks):0))
  assert.equal(scale.ns,19.53125)
})

test('dual CLI exports every ranked plan and rejects malformed or incomplete choices',()=>{
  const csv=dualCsv(DEFAULTS,METER_DEFAULT,inspect())
  assert.equal(cli('--csv').stdout,csv)
  assert.equal(csv.trim().split('\n').length,257)
  assert.equal(JSON.parse(cli('--focus','worst').stdout).first,985)
  for(const args of [['--tolerance','0','--firstOffset','1'],['--budget','2'],['--firstTicks','01']])
    assert.equal(cli(...args).status,2)
})

test('dual project shape is separate from previous revisions',()=>{
  const data=lessonInputs(),p=blankProject(data,'zh-CN',DUAL_FORMAT)
  assert.deepEqual(revisionFields(DUAL_FORMAT),[...revisionFields(LOADING_FORMAT),'dual'])
  assert.deepEqual(projectSetup(p,data.paired),p)
  for(const format of [LOADING_FORMAT,METER_FORMAT]){
    const old=blankProject(data,'en',format)
    assert.deepEqual(projectSetup(old,data.paired),old)
    assert.throws(()=>projectSetup({...old,dual:DUAL_DEFAULT},data.paired))
  }
})

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {projectSetup,projectFragment,parseFragment,SECTIONS,PIN_LIMIT,PROJECT_FORMAT,DESIGN_FORMAT} from '../src/project.mjs'
import {NOISE_FORMAT,CUTOFF_FORMAT,DISCHARGE_FORMAT,POLICIES_FORMAT,SENSITIVITY_FORMAT} from '../src/project.mjs'
import {ATLAS_FORMAT,UART_FORMAT,BEAM_FORMAT,FLEX_FORMAT,REFIT_FORMAT,WITNESS_FORMAT} from '../src/project.mjs'
import {LAB_TOPICS,SINGLE_FORMAT} from '../src/project.mjs'
import {DEFAULT_ATLAS} from '../src/atlas.mjs'
import {DEFAULT_DESIGN} from '../src/design.mjs'

const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url)))
const study=read('../validation/paired.json')
const probe=read('../examples/readout.json')

function project(){
  return {format:PROJECT_FORMAT,language:'zh-CN',section:'phaseLab',readout:structuredClone(probe),
    display:{drive:'ramp',view:'sensor',detail:false,tick:1536,geometry:true},
    comparison:{profile:3,change:'newMiss',index:3433},pins:[structuredClone(probe)]}
}

test('project input is detached from returned pins, readout, display and comparison',()=>{
  const p=project()
  const copy=projectSetup(p,study)
  p.pins[0].front.parasiticPct=22
  p.readout.config.gapUm=1
  p.display.tick=0
  p.comparison.index=1
  assert.deepEqual(copy,project())
})

test('project link is self-contained across every section and language',()=>{
  for(const section of SECTIONS)for(const language of ['en','zh-CN']){
    const p={...project(),language,section}
    const hash=projectFragment(p,study)
    assert.ok(hash.startsWith('#project='))
    assert.ok(!hash.includes('/') && !hash.includes(':'))
    assert.deepEqual(parseFragment(hash,study),p)
  }
})

test('the full pin board fits the import limit and preserves distinct clock offsets',()=>{
  const p=project()
  p.pins=Array.from({length:PIN_LIMIT},(_,phase)=>({...probe,phase}))
  assert.ok(Buffer.byteLength(JSON.stringify(p,null,2))<16384)
  assert.deepEqual(parseFragment(projectFragment(p,study),study),p)
  p.pins.push(probe)
  assert.throws(()=>projectSetup(p,study))
})

test('strict project schema rejects unsupported version, section, missing and extra fields',()=>{
  for(const bad of [null,[],{},probe,{...project(),format:'PullInLab/2'},
    {...project(),language:'fr'},{...project(),section:'invalid'},{...project(),extra:4}]){
    assert.throws(()=>projectSetup(bad,study))
  }
})

test('invalid clock, drive, display, nested front or phase is rejected before restore',()=>{
  for(const change of [{drive:'both'},{detail:1},{geometry:0},{view:'table'},{tick:1.5},{tick:-1},{tick:1537},{extra:0}]){
    const p=project()
    Object.assign(p.display,change)
    assert.throws(()=>projectSetup(p,study))
  }
  const p=project()
  p.pins[0].phase=32
  assert.throws(()=>projectSetup(p,study))
  p.pins=[]
  p.readout.front.bandwidthRatio=3
  assert.throws(()=>projectSetup(p,study))
})

test('pair selector must address a real row for this persistence and profile',()=>{
  for(const delta of [{profile:0},{profile:4},{change:'misses'},{change:'rescued'},
    {index:3434},{index:-1},{index:0.5},{index:'0'}]){
    const p=project()
    Object.assign(p.comparison,delta)
    assert.throws(()=>projectSetup(p,study))
  }
  const p=project()
  p.readout.config.holdSamples=1
  assert.throws(()=>projectSetup(p,study))
})

test('malformed, truncated and overlong fragments fail closed',()=>{
  for(const hash of [null,'#phaseLab','#project=%xx','#project=','0'.repeat(4),'#project='+' '.repeat(17000)]){
    assert.throws(()=>parseFragment(hash,study))
  }
})

test('design projects keep a manual choice distinct from automatic selection',()=>{
  for(const index of [null,0,111,527]){
    const p={...project(),format:DESIGN_FORMAT,section:'design',design:{profile:3,leadUs:0.625,capPct:0,index}}
    assert.deepEqual(parseFragment(projectFragment(p,study),study),p)
  }
})

test('noise settings round-trip with a design and never loosen previous project schemas',()=>{
  const p={...project(),format:NOISE_FORMAT,section:'noise',design:DEFAULT_DESIGN,noise:{rule:3,amplitude:1}}
  assert.deepEqual(parseFragment(projectFragment(p,study),study),p)
  for(const noise of [{rule:4,amplitude:1},{rule:1,amplitude:7},null,{},[],{rule:2,amplitude:1,a:1}])
    assert.throws(()=>projectSetup({...p,noise},study))
  assert.throws(()=>projectSetup({...p,format:DESIGN_FORMAT},study))
})

test('switch-off settings survive links with independently selected noise and design rules',()=>{
  const p={...project(),format:CUTOFF_FORMAT,section:'cutoff',design:DEFAULT_DESIGN,
    noise:{rule:3,amplitude:1},cutoff:{rule:1,delay:256}}
  const copy=parseFragment(projectFragment(p,study),study)
  assert.deepEqual(copy,p)
  for(const cutoff of [{rule:0,delay:1},null,{rule:1,delay:'32'},{rule:0,delay:32,phase:1}])
    assert.throws(()=>projectSetup({...p,cutoff},study))
  for(const format of [PROJECT_FORMAT,DESIGN_FORMAT,NOISE_FORMAT])
    assert.throws(()=>projectSetup({...p,format},study))
  p.cutoff.delay=0
  assert.equal(copy.cutoff.delay,256)
})

test('load parameters require version five and preserve the independent controller and noise settings',()=>{
  const p={...project(),format:DISCHARGE_FORMAT,section:'discharge',design:DEFAULT_DESIGN,
    noise:{rule:0,amplitude:8},cutoff:{rule:2,delay:32},discharge:{rcTicks:128,shuntPct:100}}
  assert.deepEqual(parseFragment(projectFragment(p,study),study),p)
  for(const discharge of [undefined,{},null,{rcTicks:0,shuntPct:100},{rcTicks:4,shuntPct:'25'}])
    assert.throws(()=>projectSetup({...p,discharge},study))
  assert.throws(()=>projectSetup({...p,format:CUTOFF_FORMAT},study))
})

test('the population replay and the paired front-end comparison are separate project fields',()=>{
  const p={...project(),format:POLICIES_FORMAT,section:'comparison',design:DEFAULT_DESIGN,
    noise:{rule:0,amplitude:8},cutoff:{rule:2,delay:32},discharge:{rcTicks:128,shuntPct:100},
    policies:{id:23248,phase:14,left:1,right:3,delay:32,load:16}}
  assert.deepEqual(parseFragment(projectFragment(p,study),study),p)
  assert.throws(()=>projectSetup({...p,policies:p.comparison},study))
  assert.throws(()=>projectSetup({...p,format:DISCHARGE_FORMAT},study))
})

test('a saved single-sample choice must exist in the selected physical trace',()=>{
  const p={...project(),format:SENSITIVITY_FORMAT,section:'sensitivity',design:DEFAULT_DESIGN,
    noise:{rule:0,amplitude:8},cutoff:{rule:2,delay:32},discharge:{rcTicks:128,shuntPct:100},
    policies:{id:23248,phase:14,left:1,right:3,delay:32,load:16},sensitivity:{side:'left',clock:23}}
  assert.deepEqual(parseFragment(projectFragment(p,study),study),p)
  for(const bad of [{side:'A'},{clock:24},{clock:-1},{clock:'0'},{key:0}])
    assert.throws(()=>projectSetup({...p,sensitivity:{...p.sensitivity,...bad}},study))
  p.sensitivity.clock=null
  assert.deepEqual(parseFragment(projectFragment(p,study),study),p)
  assert.throws(()=>projectSetup({...p,format:POLICIES_FORMAT},study))
})

test('a saved atlas keeps its own physical ranges and validates the selected group',()=>{
  const p={...project(),format:ATLAS_FORMAT,section:'atlas',design:DEFAULT_DESIGN,
    noise:{rule:0,amplitude:8},cutoff:{rule:2,delay:32},discharge:{rcTicks:128,shuntPct:100},
    policies:{id:23248,phase:14,left:1,right:3,delay:32,load:16},sensitivity:{side:'left',clock:null},
    atlas:{settings:{...DEFAULT_ATLAS,dampingMin:33,dampingMax:41,voltageMin:100,riseMax:2},axis:'damping',bin:4}}
  assert.deepEqual(parseFragment(projectFragment(p,study),study),p)
  for(const bad of [{axis:'bad'},{axis:'voltage'},{axis:'rise'},{bin:3},{bin:6},{bin:'4'},{extra:true}])
    assert.throws(()=>projectSetup({...p,atlas:{...p.atlas,...bad}},study))
  p.atlas.bin=null
  assert.deepEqual(projectSetup(p,study),p)
  assert.throws(()=>projectSetup({...p,format:SENSITIVITY_FORMAT},study))
})

test('UART clock settings and byte selection round-trip without changing the mechanical probe',()=>{
  const p={...project(),format:UART_FORMAT,section:'uart',design:DEFAULT_DESIGN,
    noise:{rule:0,amplitude:8},cutoff:{rule:2,delay:32},discharge:{rcTicks:128,shuntPct:100},
    policies:{id:23248,phase:14,left:1,right:3,delay:32,load:16},sensitivity:{side:'left',clock:null},
    atlas:{settings:DEFAULT_ATLAS,axis:'rise',bin:13},uart:{byte:129,errorPpm:-43751,phase:0}}
  assert.deepEqual(parseFragment(projectFragment(p,study),study),p)
  for(const bad of [{phase:16},{byte:81928},{errorPpm:-100001},{phase:0.1},{ppm:0}])
    assert.throws(()=>projectSetup({...p,uart:{...p.uart,...bad}},study))
  assert.throws(()=>projectSetup({...p,format:ATLAS_FORMAT},study))
})

test('beam projects retain observations, model and combination separately from the actuator',()=>{
  const p={...project(),format:BEAM_FORMAT,section:'repeats',design:DEFAULT_DESIGN,
    noise:{rule:0,amplitude:8},cutoff:{rule:2,delay:32},discharge:{rcTicks:128,shuntPct:100},
    policies:{id:23248,phase:14,left:1,right:3,delay:32,load:16},sensitivity:{side:'left',clock:null},
    atlas:{settings:DEFAULT_ATLAS,axis:'rise',bin:13},uart:{byte:129,errorPpm:-43751,phase:0},
    beam:{model:'stretch',lengthUm:290},repeatId:1953000}
  assert.deepEqual(parseFragment(projectFragment(p,study),study),p)
  const newer={...p,format:FLEX_FORMAT,section:'flex',flex:{model:'stress',lengthUm:240,order:8,midpointPct:39}}
  assert.deepEqual(parseFragment(projectFragment(newer,study),study),newer)
  assert.throws(()=>projectSetup({...newer,format:BEAM_FORMAT},study))
  assert.throws(()=>projectSetup({...p,format:FLEX_FORMAT},study))
  const plan={...newer,format:REFIT_FORMAT,section:'allocation',refit:{model:'stress',lengthUm:300,order:12},
    allocation:{noise:'observed',minimum:5,counts:[3,0,1,0,1,0,1,0,3]}}
  assert.deepEqual(parseFragment(projectFragment(plan,study),study),plan)
  assert.throws(()=>projectSetup({...plan,format:FLEX_FORMAT},study))
  assert.throws(()=>projectSetup({...newer,format:REFIT_FORMAT},study))
  assert.throws(()=>projectSetup({...plan,allocation:{...plan.allocation,counts:Array(9).fill(0)}},study))
  const proof={...plan,format:WITNESS_FORMAT,section:'proofLab',witness:{trace:'delay511',edge:89,edit:{edge:3,action:'pause'}}}
  assert.deepEqual(parseFragment(projectFragment(proof,study),study),proof)
  for(const single of [true,false]){
    for(const section of SECTIONS){
      const current={...proof,format:SINGLE_FORMAT,single,section}
      assert.deepEqual(parseFragment(projectFragment(current,study),study),current)
    }
    assert.throws(()=>projectSetup({...proof,single},study))
  }
  for(const single of [null,undefined,1,0,'false',{},[]])
    assert.throws(()=>projectSetup({...proof,format:SINGLE_FORMAT,single},study))
  assert.throws(()=>projectSetup({...proof,format:SINGLE_FORMAT},study))
  assert.throws(()=>projectSetup({...proof,format:REFIT_FORMAT},study))
  assert.throws(()=>projectSetup({...plan,format:WITNESS_FORMAT},study))
  assert.throws(()=>projectSetup({...proof,witness:{trace:'delay1',edge:5,edit:null}},study))
  for(const bad of [{format:UART_FORMAT},{repeatId:'0'},{repeatId:5**9},{beam:{lengthUm:295,model:'stress'}}])
    assert.throws(()=>projectSetup({...p,...bad},study))
})

test('every section has exactly one directory topic',()=>{
  assert.deepEqual(Object.values(LAB_TOPICS).flat().sort(),[...SECTIONS].sort())
  assert.ok(Object.values(LAB_TOPICS).every(list=>list.length>0))
})

test('design inputs reject invalid threshold indices, unsupported deadlines and partial projects',()=>{
  const p={...project(),format:DESIGN_FORMAT,section:'design'}
  for(const bad of [{index:528},{profile:-1},{capPct:'0'},{leadUs:1},{custom:true}]){
    p.design={profile:1,leadUs:0,capPct:0,index:null,...bad}
    assert.throws(()=>projectSetup(p,study))
  }
  p.format=PROJECT_FORMAT
  assert.throws(()=>projectSetup(p,study))
})

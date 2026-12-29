import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import {SECTIONS} from '../src/project.mjs'
import {blankProject,lessonInputs} from '../tools/lessons.mjs'
import {reportContext,reportDocument} from '../src/report.mjs'

const demo=blankProject(lessonInputs())
const template=readFileSync(new URL('../web/index.html',import.meta.url),'utf8')
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO5+agAAAABJRU5ErkJggg=='
const capture=(section='experiment',external=null)=>({
  ...reportContext({...demo,section},external),time:'2026-12-29T00:00:00Z',title:'t',
  values:['0.85 µm','7.5 µs'],tables:[[['V','x/g'],['12','0.2']]]
})

test('each section has named readings, a bundled guide and relevant project fields in both languages',()=>{
  assert.equal(SECTIONS.length,46)
  for(const language of ['zh-CN','en'])for(const [i,section] of SECTIONS.entries()){
    const context=reportContext({...demo,section,language})
    assert.equal(context.number,String(i+1).padStart(2,'0'))
    assert(context.scope.length>20)
    assert(existsSync(new URL('../'+context.source,import.meta.url)),context.source)
    assert(Object.keys(context.settings).length,section)
    assert(context.readings.length,section)
    const fragment=template.split('id="'+section+'"')[1].split(i+1<SECTIONS.length?'id="'+SECTIONS[i+1]+'"':'</main>')[0]
    for(const id of context.readings.concat(context.grid||[]))assert(fragment.includes('id="'+id+'"'),section+' '+id)
    const body=reportDocument({...capture(section),...context},png)
    assert(body.includes('lang="'+language+'"'))
    assert(body.includes('script-src \'none\''))
    assert(body.includes(context.source))
    assert(body.includes(context.scope.replaceAll('&','&amp;').replaceAll("'","&#39;")))
    assert.equal(body.match(/<img /g).length,1)
    assert(!/<script|<svg|<iframe|<object|<link|<a\s/i.test(body))
  }
})

test('signal and switching experiments carry their upstream settings',()=>{
  for(const section of ['phaseLab','design','noise','cutoff','discharge','supply','recovery','meterLab','loadingLab','dualLab','burstLab','envelopeLab'])
    assert.deepEqual(capture(section).settings.readout,demo.readout)
  assert.deepEqual(capture('envelopeLab').settings.burst,demo.burst)
  assert.deepEqual(capture('burstLab').settings.meter,demo.meter)
  assert.deepEqual(capture('recovery').settings.supply,demo.supply)
  assert.equal(capture('audit').settings.holdSamples,demo.readout.config.holdSamples)
  assert.throws(()=>reportContext({...demo,section:'constructor'}))
  assert.throws(()=>reportContext({...demo,language:'xx'}))
  assert.throws(()=>reportContext({section:'experiment',language:'en'}))
})

test('text, attribute and table delimiters never become active HTML',()=>{
  const attack='</title><script>alert(1)</script><img src="https://test.invalid/a" onerror="x()"> & \''
  const snapshot={...capture(),title:attack,time:attack,section:attack,format:attack,
    settings:{[attack]:attack},values:[attack],tables:[[[attack]]],scope:attack,source:attack}
  const body=reportDocument(snapshot,png)
  assert.equal(body.match(/<img /g).length,1)
  assert(!/<script|<svg|<a\s|<iframe|<object/i.test(body))
  assert(body.includes('&lt;script&gt;'))
  assert(body.includes('&amp; &#39;'))
  for(const value of ['data:image/svg+xml,<svg/>',png+'"><a>',png+'\n','https://test.invalid/a','blob:test',null])
    assert.throws(()=>reportDocument(snapshot,value))
  assert.throws(()=>reportDocument({...snapshot,language:attack},png))
})

test('external waveform summary is local to section 01 and excludes file identity and raw rows',()=>{
  const input={source:'file',count:7,matched:0,excluded:7,rmse:null,unit:'µm',
    raw:'HIDDEN',name:'HIDDEN.csv',rows:[{time:123}]}
  const a=capture('experiment',input)
  assert.deepEqual(a.measurement,{source:'file',unit:'µm',count:7,matched:0,excluded:7,rmse:null})
  assert(!reportDocument(a,png).includes('HIDDEN'))
  assert(reportDocument(a,png).includes('<dt>rmse</dt><dd>null</dd>'))
  assert.equal(capture('phaseLab',input).measurement,null)
  assert.equal(capture().measurement,null)
})

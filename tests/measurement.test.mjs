import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {DEFAULTS,csv,experiment} from '../src/lab.mjs'
import {MEASUREMENT_LIMIT,measurementTable,measurementNumber,measurementGapExceeded,readMeasurement,compareMeasurement,measurementDemo,measurementCsv} from '../src/measurement.mjs'

const model=experiment(DEFAULTS)
const example=measurementDemo()
const input=measurementTable(example)
const config=input.mapping
const read=(body,options={})=>readMeasurement(measurementTable(body),{...config,...options})
const close=(a,b,tolerance=1e-12)=>assert.ok(Math.abs(a-b)<tolerance,a+' vs '+b)

test('CLI and offline UI share metrics, gap handling and residual rows',()=>{
  const run=(...args)=>spawnSync(process.execPath,['tools/measurement.mjs','examples/synthetic-displacement.csv',...args],
    {cwd:fileURLToPath(new URL('../',import.meta.url)),encoding:'utf8'})
  const original=compareMeasurement(read(example),model)
  assert.deepEqual(JSON.parse(run().stdout),original.metrics)
  assert.equal(JSON.parse(run('--max-gap-us','0.5').stdout).timeRmse,null)
  assert.equal(run('--csv').stdout,measurementCsv(original))
  for(const args of [['--max-gap-us','0'],['--csv','--csv'],['--mapping'],['--unknown']]){
    const invalid=run(...args)
    assert.equal(invalid.status,2)
    assert.equal(invalid.stdout,'')
  }
})

function polyline(rows,knots,limits={}){
  const series=read('a,b\n'+rows.map(row=>row.join(',')).join('\n'),limits)
  return compareMeasurement(series,{
    device:{gapUm:1},step:{points:knots.map(([us,u])=>({us,u}))}
  }).metrics
}

test('duration metrics see the peak between two exact readings',()=>{
  const m=polyline([[0,0],[4,0]],[[0,0],[1,1],[4,0]])
  assert.equal(m.rmse,0)
  assert.equal(m.timePeakUs,1)
  assert.equal(m.timeMaxAbs,1)
  assert.equal(m.timeBias,-0.5)
  assert.equal(m.timeMae,0.5)
  assert.equal(m.coverage,1)
  close(m.timeRmse,Math.sqrt(1/3))
})

test('adding knots on one side changes point bias but not the integral across zero',()=>{
  const ref=[[0,0],[3,0]]
  const a=polyline([[0,-1],[3,2]],ref)
  const b=polyline([[0,-1],[.25,-.75],[.5,-.5],[1,0],[3,2]],ref)
  assert.notEqual(a.bias,b.bias)
  for(const m of [a,b]){
    close(m.timeBias,.5)
    close(m.timeMae,5/6)
    close(m.timeRmse,1)
    assert.equal(m.timeMaxAbs,2)
  }
})

test('gap limit skips missing support, never clips a post-stop sample back into the window',()=>{
  const knots=[[0,0],[2,0],[4,1],[6,0],[10,0]]
  const data=[[-1,100],[0,1],[1,1],[7,2],[9,2],[11,999]]
  const m=polyline(data,knots,{maxGapUs:2})
  assert.equal(m.matched,4)
  assert.equal(m.largestGapUs,6)
  assert.equal(m.skippedGaps,1)
  assert.equal(m.coveredUs,3)
  close(m.coverage,.3)
  close(m.timeBias,5/3)
  close(m.timeRmse,Math.sqrt(3))
  const single=polyline([[-1,6],[3,2],[11,0]],knots)
  assert.equal(single.matched,1)
  assert.equal(single.coverage,0)
  for(const key of ['timeMae','timeRmse','timeBias','timeMaxAbs','timePeakUs','largestGapUs'])assert.equal(single[key],null)
  assert.equal(polyline([[.3,0],[.4,1]],knots,{maxGapUs:.1}).skippedGaps,0)
  for(const maxGapUs of [0,-1,NaN,Infinity,'0.1'])assert.throws(()=>read(example,{maxGapUs}),{code:'gap'})
})

test('independent quadrature at the union of trace knots reproduces RMS and bias',()=>{
  const input=read(example),m=compareMeasurement(input,model).metrics
  const ext=input.samples.map(p=>[p.us,p.value])
  const ref=model.step.points.map(p=>[p.us,p.u*DEFAULTS.gapUm])
  function sample(t,points){
    const i=points.findIndex(([at])=>at>=t)
    if(points[i][0]===t)return points[i][1]
    const [a,x]=points[i-1],[b,y]=points[i]
    return ((b-t)*x+(t-a)*y)/(b-a)
  }
  const knots=[...new Set([...ext,...ref].map(p=>p[0]).filter(t=>t<=ext.at(-1)[0]))].sort((a,b)=>a-b)
  let area=0,power=0
  for(let i=1;i<knots.length;i++){
    const a=knots[i-1],b=knots[i]
    for(const sign of [-1,1]){
      const t=(a+b)/2+sign*(b-a)/(2*Math.sqrt(3))
      const e=sample(t,ext)-sample(t,ref)
      area+=e*(b-a)/2
      power+=e*e*(b-a)/2
    }
  }
  close(m.timeRmse,Math.sqrt(power/8.125))
  close(m.timeBias,area/8.125)
  close(m.timePeakUs,7.8125)
  close(m.timeMaxAbs,0.02077694217040671)
})

test('synthetic CSV reproduces the positive 5 nm bias on 14 default samples',()=>{
  assert.equal(readFileSync(new URL('../examples/synthetic-displacement.csv',import.meta.url),'utf8').replaceAll('\r\n','\n'),example)
  const imported=readMeasurement(input,config)
  const comparison=compareMeasurement(imported,model)
  const m=comparison.metrics
  assert.equal(m.count,14)
  assert.equal(m.matched,14)
  assert.equal(m.excluded,0)
  assert.equal(m.quantity,'displacement')
  for(const key of ['rmse','mae','bias','maxAbs'])close(m[key],0.005,5.1e-10)
  const changed=compareMeasurement(imported,experiment({...DEFAULTS,voltagePct:0}))
  assert.ok(changed.metrics.rmse>0.5)
  assert.deepEqual(compareMeasurement(imported,model),comparison)
})

test('only explicit headers receive a default mapping',()=>{
  assert.equal(measurementTable('Time_us,displacement_um\n0,1\n2,3').mapping,null)
  assert.equal(measurementTable('displacement_um,time_us\n0,1\n2,3').mapping,null)
  const body='\uFEFF"probe, ""test""",t,ignore\r\n"125",2.5e2,"x,y"\r\n-65,750,\r\n'
  const table=measurementTable(body)
  assert.deepEqual(table.headers,['probe, "test"','t','ignore'])
  assert.equal(table.mapping,null)
  const p=read(body,{timeColumn:1,valueColumn:0,timeUnit:'ns',valueUnit:'nm',offsetUs:-.25})
  assert.deepEqual(p.samples,[{line:2,us:0,value:.125},{line:3,us:.5,value:-.065}])
})

test('section 01 travel export round trips both drives and all three observables',()=>{
  const table=measurementTable(csv(model,'travel'))
  assert.equal(table.traces,true)
  for(const drive of ['step','ramp'])for(const [valueColumn,valueUnit] of [[4,'um'],[3,'ratio'],[5,'fF']]){
    const p=readMeasurement(table,{...table.mapping,drive,valueColumn,valueUnit})
    const {metrics}=compareMeasurement(p,model)
    assert.equal(metrics.count,model[drive].points.length)
    assert.equal(metrics.excluded,0)
    assert.equal(metrics.rmse,0)
    assert.equal(metrics.timeRmse,0)
    close(metrics.coverage,1)
  }
  table.rows.at(-1)[0]='invalid'
  assert.throws(()=>readMeasurement(table,table.mapping),{code:'drive'})
})

test('time and signal units are converted explicitly before overlap checks',()=>{
  for(const [timeUnit,scale] of [['s',1e6],['ms',1e3],['us',1],['ns',1e-3]]){
    const p=read('a,b\n0,1\n1,2',{timeUnit})
    assert.equal(p.samples[1].us,scale)
  }
  for(const [valueUnit,reading,expect] of [['m',1e-6,1],['F',1e-15,1],['pF',1e-3,1],['percent',25,.25]]){
    const p=read('a,b\n0,0\n1,'+reading,{valueUnit})
    close(p.samples[1].value,expect)
  }
})

test('interpolation excludes both tails, includes the terminal point, and preserves rows in CSV',()=>{
  const first=model.step.points[1],last=model.step.points.at(-1)
  const series=['a,b','-1,88','0,1',first.us/2+','+(first.u-2),last.us+','+(last.u*2+3),(last.us+1e-6)+',99']
  const result=compareMeasurement(read(series.join('\n')),model)
  const {metrics:m,rows}=result
  assert.equal(rows[0].error,null)
  assert.equal(rows[4].error,null)
  close(rows[1].error,1)
  close(rows[2].error,-2)
  close(rows[3].error,3)
  assert.equal(m.matched,3)
  assert.equal(m.excluded,2)
  close(m.rmse,Math.sqrt(14/3))
  close(m.mae,2)
  close(m.bias,2/3)
  close(m.maxAbs,3)
  assert.equal(m.peakErrorUs,last.us)
  const lines=measurementCsv(result).trimEnd().split('\r\n')
  assert.equal(lines[1],'2,step,0,-1,88,,,0')
  assert.equal(lines[2],'3,step,0,0,1,0,1,1')
  assert.equal(lines.length,6)
})

test('zero overlap is distinct from a perfect fit or a zero signal',()=>{
  const result=compareMeasurement(read(example,{offsetUs:500}),model)
  assert.equal(result.metrics.matched,0)
  for(const key of ['mae','bias','maxAbs','peakErrorUs','rmse'])assert.equal(result.metrics[key],null)
  assert.ok(result.rows.every(p=>p.simulation===null&&p.error===null))
})

test('malformed records and ambiguous times fail with a line number',()=>{
  for(const [body,code,line] of [
    ['a,a\n1,1\n2,2','header',1],['a, b\n1,1\n2,2','header',1],
    ['a,b\n"1"x,1\n2,2','record',2],['a,b\n"1,1\n2,2','record',2],
    ['a,b\n1,1\n','rows',0],['a,b\n1,1\n2,2,3','width',3],
    ['a,b\n1,1\n\n2,2','record',3],['a,b\n1,1\n1,2','order',3],
    ['a,b\n1,1\n-1,2','order',3],['a,b\n1,1\n2,','number',3],
    ['a,b\n1,1\n2,=1+1','number',3],['a,b\n1,1\n2,1e15','range',3]
  ])assert.throws(()=>read(body),{code,line})
  for(const value of ['0x100','NaN','Infinity','1e9999','1e-999','1.2abc','-',''])
    assert.throws(()=>measurementNumber(value),{code:'number'})
})

test('mapping errors, sample and byte limits are rejected',()=>{
  for(const mapping of [null,{},[],{...config,maxGapUS:.5},{...config,timeUnit:['us']},{...config,valueUnit:['um']}]){
    assert.throws(()=>readMeasurement(input,mapping),{code:'mapping'})
  }
  for(const options of [{timeColumn:1},{timeColumn:-1},{valueColumn:2},{valueColumn:.5},
    {drive:'Step'},{timeUnit:'US'},{valueUnit:'pf'},{valueUnit:'toString'},{timeUnit:'__proto__'}])
    assert.throws(()=>read(example,options),{code:'mapping'})
  for(const offsetUs of [NaN,1e10,-Infinity])assert.throws(()=>read(example,{offsetUs}),{code:'offset'})
  assert.throws(()=>measurementTable('x'.repeat(MEASUREMENT_LIMIT+1)),{code:'size'})
  assert.throws(()=>measurementTable('a,b\n'+'1,1\n'.repeat(50001)),{code:'rows'})
})

test('decimal trigger offsets preserve acquisition boundaries without admitting a late sample',()=>{
  const shifted=read('a,b\n1000,0\n1000.1,0\n1000.2,0',{offsetUs:-1000,maxGapUs:.1})
  const base=read('a,b\n0,0\n0.1,0\n0.2,0',{maxGapUs:.1})
  assert.deepEqual(shifted.samples,base.samples)
  const m=compareMeasurement(shifted,model).metrics
  assert.equal(m.skippedGaps,0)
  assert.equal(m.coveredUs,.2)
  const ramp=read('a,b\n9.002,0\n128.002,0\n128.0020000001,0',{offsetUs:-8.002,drive:'ramp'})
  const run=compareMeasurement(ramp,model)
  assert.equal(run.metrics.matched,2)
  assert.equal(run.metrics.coveredUs,119)
  assert.equal(run.rows.at(-1).error,null)
  const ms=read('a,b\n0.000021,0\n0.001021,0',{offsetUs:-.021,timeUnit:'ms'})
  assert.deepEqual(ms.samples.map(p=>p.us),[0,1])
  const ns=read('a,b\n-1e3,0\n-2.5e2,0',{offsetUs:1,timeUnit:'ns'})
  assert.deepEqual(ns.samples.map(p=>p.us),[0,.75])
})

test('decimal gap limit remains inclusive beside a large clock value',()=>{
  assert.equal(measurementGapExceeded(1100.0004,1100.0005,.0001),false)
  assert.equal(measurementGapExceeded(1100.0004,1100.0004999999999,.0001),false)
  assert.equal(measurementGapExceeded(1100.0004,1100.0005000000003,.0001),true)
  assert.equal(measurementGapExceeded(.1,.20000000000000004,.1),true)
  assert.equal(measurementGapExceeded(-.4,-.3,.1),false)
})

test('subtract trigger from the original CSV precision even across unit conversions',()=>{
  for(const [timeUnit,a,b] of [
    ['us','1000000000.00000017','1000000000.01000017'],
    ['ms','+1000000.00000000017','1000000.00001000017'],
    ['s','1.00000000000000017E+3','1.00000000001000017e3'],
    ['ns','1000000000000.00017','1000000000010.00017']
  ]){
    const series=read('a,b\n'+a+',1\n'+b+',1',{timeUnit,offsetUs:-1e9,maxGapUs:.01})
    assert.deepEqual(series.samples.map(s=>s.us),[.00000017,.01000017])
    const metrics=compareMeasurement(series,model).metrics
    assert.equal(metrics.skippedGaps,0)
    close(metrics.coveredUs,.01)
  }
  const padded=read('a,b\n0e99999999,0\n1.'+'0'.repeat(50000)+',0',{offsetUs:1})
  assert.deepEqual(padded.samples.map(s=>s.us),[1,2])
  assert.throws(()=>read('a,b\n1.'+'1'.repeat(1024)+',0\n2,0',{offsetUs:1}),{code:'number',line:2})
})

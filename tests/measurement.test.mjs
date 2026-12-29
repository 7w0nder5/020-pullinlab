import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {DEFAULTS,csv,experiment} from '../src/lab.mjs'
import {MEASUREMENT_LIMIT,measurementTable,measurementNumber,readMeasurement,compareMeasurement,measurementDemo,measurementCsv} from '../src/measurement.mjs'

const model=experiment(DEFAULTS)
const example=measurementDemo()
const input=measurementTable(example)
const config=input.mapping
const read=(body,options={})=>readMeasurement(measurementTable(body),{...config,...options})
const close=(a,b,tolerance=1e-12)=>assert.ok(Math.abs(a-b)<tolerance,a+' vs '+b)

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
  for(const options of [{timeColumn:1},{timeColumn:-1},{valueColumn:2},{valueColumn:.5},
    {drive:'Step'},{timeUnit:'US'},{valueUnit:'pf'},{valueUnit:'toString'},{timeUnit:'__proto__'}])
    assert.throws(()=>read(example,options),{code:'mapping'})
  for(const offsetUs of [NaN,1e10,-Infinity])assert.throws(()=>read(example,{offsetUs}),{code:'offset'})
  assert.throws(()=>measurementTable('x'.repeat(MEASUREMENT_LIMIT+1)),{code:'size'})
  assert.throws(()=>measurementTable('a,b\n'+'1,1\n'.repeat(50001)),{code:'rows'})
})

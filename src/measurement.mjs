import {DEFAULTS,simulate} from './lab.mjs'

// The only two implicit mappings are exact contracts. Never infer units or
// column roles from substrings in a user's instrument header.
export const MEASUREMENT_LIMIT=2*1024*1024
const MEASUREMENT_ROWS=50000
const MEASUREMENT_TRACES='drive,time_us,voltage_V,x_over_gap,displacement_um,capacitance_fF,du_ds,energy_pJ,dissipation_pJ,drive_work_pJ,energy_residual_pJ,stop'
const MEASUREMENT_TIME={s:1e6,ms:1e3,us:1,ns:1e-3}
const MEASUREMENT_UNITS={
  um:['displacement','µm',1],nm:['displacement','µm',1e-3],m:['displacement','µm',1e6],
  fF:['capacitance','fF',1],pF:['capacitance','fF',1e3],F:['capacitance','fF',1e15],
  ratio:['fraction','x/g',1],percent:['fraction','x/g',0.01]
}

function measurementFail(code,line=0){
  throw Object.assign(new Error(code+(line?' @ '+line:'')),{code,line})
}
function measurementFields(record,line){
  if(!record||/[\x00-\x1f\x7f]/.test(record))measurementFail('record',line)
  if(!record.includes('"'))return record.split(',')
  const values=[]
  let i=0
  while(i<=record.length){
    let value=''
    if(record[i]==='"'){
      i++
      while(true){
        const end=record.indexOf('"',i)
        if(end===-1)measurementFail('record',line)
        value+=record.slice(i,end)
        i=end+1
        if(record[i]!=='"')break
        i++
        value+='"'
      }
      if(i<record.length&&record[i]!==',')measurementFail('record',line)
    }else{
      const end=record.indexOf(',',i)
      value=record.slice(i,end===-1?record.length:end)
      if(value.includes('"'))measurementFail('record',line)
      i+=value.length
    }
    values.push(value)
    if(values.length>32)measurementFail('width',line)
    i++
  }
  return values
}
export function measurementTable(body){
  if(typeof body!=='string'||body.length>MEASUREMENT_LIMIT||
      new TextEncoder().encode(body).length>MEASUREMENT_LIMIT)measurementFail('size')
  const lines=body.replace(/^\uFEFF/,'').split(/\r?\n/)
  if(lines.at(-1)==='')lines.pop()
  if(lines.length<3||lines.length>MEASUREMENT_ROWS+1)measurementFail('rows')
  const headers=measurementFields(lines[0],1)
  if(headers.length<2||headers.length>32||headers.some(h=>!h||h.length>128||h!==h.trim())||
     new Set(headers).size!==headers.length)measurementFail('header',1)
  const rows=[]
  for(let i=1;i<lines.length;i++){
    const fields=measurementFields(lines[i],i+1)
    if(fields.length!==headers.length)measurementFail('width',i+1)
    rows.push(fields)
  }
  const traces=headers.length===12&&headers.join(',')===MEASUREMENT_TRACES
  const standard=headers.length===2&&headers[0]==='time_us'&&headers[1]==='displacement_um'
  const mapping=traces||standard?{
    timeColumn:traces?1:0,valueColumn:traces?4:1,timeUnit:'us',valueUnit:'um',drive:'step',offsetUs:0
  }:null
  return {headers,rows,traces,mapping}
}

export function measurementNumber(field,line=0){
  const raw=field.trim()
  if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw))measurementFail('number',line)
  const n=Number(raw)
  if(!Number.isFinite(n)||(n===0&&/[1-9]/.test(raw.split(/[eE]/)[0])))measurementFail('number',line)
  return n
}

export function readMeasurement(table,mapping){
  const {headers,rows,traces}=table
  const {timeColumn,valueColumn,timeUnit,valueUnit,drive,offsetUs}=mapping
  if(![timeColumn,valueColumn].every(i=>Number.isInteger(i)&&i>=0&&i<headers.length)||
      timeColumn===valueColumn||!Object.hasOwn(MEASUREMENT_TIME,timeUnit)||
      !Object.hasOwn(MEASUREMENT_UNITS,valueUnit)||!['step','ramp'].includes(drive))measurementFail('mapping')
  if(!Number.isFinite(offsetUs)||Math.abs(offsetUs)>1e9)measurementFail('offset')
  const [quantity,unit,scale]=MEASUREMENT_UNITS[valueUnit]
  const samples=[]
  for(const [index,row] of rows.entries()){
    const line=index+2
    if(traces){
      if(!['step','ramp'].includes(row[0]))measurementFail('drive',line)
      if(row[0]!==drive)continue
    }
    const us=measurementNumber(row[timeColumn],line)*MEASUREMENT_TIME[timeUnit]+offsetUs
    const value=measurementNumber(row[valueColumn],line)*scale
    if(!Number.isFinite(us)||Math.abs(us)>1e9||!Number.isFinite(value)||Math.abs(value)>1e12)
      measurementFail('range',line)
    if(samples.length&&us<=samples.at(-1).us)measurementFail('order',line)
    samples.push({us,value,line})
  }
  if(samples.length<2)measurementFail('rows')
  return {drive,offsetUs,quantity,unit,samples}
}

// Compare at imported timestamps. Never hold a terminal event past the stop.
// The same displayed units and coordinates are used for the graph and metrics.
export function compareMeasurement(input,model){
  const {drive,offsetUs,quantity,unit,samples}=input
  const reference=model[drive].points.map(p=>({
    us:p.us,value:quantity==='displacement'?p.u*model.device.gapUm:
      quantity==='capacitance'?p.capacitanceFf:p.u
  }))
  const stop=reference.at(-1).us
  let cursor=0,matched=0,sum=0,squares=0,absolute=0,maxAbs=null,peakErrorUs=null
  const rows=samples.map(({us,value,line})=>{
    if(us<0||us>stop)return {line,us,value,simulation:null,error:null}
    while(reference[cursor+1].us<us)cursor++
    const left=reference[cursor],right=reference[cursor+1]
    const simulation=us===right.us?right.value:left.value+(right.value-left.value)*(us-left.us)/(right.us-left.us)
    const error=value-simulation
    matched++
    sum+=error
    squares+=error*error
    absolute+=Math.abs(error)
    if(maxAbs===null||Math.abs(error)>maxAbs){
      maxAbs=Math.abs(error)
      peakErrorUs=us
    }
    return {line,us,value,simulation,error}
  })
  const count=rows.length
  const metrics={drive,quantity,unit,count,matched,excluded:count-matched,offsetUs,
    startUs:rows[0].us,endUs:rows.at(-1).us,rmse:matched?Math.sqrt(squares/matched):null,
    mae:matched?absolute/matched:null,bias:matched?sum/matched:null,maxAbs,peakErrorUs}
  return {metrics,reference,rows}
}

export function measurementCsv(comparison){
  const {metrics,rows}=comparison
  const units={displacement:'um',capacitance:'fF',fraction:'x_over_gap'}
  const unit=units[metrics.quantity]
  const header='source_line,drive,shift_us,time_us,external_'+unit+',simulation_'+unit+',external_minus_simulation_'+unit+',matched'
  const lines=rows.map(p=>[p.line,metrics.drive,metrics.offsetUs,p.us,p.value,p.simulation,p.error,Number(p.error!==null)].join(','))
  return [header,...lines].join('\r\n')+'\r\n'
}

export function measurementDemo(){
  // One synthetic sample every eight displayed points. A deterministic 5 nm
  // displacement bias makes sign and unit checks reproducible without a file.
  const rows=simulate(DEFAULTS,'step').points.filter((p,i)=>i%8===0)
  return ['time_us,displacement_um',...rows.map(p=>p.us.toFixed(6)+','+
    (DEFAULTS.gapUm*p.u+0.005).toFixed(9))].join('\n')+'\n'
}

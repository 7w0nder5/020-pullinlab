// Fast, read-only consistency check. SciPy is only needed to regenerate the reference.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import {readFileSync,readdirSync} from 'node:fs'
import {posix} from 'node:path'
import {fileURLToPath} from 'node:url'
import {DEFAULTS} from '../src/lab.mjs'
import {prepareReadout,PHASES} from '../src/readout.mjs'
import {FRONTS,pairedAudit,pairedRows} from '../src/paired.mjs'
import {designCases,designScore,designIndex,DESIGN_COUNT,DESIGN_RESOLUTION} from '../src/design.mjs'
import {prepareCutoff,CUT_DELAYS,CUT_OUTCOMES,cutoffAlarm} from '../src/cutoff.mjs'
import {NOISE_RULES} from '../src/noise.mjs'
import {dischargeStudy,discharge} from '../src/discharge.mjs'
import {populationRecord,POP_WORDS,POPULATION_SIZE,populationIndex,phaseCount} from '../src/population.mjs'
import {readAtlas,compareAtlas,atlasId,DEFAULT_ATLAS,ATLAS_MAX_BYTES} from '../src/atlas.mjs'
import {unpackTx,UART_LENGTH} from '../src/uart.mjs'
import {beamStudy,beamGroups} from '../src/beam.mjs'
import {planSolve} from '../src/allocation.mjs'
import {readProofBundle,checkProof} from '../tools/proof-files.mjs'
import {WITNESS_EDITS,WITNESS_LENGTHS} from '../src/witness.mjs'
import {beamSpread} from '../src/beam-spread.mjs'
import {flexParameters,flexBasisData,flexFold} from '../src/flex.mjs'
import {flexInputs,flexProfile} from '../src/flex-study.mjs'
import {LESSONS} from '../src/lessons.mjs'
import {verifySupply} from './supply.mjs'
import {verifyRecovery} from './recovery.mjs'
import {verifyLink} from './link.mjs'
import {verifyFaults} from './faults.mjs'
import {verifyMeter} from './meter.mjs'
import {verifyLoading} from './loading.mjs'
import {verifyDual} from './dual.mjs'
import {verifyDecoder} from './decoder.mjs'
import {verifyBurst} from './burst.mjs'
import {verifyEnvelope} from './envelope.mjs'
import {verifyTube} from './tube.mjs'
import {verifyObserver} from './observer.mjs'
import {verifyDiagnosis} from '../diagnosis/sweep.mjs'
import {verifyStress} from './stress.mjs'
import {verifyPrefix} from './prefix.mjs'
import {verifySpectrum} from '../spectrum/audit.mjs'
import {verifyRing} from '../motion/audit.mjs'
import {verifyBarrier} from '../barrier/audit.mjs'
import {verifyRobust} from '../robust/audit.mjs'
import {verifyGuard} from '../guard/audit.mjs'
import {verifyFold} from '../fold/audit.mjs'
import {verifyPulse} from '../pulse/audit.mjs'
import {verifyPort} from '../port/audit.mjs'
import {verifyPacked} from '../packed/audit.mjs'
import {verifyGate} from '../gate/audit.mjs'
import {verifyDuration} from '../duration/audit.mjs'
import {verifyRatio} from '../ratio/audit.mjs'

const root=new URL('../',import.meta.url)
const bytes=path=>readFileSync(new URL(path,root))
const text=path=>bytes(path).toString('utf8')
const data=path=>JSON.parse(text(path))
const sha=()=>createHash('sha256')
const digest=b=>sha().update(b).digest('hex')

function verifyInputs(){
  const archive=data('validation/paired-reference.json')
  const grid=data('validation/study.json')
  const study=data('validation/paired.json')
  const phases=data('validation/phases.json')
  assert.deepEqual(study.defaults,DEFAULTS)
  assert.deepEqual(study.fronts,FRONTS)
  assert.equal(study.phases,PHASES)
  assert.equal(grid.rows.length,186)
  assert.equal(phases.traces.length,372)
  assert.equal(study.traces.length,372)
  assert.deepEqual(Object.keys(archive.sourceSha256).sort(),[
    'src/lab.mjs','src/paired.mjs','src/readout.mjs','tools/paired.mjs',
    'validation/paired.json','validation/study.json'])
  for(const [path,hash] of Object.entries(archive.sourceSha256))
    assert.equal(digest(bytes(path)),hash,'Stale paired reference for '+path)
  const reference=archive.result
  assert.equal(reference.traces.length,study.traces.length)
  assert.equal(reference.summaries.length,16)
  const verdicts=Array.from({length:16},(_,i)=>pairedRows(study,i+1))
  const allCodes=sha(), allTrips=sha()
  let codes=0, cases=0, maxTimeDelta=0
  for(const [id,trace] of study.traces.entries()){
    const {drive,voltagePct,dampingMilli,hitUs,ranges}=trace
    const other=reference.traces[id]
    const row=grid.rows[id>>1]
    const idFields=[drive,voltagePct,dampingMilli]
    assert.deepEqual(idFields,[id%2?'ramp':'step',row.voltagePct,row.dampingMilli])
    for(const t of [other,phases.traces[id]])
      assert.deepEqual([t.drive,t.voltagePct,t.dampingMilli],idFields)
    assert.equal(digest(JSON.stringify(ranges)),other.compressedRangesSha256)
    assert.equal(hitUs===null,other.hitUs===null)
    assert.equal(hitUs!==null,phases.traces[id].hit)
    assert.equal(hitUs,row[drive+'HitUs'])
    if(hitUs!==null)maxTimeDelta=Math.max(maxTimeDelta,Math.abs(hitUs-other.hitUs))
    const measure=prepareReadout({...DEFAULTS,voltagePct,dampingMilli},drive)
    const localCodes=sha()
    for(const front of FRONTS){
      const result=measure(front)
      assert.equal(result.hitUs,hitUs)
      const count=result.phases.reduce((sum,p)=>sum+p.samples.length,0)
      assert.equal(count,other.clockTicks)
      const buffer=Buffer.alloc(2*count)
      for(const {phase,samples} of result.phases)for(let i=0;i<samples.length;i++)
        buffer.writeUInt16LE(samples[i].code,2*(PHASES*i+phase))
      localCodes.update(buffer)
      allCodes.update(buffer)
      codes+=count
    }
    assert.equal(localCodes.digest('hex'),other.codesSha256,'ADC mismatch at trace '+id)
    // Python records integer-valued times with a trailing .0 in its JSON digest.
    const matrix=verdicts.map(iterator=>Array.from({length:PHASES},(_,phase)=>{
      const next=iterator.next().value
      assert.equal(next.trace,trace)
      assert.equal(next.phase,phase)
      cases+=next.times.length
      return '['+next.times.map(t=>Number.isInteger(t)?t+'.0':String(t)).join(',')+']'
    }))
    const payload='['+matrix.map(rows=>'['+rows.join(',')+']').join(',')+']'
    assert.equal(digest(payload),other.firstAlarmsSha256,'First alarm mismatch at trace '+id)
    allTrips.update(payload)
  }
  assert.ok(verdicts.every(it=>it.next().done))
  assert.ok(maxTimeDelta<1e-5)
  assert.equal(reference.comparison.compressedRangeMismatches,0)
  assert.equal(allCodes.digest('hex'),reference.hashes.allIndependentCodesSha256)
  assert.equal(allTrips.digest('hex'),reference.hashes.allFirstAlarmsSha256)
  assert.deepEqual(reference.coverage,{traces:372,fronts:4,phases:32,holdSettings:16,
    sequences:47616,tracePhaseHoldVerdicts:cases,clockCodes:codes})
  for(let i=0;i<16;i++)assert.deepEqual(pairedAudit(study,i+1),reference.summaries[i])
  return {codes,cases,maxTimeDelta}
}

function verifyDesign(){
  const study=data('validation/design.json')
  const proof=data('validation/design-reference.json')
  assert.equal(study.resolution,DESIGN_RESOLUTION)
  assert.equal(proof.studySha256,digest(bytes('validation/design.json')))
  const pairs=data('validation/paired-reference.json').result.traces
  let clocks=0,sequences=0
  for(const group of ['tuning','holdout']){
    const other=proof.groups[group]
    const cases=[...designCases(group)]
    assert.equal(other.traces.length,cases.length)
    assert.equal(other.hits,study[group].hits)
    assert.equal(other.clears,study[group].clears)
    assert.equal(other.hits+other.clears,PHASES*cases.length)
    sequences+=FRONTS.length*(other.hits+other.clears)
    let count=0
    for(const [i,{voltagePct,dampingMilli,drive}] of cases.entries()){
      const t=other.traces[i]
      assert.deepEqual([voltagePct,dampingMilli,drive],[t.voltagePct,t.dampingMilli,t.drive])
      if(group==='tuning')assert.equal(t.codesSha256,pairs[i].codesSha256)
      const measure=prepareReadout({...DEFAULTS,voltagePct,dampingMilli},drive,DESIGN_RESOLUTION)
      const hash=sha()
      for(const front of FRONTS){
        const {phases}=measure(front)
        const n=phases.reduce((sum,p)=>sum+p.samples.length,0)
        const buffer=Buffer.alloc(2*n)
        for(const {phase,samples} of phases)for(let j=0;j<samples.length;j++)
          buffer.writeUInt16LE(samples[j].code,2*(PHASES*j+phase))
        count+=n
        hash.update(buffer)
      }
      assert.equal(hash.digest('hex'),t.codesSha256,group+' ADC mismatch at '+i)
    }
    assert.equal(count,other.codes)
    clocks+=count
  }
  return {designCodes:clocks,designSequences:sequences,designDecisions:sequences*DESIGN_COUNT}
}

function verifyExperiments(files,hardware){
  const replay=data('validation/rules.json')
  const reference=data('validation/noise-reference.json')
  for(const record of [replay,reference]){
    assert.ok(Object.keys(record.sourceSha256).length>0)
    for(const [name,hash] of Object.entries(record.sourceSha256)){
      assert.ok(files.has(name),'Unlisted experiment source '+name)
      assert.equal(digest(bytes(name)),hash,'Stale experiment reference for '+name)
    }
  }
  const {functionalResults:r,runMetadata}=replay
  const held=data('validation/design.json').holdout
  assert.deepEqual(r.front,FRONTS[3])
  assert.deepEqual([r.profile,r.leadUs,r.hitFramesPerRule,r.clearFramesPerRule],[3,.625,held.hits,held.clears])
  assert.equal(r.mismatches,0)
  assert.equal(r.rtl.mismatches,0)
  assert.deepEqual(runMetadata.genericNetlist.result,r.rtl)
  assert.equal(runMetadata.genericNetlist.sha256,hardware.runMetadata.netlistSha256)
  assert.deepEqual(r.scores.map(s=>[s.threshold,s.n]),[[1504,1],[1696,1]])
  for(const s of r.scores){
    const {index,...expected}=designScore(held,r.profile,r.leadUs,designIndex(s.threshold,s.n))
    assert.deepEqual(s,{...expected,frames:held.hits+held.clears,archivedMatch:true})
  }
  const noise=data('validation/noise.json')
  const result=reference.result
  assert.equal(result.coverage.rawCodes*r.scores.length,r.rtl.validInputs)
  assert.deepEqual([result.coverage.sequences,result.coverage.hits,result.coverage.clears],[9920,4512,5408])
  const near=(a,b)=>assert.ok(Math.abs(a-b)<5e-9,'Noise reference mismatch')
  assert.equal(result.rows.length,60)
  assert.equal(noise.rows.length,60)
  assert.equal(result.examples.length,4)
  assert.equal(noise.examples.length,4)
  for(const [i,row] of result.rows.entries()){
    const item=noise.rows[i]
    for(const k of ['threshold','n','amplitude','retention','ambiguous'])assert.equal(row[k],item[k])
    for(const k of ['onTime','late','miss','falseAlarm'])near(row[k],item[k])
    near(row.onTime+row.late+row.miss,held.hits)
  }
  for(const [i,row] of result.examples.entries()){
    const item=noise.examples[i]
    for(const k of ['voltagePct','dampingMilli','drive','phase','amplitude','hit'])assert.equal(row[k],item[k])
    for(let j=0;j<3;j++)near(row.values[j],item.values[j])
    near(row.spread,item.spread)
  }
  return {noiseRows:result.rows.length,ruleCycles:r.rtl.cycles}
}

function verifyCutoff(files){
  const {result,sourceSha256}=data('validation/cutoff-reference.json')
  const study=data('validation/cutoff.json')
  for(const [name,hash] of Object.entries(sourceSha256)){
    assert.ok(files.has(name))
    assert.equal(digest(bytes(name)),hash,'Stale cut-off evidence for '+name)
  }
  assert.deepEqual(result.rows,study.rows)
  assert.deepEqual(result.coverage,{cases:310,phases:32,rules:4,delays:10,classifications:396800,
    hits:study.hits,clears:study.clears})
  assert.equal(result.comparison.maxOutcomeCountDifference,0)
  assert.equal(result.comparison.exampleMismatches,0)
  // Aggregate counts can hide pairs of errors. Compare each class in the
  // independent reference order (rule before phase within each physical run).
  const record=Buffer.alloc(4*result.coverage.classifications)
  let i=0
  for(const {drive,...inputs} of designCases('holdout')){
    const {motion,series,replay}=prepareCutoff({...DEFAULTS,...inputs},drive)
    for(let rule=0;rule<NOISE_RULES.length;rule++)for(let phase=0;phase<PHASES;phase++){
      const alarm=cutoffAlarm(series,phase,rule)
      for(const [j,delay] of CUT_DELAYS.entries()){
        const trial=motion.evaluate(alarm,delay)
        record[i++]=rule
        record[i++]=j
        record[i++]=phase
        record[i++]=CUT_OUTCOMES.indexOf(trial.outcome)
      }
    }
    if(inputs.voltagePct===98 && inputs.dampingMilli===5 && drive==='step'){
      const other=result.special.independent
      const runs=[0,32,64].map(delay=>replay(3,{rule:0,delay}))
      assert.deepEqual(runs.map(r=>r.outcome),other.outcomes)
      const current={alarmUs:runs[1].alarmUs,cutUs:runs[1].cutUs,openHitUs:motion.open.hitUs,
        controlledHitUs:runs[1].hitUs,delay0CoastPeak:runs[0].coastPeak}
      for(const [k,value] of Object.entries(current))assert.ok(Math.abs(other[k]-value)<8e-8,k)
    }
  }
  assert.equal(i,record.length)
  assert.equal(digest(record),result.hashes.classificationSha256,'Switch-off outcome mismatch')
  return {cutoffClassifications:i/4}
}

function verifyController(files){
  const {sourcesSha256,coverage,functionalResults:r}=data('validation/cutoff_hw.json')
  for(const [name,hash] of Object.entries(sourcesSha256)){
    assert.ok(files.has(name))
    assert.equal(digest(bytes(name)),hash,'Stale cutoff hardware evidence for '+name)
  }
  assert.equal(r.formalProofs,2)
  assert.equal(r.mismatches,0)
  assert.deepEqual(coverage.delays,[0,1,32,64,256])
  const {cycles,validInputs,directedCycles,realCycles,realCases}=coverage
  assert.ok(directedCycles>0 && cycles===directedCycles+realCycles)
  assert.deepEqual(r.rtl,{cycles,validInputs,mismatches:0})
  assert.deepEqual(r.genericNetlist,r.rtl)
  assert.deepEqual(realCases.map(item=>[item.alarmTick,item.cutTick,item.outcome]),[
    [323,323,'averted'],[323,355,'coastHit'],[323,null,'lateCommand'],
    [null,null,'noAlarm'],[null,null,'quiet'],[323,null,'lateCommand']])
  return {controllerCycles:cycles}
}

function verifyDischarge(files){
  const {sourceSha256,result}=data('validation/discharge-reference.json')
  for(const [name,hash] of Object.entries(sourceSha256)){
    assert.ok(files.has(name))
    assert.equal(digest(bytes(name)),hash,'Stale discharge reference for '+name)
  }
  const flags=[]
  const study=dischargeStudy(1024,hit=>flags.push(Number(hit)))
  assert.deepEqual(study,data('validation/discharge.json'))
  assert.equal(flags.length,98976)
  assert.equal(result.coverage.flags,flags.length)
  assert.equal(result.coverage.actualCuts,study.cuts)
  assert.deepEqual(result.rows,study.rows)
  assert.equal(result.flagStreamSha256,digest(Buffer.from(flags)))
  const {source,runs}=result.special
  const {motion,replay}=prepareCutoff({...DEFAULTS,dampingMilli:5,voltagePct:98},'step')
  assert.equal(source.alarmTick,323)
  assert.equal(runs.length,8)
  const compared=new Set()
  for(const ref of runs){
    const delay=ref.cutTick-source.alarmTick
    assert.ok([0,16].includes(delay) && [4,16,32,64].includes(ref.rcTicks) && ref.shuntPct===25)
    compared.add(delay+'/'+ref.rcTicks)
    const trial=replay(3,{rule:0,delay})
    const r=discharge(motion,trial,{rcTicks:ref.rcTicks,shuntPct:ref.shuntPct})
    const last=r.points.at(-1)
    assert.equal(ref.hitUs===null,r.hitUs===null)
    const current={cutUs:trial.cutUs,peak:r.peak,peakUs:r.peakUs,initialChargeNormalized:r.initial.q0,
      finalChargeNormalized:last.chargeFc/(motion.d.c0fF*motion.d.vpi),
      mechanicalDissipation:last.damping,resistorDissipation:last.resistor}
    if(r.hitUs!==null)current.hitUs=r.hitUs
    for(const [key,value] of Object.entries(current))assert.ok(Math.abs(value-ref[key])<1e-7,key)
    assert.ok(Math.abs(ref.energyBalance)<2e-9 && r.worstBalance<1e-8)
  }
  assert.equal(compared.size,8)
  return {dischargeFlags:flags.length}
}

function verifyStepGrid(files){
  const step=data('validation/population-step.json')
  assert.deepEqual([step.start,step.count,step.records,step.words],[0,32,8192,8192*POP_WORDS])
  assert.deepEqual(step.schemas.map(s=>s.resolution),[1024,2048,2048])
  for(const schema of step.schemas){
    assert.equal(schema.words,POP_WORDS)
    assert.equal(schema.size,256)
    for(const [path,hash] of Object.entries(schema.sourceSha256)){
      assert.ok(files.has(path))
      assert.equal(digest(bytes(path)),hash,'Stale step comparison '+path)
    }
  }
  assert.deepEqual(step.differences,[])
  assert.equal(step.blocks.length,32)
  for(const triple of [step.sha256,...step.blocks]){
    assert.equal(triple.length,3)
    assert.equal(new Set(triple).size,1)
    assert.match(triple[0],/^[a-f0-9]{64}$/)
  }
  // Recalculate the first 256 records on every quick audit.
  const buffer=Buffer.alloc(256*POP_WORDS*4)
  let pos=0
  for(let id=0;id<256;id++)for(const word of populationRecord(id)){
    buffer.writeUInt32LE(word,pos)
    pos+=4
  }
  assert.equal(digest(buffer),step.blocks[0][0])
  return {stepRecords:step.records,recomputedStepRecords:256}
}

function verifyAtlas(files){
  const saved=data('validation/atlas.json')
  assert.equal(saved.format,'PullInLab/atlas/1')
  assert.deepEqual([saved.records,saved.words,saved.blocks.length],[POPULATION_SIZE,POPULATION_SIZE*POP_WORDS,1024])
  const input=bytes('validation/atlas.gz')
  assert.equal(digest(input),saved.archiveSha256)
  const atlas=readAtlas(gunzipSync(input,{maxOutputLength:ATLAS_MAX_BYTES}))
  for(const hashes of [saved.sourcesSha256,...saved.schemas.map(s=>s.sourceSha256)])
    for(const [name,hash] of Object.entries(hashes)){
      assert.ok(files.has(name),name)
      assert.equal(digest(bytes(name)),hash,name)
    }
  const step=data('validation/population-step.json')
  assert.deepEqual(saved.schemas,[step.schemas[0],step.schemas[2],step.schemas[1],{...step.schemas[2],resolution:4096}])
  assert.deepEqual(saved.blocks.slice(0,32),step.blocks.map(b=>b[0]))
  const raw=Buffer.alloc(saved.words*4)
  const origins=Uint32Array.from({length:POPULATION_SIZE},(_,k)=>atlasId(k)*POP_WORDS*4)
  const col=new Uint32Array(POPULATION_SIZE)
  const unique=new Set()
  for(let j=0;j<POP_WORDS;j++){
    atlas.expand(j,col)
    for(let i=0;i<POPULATION_SIZE;i++){
      raw.writeUInt32LE(col[i],origins[i]+4*j)
      unique.add(col[i])
    }
  }
  assert.equal(digest(raw),saved.rawSha256)
  assert.equal(unique.size,saved.uniqueWords)
  assert.equal(Math.max(...[...unique].map(v=>phaseCount(v^((v<<1)|(v>>>31))))),saved.maxCircularEdges)
  const block=256*POP_WORDS*4
  saved.blocks.forEach((hash,i)=>assert.equal(digest(raw.subarray(i*block,(i+1)*block)),hash))
  const open=atlas.expand(0)
  assert.equal(open.reduce((sum,v)=>sum+v,0),saved.openStops)
  const slots=new Set()
  for(const score of saved.scores){
    const {rule,delay,load}=score
    const idx=populationIndex(rule,delay,load)
    slots.add(idx.stop)
    const a=atlas.expand(idx.alarm),c=atlas.expand(idx.cut),s=atlas.expand(idx.stop)
    let alarm=0,cut=0,stopped=0,after=0,induced=0,averted=0
    for(let i=0;i<POPULATION_SIZE;i++){
      if((c[i]&~a[i])||((open[i]?~s[i]:s[i])&~c[i]))throw Error('Control mask mismatch at '+atlasId(i))
      alarm+=phaseCount(a[i])
      cut+=phaseCount(c[i])
      const hits=phaseCount(s[i])
      stopped+=hits
      after+=phaseCount(s[i]&c[i])
      if(open[i])averted+=PHASES-hits
      else induced+=hits
    }
    assert.deepEqual({rule,delay,load,alarm,cut,stopped,after,induced,averted},score)
  }
  assert.equal(slots.size,64)
  assert.equal(saved.scores.length,64)
  const pairs=[]
  for(let left=0;left<4;left++)for(let right=left+1;right<4;right++){
    const {cells}=compareAtlas(atlas,{...DEFAULT_ATLAS,left,right})
    for(const cell of cells)pairs.push({left,right,...cell})
  }
  assert.deepEqual(pairs,saved.pairs)
  return {atlasRecords:saved.records,controlOutcomes:saved.records*PHASES*slots.size,atlasPairs:pairs.length}
}

function verifyBoard(files){
  const impl=data('fpga/implementation.json')
  assert.deepEqual(impl.generation,data('fpga/generation.json'))
  assert.deepEqual([impl.offlineOnly,impl.physicalBoardTested,impl.serialOrUsbAccessed],[true,false,false])
  assert.deepEqual(impl.target.pins,{CLK:35,TX:9})
  for(const [path,hash] of Object.entries(impl.sourcesSha256)){
    assert.ok(files.has(path),path)
    assert.equal(digest(bytes(path)),hash,path)
  }
  const {rtl,genericNetlist,routes}=impl.results
  for(const run of [rtl,genericNetlist])
    assert.deepEqual([run.frames,run.bytes,run.fieldErrors,run.mismatches],[5120,81928,0,0])
  assert.equal(digest(bytes('fpga/expected.bin')),impl.generation.expectedSha256)
  assert.deepEqual(routes.map(r=>r.seed),[1,2,3])
  for(const row of routes){
    assert.equal(row.constraintMHz,12)
    assert.ok(row.achievedMHz>=row.constraintMHz)
    for(const [ext,key] of [['bin','bitstreamSha256'],['asc','ascSha256'],['json','reportSha256']]){
      assert.match(row[key],/^[a-f0-9]{64}$/)
      assert.equal(impl.artifactsSha256['out/fpga/seed-'+row.seed+'.'+ext],row[key])
    }
  }
  const timing=data('validation/uart.json')
  const reference=data('validation/uart-reference.json')
  assert.equal(timing.tickDifferences,0)
  assert.equal(timing.netlistSha256,impl.results.synthesis.netlistSha256)
  for(const hashes of [timing.sourceSha256,reference.sourcesSha256])
    for(const [path,hash] of Object.entries(hashes)){
      assert.ok(files.has(path),path)
      assert.equal(digest(bytes(path)),hash,path)
    }
  const raw=gunzipSync(bytes('validation/uart-edges.gz'),{maxOutputLength:UART_LENGTH*20})
  assert.equal(digest(raw),timing.edgeSha256)
  const capture=unpackTx(raw)
  assert.deepEqual(Buffer.from(capture.bytes),bytes('fpga/expected.bin'))
  assert.deepEqual([capture.starts[0],capture.starts.at(-1),capture.edges.at(-1),capture.edges.length],
    [timing.firstStart,timing.lastStart,timing.lastEdge,timing.transitions])
  assert.equal(reference.rows.length,64)
  assert.equal(new Set(reference.rows.map(r=>r.errorPpm+'/'+r.phase)).size,64)
  return {fpgaFrames:rtl.frames,fpgaRouteSeeds:routes.length,uartEdges:timing.transitions,
    uartByteChecks:reference.rows.length*UART_LENGTH}
}

function verifyBeam(files){
  const input=data('data/processed/beam-2012.json')
  const reference=data('validation/beam-reference.json')
  assert.deepEqual(Object.keys(reference.sourcesSha256).sort(),['data/processed/beam-2012.json','validation/beam.py'])
  for(const [name,hash] of Object.entries(reference.sourcesSha256)){
    assert.ok(files.has(name),name)
    assert.equal(digest(bytes(name)),hash,name)
  }
  const {groups,models}=beamStudy(input)
  assert.equal(groups.length,9)
  assert.equal(models.length,5)
  const near=(x,y,tol)=>assert.ok(Number.isFinite(y)&&Math.abs(x-y)<tol,x+' versus '+y)
  for(const [i,g] of groups.entries()){
    assert.equal(g.volts.length,5)
    near(g.mean,reference.mean[i],1e-12)
    near(g.sd,reference.sd[i],1e-12)
  }
  for(const [i,m] of models.entries()){
    const r=reference.models[i]
    assert.equal(m.model,r.model)
    assert.equal(m.held.length,9)
    near(m.rmse,r.rmse,1e-7)
    for(const [j,row] of m.held.entries())near(row.prediction,r.held[j].prediction,1e-7)
  }
  const spread=beamSpread(input)
  for(const key of ['count','histogram','first','minId','maxId','stressMinId','stressMaxId','invalidYoung','invalidStress'])
    assert.deepEqual(spread[key],reference.spread[key],key)
  for(const key of ['youngGpa','stressMpa'])
    spread[key].forEach((v,i)=>near(v,reference.spread[key][i],2e-6))
  assert.equal(spread.count,5**9)
  return {beamReadings:groups.flatMap(g=>g.volts).length,beamHeld:models.flatMap(m=>m.held).length,
    repeatSelections:spread.count,negativeModuli:spread.invalidYoung.length}
}

function verifyFlex(files){
  const ref=data('validation/flex-reference.json')
  const beam=data('validation/beam-reference.json')
  assert.deepEqual(Object.keys(ref.sourcesSha256).sort(),
    ['data/processed/beam-2012.json','validation/beam-reference.json','validation/flex.py'])
  for(const [name,hash] of Object.entries(ref.sourcesSha256)){
    assert.ok(files.has(name),name)
    assert.equal(digest(bytes(name)),hash,name)
  }
  assert.equal(ref.rows.length,18)
  assert.deepEqual(ref.halfDomain,Array.from({length:33},(_,i)=>i/64))
  const basis=flexBasisData(12)
  let maxDifferenceV=0
  for(const [i,r] of flexInputs(beam,ref).entries()){
    assert.equal(r.model,i<9?'stress':'stretch')
    assert.equal(r.lengthUm,220+10*(i%9))
    const row=ref.rows[i]
    assert.ok(row.boundary<1e-8&&row.residual<=2e-8&&row.deltaV<1e-6)
    const p=flexParameters(r.lengthUm,r.youngGpa,r.stressMpa,r.model==='stretch')
    const fold=flexFold(basis,p)
    assert.ok(Math.abs(fold.even)<1e-9&&fold.odd>0&&fold.ddLoad<0)
    maxDifferenceV=Math.max(maxDifferenceV,Math.abs(fold.voltage-r.voltage))
    const shape=flexProfile(fold)
    for(let j=0;j<33;j++){
      assert.ok(Math.abs(shape[j].w-row.profile[j])<2e-10)
      assert.ok(Math.abs(shape[j].neutral-row.neutral[j])<1e-8)
    }
  }
  assert.ok(maxDifferenceV<1e-9)
  return {beamFolds:ref.rows.length,beamShapeSamples:ref.rows.length*33,maxDifferenceV}
}

function verifyRefit(files){
  const groups=beamGroups(data('data/processed/beam-2012.json'))
  const {studies,scenarios}=data('validation/refit.json')
  const direct=data('validation/refit-reference.json')
  const plans=data('validation/allocation-reference.json')
  assert.equal(studies.length,14)
  assert.equal(studies.flatMap(s=>s.held).length,126)
  assert.equal(scenarios.length,20)
  for(const ref of [direct,plans]){
    assert.equal(Object.keys(ref.sourcesSha256).length,4)
    for(const [name,hash] of Object.entries(ref.sourcesSha256)){
      assert.ok(files.has(name),name)
      assert.equal(digest(bytes(name)),hash,name)
    }
  }
  assert.deepEqual(direct.rows.map(r=>r.model),['stress','stretch'])
  for(const r of direct.rows){
    const study=studies.find(s=>s.order===12&&s.model===r.model)
    assert.ok(Math.abs(study.rmse-r.rmse)<1e-8)
    assert.equal(r.fits.length,10)
    for(const [i,fit] of r.fits.entries()){
      assert.equal(fit.omit,i-1)
      const actual=i===0?study.full:study.held[i-1]
      assert.ok(Math.abs(actual.youngGpa-fit.youngGpa)<5e-5)
      assert.ok(Math.abs(actual.stressMpa-fit.stressMpa)<1e-6)
      if(i>0)assert.ok(Math.abs(actual.prediction-fit.prediction[0])<1e-7)
    }
  }
  const raw=gunzipSync(bytes('validation/allocation-scores.gz'),{maxOutputLength:48620*8})
  assert.equal(digest(raw),plans.scoresSha256)
  assert.equal(raw.length,48620*8)
  assert.deepEqual(plans.results.map(r=>r.noise),['equal','observed'])
  let offset=0,maximumPlanError=0
  for(const r of plans.results){
    const p=planSolve(scenarios,groups,r.noise,v=>{
      maximumPlanError=Math.max(maximumPlanError,Math.abs(v-raw.readDoubleLE(offset)))
      offset+=8
    })
    for(const [i,row] of p.frontier.entries()){
      const expected=r.frontier[i]
      assert.deepEqual(row.counts,expected.counts)
      assert.equal(row.ties,expected.ties)
      assert.equal(row.feasible,expected.feasible)
    }
  }
  assert.equal(offset,raw.length)
  assert.ok(maximumPlanError<1e-8)
  return {refitStudies:studies.length,measurementScores:offset/8,maximumPlanError}
}

function verifyWitness(files){
  const {report,evidence}=readProofBundle()
  const proof=checkProof(report,evidence)
  const edits=data('validation/witness-edits.json')
  for(const hashes of [report.sourceSha256,edits.sourcesSha256]){
    for(const [name,hash] of Object.entries(hashes)){
      assert.ok(files.has(name),name)
      assert.equal(digest(bytes(name)),hash,name)
    }
  }
  for(const name of files)if(name.startsWith('proof/'))assert.ok(Object.hasOwn(report.sourceSha256,name),name)
  assert.deepEqual(edits.actions,WITNESS_EDITS)
  assert.equal(edits.mismatches,0)
  assert.deepEqual(edits.traces.map(t=>t.trace),Object.keys(WITNESS_LENGTHS))
  const raw=gunzipSync(bytes('validation/witness-rtl.gz'),{maxOutputLength:12000000})
  let offset=0
  for(const t of edits.traces){
    const length=WITNESS_LENGTHS[t.trace]
    assert.equal(t.runs,1+(length-1)*WITNESS_EDITS.length)
    assert.equal(t.ticks,t.runs*length)
    const end=offset+t.ticks*6
    assert.equal(digest(raw.subarray(offset,end)),t.sha256)
    offset=end
  }
  assert.equal(offset,raw.length)
  for(const key of ['runs','ticks','mutantDifferences','distinguishingRuns'])
    assert.equal(edits.totals[key],edits.traces.reduce((sum,r)=>sum+r[key],0))
  return {...proof,witnessRuns:edits.totals.runs,witnessRtlTicks:edits.totals.ticks,
    detectingRuns:edits.totals.distinguishingRuns}
}

function verifyDistribution(){
  const paths=text('tools/distribution.txt').split(/\r?\n/).map(s=>s.trim()).filter(s=>s&&!s.startsWith('#'))
  const files=new Set(paths)
  const hardware=data('validation/threshold.json')
  assert.equal(hardware.functionalResults.formalProofs,2)
  assert.equal(hardware.functionalResults.mismatches,0)
  for(const [name,hash] of Object.entries(hardware.sourcesSha256)){
    assert.ok(files.has(name),'Missing hardware dependency '+name)
    assert.equal(digest(bytes(name)),hash,'Stale threshold evidence for '+name)
  }
  const {cycles,validInputs,compatibilityCycles,compatibilityValidInputs}=hardware.coverage
  for(const key of ['rtl','genericNetlist','fixed1536Compatibility']){
    const [ticks,valid]=key==='fixed1536Compatibility'?[compatibilityCycles,compatibilityValidInputs]:[cycles,validInputs]
    assert.ok(ticks>=valid && valid>0)
    assert.deepEqual(hardware.functionalResults[key],{cycles:ticks,validInputs:valid,mismatches:0})
  }
  assert.equal(paths.length,files.size,'Duplicate archive member')
  for(const path of paths){
    const parts=path.split('/')
    assert.ok(!parts.includes('..') && !parts.includes('.') && !parts.includes(''))
    const directory=fileURLToPath(new URL('./'+posix.dirname(path)+'/',root))
    assert.ok(readdirSync(directory).includes(posix.basename(path)),'Missing exact file '+path)
  }
  for(const dir of ['src','tests','web','tools','validation','examples','docs','rtl','fpga','proof','link','integrity','decoder','observer','diagnosis','stress','spectrum','motion','barrier','robust','guard','fold','pulse','port','packed','gate','duration','ratio']){
    for(const entry of readdirSync(new URL(dir+'/',root),{withFileTypes:true})){
      if(entry.isFile() && !entry.name.startsWith('.'))
        assert.ok(files.has(dir+'/'+entry.name),'Unlisted distribution file '+dir+'/'+entry.name)
    }
  }
  let links=0
  const html=text('docs/index.html')
  const browser=data('validation/browser.json')
  assert.equal(browser.htmlSha256,digest(bytes('docs/index.html')),'Rerun Edge checks, then review out/browser.json')
  const shell=data('validation/shell-browser.json')
  const measurement=data('validation/measurement-browser.json')
  const report=data('validation/report-browser.json')
  for(const record of [shell,measurement,report]){
    assert.equal(record.htmlSha256,browser.htmlSha256,'Browser checks must cover the same page')
    assert.equal(record.edge,browser.edge,'Browser checks must use the same Edge build')
  }
  for(const record of [shell,measurement]){
    assert.equal(record.offline,true)
    assert.deepEqual(record.errors,[])
  }
  for(const feature of ['history','baseline','expanded','mobile'])assert.equal(shell[feature],true)
  assert.equal(new Set(shell.widths).size,14)
  assert.equal(shell.layouts.length,shell.widths.length*browser.languages.length)
  for(const lang of browser.languages){
    for(const width of shell.widths)
      assert.ok(shell.layouts.some(([l,w,h])=>l===lang&&w===width&&h>0))
    const entry=measurement.cases.find(c=>c.language===lang)
    assert.equal(entry.travelRoundTrip,true)
    assert.equal(entry.synthetic.source,'synthetic')
    assert.equal(entry.synthetic.matched,14)
    assert.ok(Math.abs(entry.synthetic.rmse-0.005)<1e-9)
    assert.ok(Math.abs(entry.synthetic.timeRmse-0.00753324706739)<1e-10)
    assert.equal(entry.synthetic.coveredUs,8.125)
    assert.equal(entry.synthetic.largestGapUs,0.625)
    assert.equal(entry.synthetic.skippedGaps,0)
    assert.equal(entry.synthetic.timePeakUs,7.8125)
    assert.equal(entry.mapped.source,'file')
    assert.equal(entry.mapped.matched,3)
  }
  assert.equal(report.sections,46)
  assert.deepEqual(report.languages,browser.languages)
  assert.deepEqual(report.widths,[1400,390])
  assert.equal(report.htmlPngBytes.length,2)
  for(const [htmlSize,pngSize] of report.htmlPngBytes)assert.ok(htmlSize>pngSize&&pngSize>0)
  assert.deepEqual(browser.languages,['zh-CN','en'])
  assert.deepEqual(browser.errors,[])
  assert.equal(new Set(browser.widths).size,13)
  assert.equal(browser.exerciseCount,LESSONS.length)
  for(const key of ['offline','pairedCsvMatches','projectRoundTrip','fragmentReplay','keyboardNavigation',
    'focusNavigation','topicFilters','legacyProject','exerciseReplay','exerciseUndo','supplyReplay','supplyCsvMatches',
    'recoveryReplay','recoveryCsvMatches',
    'linkReplay','linkCsvMatches','linkDeferredNavigation',
    'faultReplay','faultCsvMatches',
    'meterReplay','meterCsvMatches','loadingReplay','loadingCsvMatches','dualReplay','dualCsvMatches','decoderReplay','decoderCsvMatches','burstReplay','burstCsvMatches','envelopeReplay','envelopeCsvMatches','tubeReplay','tubeCsvMatches','observerReplay','observerCsvMatches','diagnosisReplay','diagnosisCsvMatches','enduranceReplay','enduranceCsvMatches','spectrumReplay','spectrumCsvMatches','ringReplay','ringCsvMatches','barrierReplay','barrierCsvMatches','robustReplay','robustCsvMatches','guardReplay','guardCsvMatches','foldReplay','foldCsvMatches','pulseReplay','pulseCsvMatches','portReplay','portCsvMatches','packedReplay','packedCsvMatches','gateReplay','gateCsvMatches','durationReplay','durationCsvMatches','ratioReplay','ratioCsvMatches','notebookReplay','notebookCsvMatches','routeNavigation','pairedEndurance','prefixReplay',
    'designCsvMatches','designReplay','noiseCsvMatches','noiseReplay','cutoffCsvMatches','cutoffReplay',
    'dischargeCsvMatches','dischargeReplay','comparisonCsvMatches','comparisonReplay',
    'sensitivityCsvMatches','sensitivityReplay','atlasCsvMatches','atlasReplay','uartCsvMatches','uartReplay',
    'beamCsvMatches','repeatCsvMatches','beamReplay','repeatReplay','flexCsvMatches','flexReplay','uniqueIds',
    'refitCsvMatches','planCsvMatches','refitReplay','planReplay','witnessCsvMatches','witnessReplay'])
    assert.equal(browser[key],true,key)
  assert.ok(html.includes('PullInLab　/　'+data('package.json').version+'</span>'))
  for(const path of paths.filter(p=>p.endsWith('.md'))){
    for(const [,target] of text(path).matchAll(/\]\(([^)\s]+)\)/gu)){
      if(/^https?:\/\//.test(target))continue
      const [resource,fragment]=target.split('#')
      const [name]=resource.split('?')
      const dest=name?posix.normalize(posix.join(posix.dirname(path),decodeURIComponent(name))):path
      assert.ok(files.has(dest),path+' → '+target)
      if(dest==='docs/index.html' && fragment)assert.ok(html.includes('id="'+fragment+'"'),target)
      links++
    }
  }
  const supply=verifySupply()
  const recovery=verifyRecovery()
  assert.deepEqual(recovery.kinds,{boundAtCut:5485032,boundLater:113960,hit:59896,window:248})
  assert.equal(recovery.allPhase,3590)
  assert.equal(recovery.reentries,0)
  return {files:files.size,links,exercises:LESSONS.length,supplyCases:supply.cases,supplyClocks:supply.clocks,
    recoveryActions:recovery.actions,recoveryCases:recovery.switches,recoveryCodes:recovery.adc,
    supplyProbes:supply.probes,supplyCuts:supply.cuts,supplyBalance:supply.worst.energy,
    ...verifyExperiments(files,hardware),...verifyCutoff(files),
    ...verifyController(files),...verifyDischarge(files),...verifyStepGrid(files),...verifyBoard(files),...verifyAtlas(files),
    ...verifyBeam(files),...verifyFlex(files),...verifyRefit(files),...verifyWitness(files),...verifyLink(),...verifyFaults(),...verifyMeter(),loading:verifyLoading(),dual:verifyDual(),decoder:verifyDecoder(),burst:verifyBurst(),envelope:verifyEnvelope(),tube:verifyTube(),observer:verifyObserver(),diagnosis:verifyDiagnosis(),stress:verifyStress(),stressMain:verifyStress('main'),prefix:verifyPrefix(),spectrum:verifySpectrum(),ring:verifyRing(),barrier:verifyBarrier(),robust:verifyRobust(),guard:verifyGuard(),fold:verifyFold(),pulse:verifyPulse(),port:verifyPort(),packed:verifyPacked(),gate:verifyGate(),duration:verifyDuration(),ratio:verifyRatio()}
}

console.log(JSON.stringify({...verifyInputs(),...verifyDesign(),...verifyDistribution()}))

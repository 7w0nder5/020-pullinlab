import {DEFAULTS,experiment,tripAudit} from './lab.mjs'
import {readout} from './readout.mjs'
import {FRONTS,pairedAudit} from './paired.mjs'
import {DEFAULT_DESIGN,DESIGN_RESOLUTION,designIndex,selectDesign,designScore} from './design.mjs'
import {NOISE_LEAD,NOISE_RULES,noiseVerdict} from './noise.mjs'
import {prepareCutoff} from './cutoff.mjs'
import {discharge} from './discharge.mjs'
import {DEFAULT_COMPARISON,prepareComparison} from './comparison.mjs'
import {prepareSensitivity} from './sensitivity.mjs'
import {DEFAULT_ATLAS,compareAtlas} from './atlas.mjs'
import {receiveTx} from './uart.mjs'
import {beamCombination,beamDiagnostic} from './beam-spread.mjs'
import {FLEX_DEFAULT,flexStudy,flexPartner} from './flex-study.mjs'
import {PLAN_DEFAULT,planSolve,planEvaluate} from './allocation.mjs'
import {witnessStudy} from './witness.mjs'
import {supplyCase,simulateSupply} from './supply.mjs'
import {recoveryTimeline,recoverySchedule,recoveryReading} from './recovery.mjs'
import {linkReplay} from './link.mjs'
import {faultStudy} from './faults.mjs'
import {METER_DEFAULT,meterStudy} from './meter.mjs'
import {loadingCase,loadingPair} from './loading.mjs'
import {DUAL_DEFAULT,prepareDual,dualScale} from './dual.mjs'
import {decodeBounds,decoderTable} from './decoder.mjs'
import {burstCase,burstRun} from './burst.mjs'
import {envelopeCase,envelopeStudy,prepareEnvelope} from './envelope.mjs'
import {TUBE_EXAMPLES,tubeStudy} from './tube.mjs'
import {OBSERVER_EXAMPLES,observerStudy} from './observer.mjs'
import {DIAGNOSIS_EXAMPLES,diagnosisStudy} from './diagnosis.mjs'
import {ENDURANCE_EXAMPLES} from './endurance.mjs'
import {stressBlock} from './stress.mjs'
import {SPECTRUM_EXAMPLES,spectrumStudy} from './spectrum.mjs'
import {RING_EXAMPLES,ringStudy} from './ring.mjs'
import {BARRIER_EXAMPLES,barrierStudy,barrierFamily} from './barrier.mjs'
import {ROBUST_EXAMPLES,robustStudy} from './robust.mjs'
import {GUARD_EXAMPLES,guardStudy,guardTriples} from './guard.mjs'
import {FOLD_EXAMPLES,foldStudy} from './fold.mjs'
import {PULSE_EXAMPLES,pulseStudy} from './pulse.mjs'
import {PORT_EXAMPLES,portStudy} from './port.mjs'
import {PACKED_EXAMPLES,packedStudy} from './packed.mjs'
import {GATE_EXAMPLES,gateStudy} from './gate.mjs'
import {DURATION_EXAMPLES,durationStudy} from './duration.mjs'
import {RATIO_EXAMPLES,ratioStudy} from './ratio.mjs'
import {guardBounds} from '../guard/model.mjs'

// Each reference is an independently recorded, rounded reading. Only explicit
// lesson keys go into a project. Never execute code from an imported project.
const lessonList=[]
function addLesson(id,section,setup,question,tip,read,expected,places=0,unit=''){
  lessonList.push(Object.freeze({id,section,setup,question,tip,read,expected,places,unit}))
}
function lessonProbe(config={},phase=0,profile=0,drive='step',view='travel',tick=100){
  return {readout:{config:{...DEFAULTS,...config},drive,phase,front:FRONTS[profile]},
    display:{drive,view,tick,detail:false,geometry:config.gapUm!==undefined},
    comparison:{profile:3,change:'same',index:0}}
}
const lessonDevice=p=>experiment(p.readout.config)
addLesson('01A','experiment',lessonProbe({},0,0,'ramp','travel',512),
  ['从斜坡曲线读出最大位移占初始间隙的百分比。上升时间取四个周期。','For a four-cycle ramp, read the peak displacement as a percentage of the initial gap.'],
  ['对照相同终值的阶跃。红线在第一周期内触限，蓝线留在稳定支附近。','Compare the step at the same final voltage. It reaches the stop in the first cycle while the ramp stays near the stable branch.'],
  p=>100*lessonDevice(p).ramp.peak,28.25,2,'%')
addLesson('01B','experiment',lessonProbe({voltagePct:91,dampingMilli:0},0,0,'step','sensor',72),
  ['无阻尼，驱动电压 91% Vπ。记下第一次误报的时刻。','Set damping to zero and the drive voltage to 91% Vπ. Record the time of the first false alarm.'],
  ['检查位移曲线。越过读出阈值后极板仍能折返。','Inspect travel. The plate can turn back after crossing the readout threshold.'],
  p=>{const r=lessonDevice(p).step;return r.hitUs===null?r.alarmUs:null},5.625,3,'µs')
addLesson('01C','experiment',lessonProbe({riseCycles:0.25},0,0,'ramp','travel',133),
  ['把斜坡上升时间缩到四分之一周期，读出触限时刻。','Shorten the ramp to a quarter of a cycle. Read the time at which the plate reaches the stop.'],
  ['把上升时间从四分之一周期改回四个周期，其他参数不动，检查极板是否还会触限。','Restore the four-cycle rise time and leave the other settings alone. Check whether the plate still reaches the stop.'],
  p=>lessonDevice(p).ramp.hitUs,10.416,3,'µs')
addLesson('01D','experiment',lessonProbe({gapUm:4},0,0,'step','branch'),
  ['刚度和面积不变，气隙加倍。算出新的静态拉入电压。','Double the gap at fixed stiffness and area. What is the new static pull-in voltage?'],
  ['Vπ 随气隙的 3/2 次方变化。归一化电压和频率不变时，阶跃触限时刻保持不变。','Vπ scales with gap to the power 3/2. At fixed normalized bias and frequency the step reaches the stop at the same time.'],
  p=>lessonDevice(p).device.vpi,14.635,3,'V')
addLesson('01E','experiment',lessonProbe({frequencyKHz:200},0,0,'step','travel',108),
  ['固有频率加倍后，记录阶跃响应的触限时间。','Double the natural frequency. When does the step reach the stop?'],
  ['对照 100 kHz 时的 8.461 µs。每周期的采样数没有改变。','Compare with 8.461 µs at 100 kHz. The number of samples per period is unchanged.'],
  p=>lessonDevice(p).step.hitUs,4.231,3,'µs')
for(const [id,dampingMilli,wave,expected,question,tip] of [
  ['02A',0,'step',92,['在无阻尼那一行找出阶跃首次触限的电压档。','In the zero-damping row, find the lowest step voltage that makes the plate reach the stop.'],
    ['相邻两格相差 1% Vπ。把首次触限的一格与左邻格对照，只能确定临界电压所在的区间。','Adjacent cells differ by 1% Vπ. The first cell that reaches the stop and its neighbor to the left bracket the threshold.']],
  ['02B',200,'step',98,['沿 ζ = 0.200 这一行找出阶跃首次触限的电压档。','At ζ = 0.200, find the first voltage in the row where the step drives the plate to the stop.'],
    ['沿竖列对照 96% Vπ，观察阻尼增大如何抑制过冲。','Follow the 96% Vπ column to see how damping suppresses overshoot.']],
  ['02C',25,'ramp',99,['ζ = 0.025，斜坡上升时间为四周期。读出首次触限的电压档。','At ζ = 0.025, find the lowest voltage at which the four-cycle ramp drives the plate to the stop.'],
    ['单击相邻格回放。静态极限以下也能发生动态触限。','Open the neighboring cells. Dynamic stops can occur below the static limit.']]
]){
  addLesson(id,'sweep',lessonProbe({dampingMilli,voltagePct:expected},0,0,wave),question,tip,
    (_,data)=>data.study.rows.find(r=>r.dampingMilli===dampingMilli&&
      (wave==='step'?r.stepHitUs:r.rampHitUs)!==null)?.voltagePct??null,expected,0,'% Vπ')
}
for(const [id,n,key,expected,question,tip] of [
  ['03A',1,'falseAlarms',29,['单点越阈即报警。统计 372 条轨迹中的误报次数。','How many false alarms occur across 372 traces with a one-sample rule?'],
    ['回放一条误报。电容读数越阈后，极板仍有可能回落。','Replay a false alarm. The plate can turn back even after the code crosses the threshold.']],
  ['03B',4,'misses',14,['连续四点越阈才报警。统计漏掉的触限轨迹。','How many stops are missed when four consecutive high samples are required?'],
    ['比较 N = 3。触限截断采样，可能来不及积累第四点。','Compare with N = 3. The stop can truncate sampling before the fourth high code.']],
  ['03C',15,'misses',166,['N = 15 时误报为零。记下此时的漏报次数。','At N = 15 there are no false alarms. How many stops are missed?'],
    ['把误报和漏报的分母分别读出。两类百分比不能直接相加。','Check the denominators. The false-alarm and miss rates concern different populations.']]
]){
  addLesson(id,'audit',lessonProbe({holdSamples:n}),question,tip,
    (p,data)=>tripAudit(data.study.rows,p.readout.config.holdSamples)[key].length,expected)
}
function lessonPhase(p){
  const {config,drive,phase,front}=p.readout
  return readout(config,drive,front).phases[phase]
}
addLesson('04A','phaseLab',lessonProbe({holdSamples:4},9,3),
  ['采样偏移为 9/32。找出读数连续达到阈值的最长一段，数一数有几个样本。','At offset 9/32, count the samples in the longest run of readings at or above the threshold.'],
  ['读数计入寄生电容和低通。试着把偏移改成 10/32。','Both parasitics and filtering affect the codes. Try moving the offset to 10/32.'],
  p=>lessonPhase(p).longest,3)
addLesson('04B','phaseLab',lessonProbe({holdSamples:4},10,3),
  ['把偏移改为 10/32，记录连续达标的第四个样本到达的时刻。','At offset 10/32, when does the fourth consecutive high code arrive?'],
  ['相对 9/32 只移动了 19.53 ns。触限时刻由同一条机械轨迹决定。','The clock shifts just 19.53 ns from 9/32. The same mechanical trajectory sets the stop time.'],
  p=>lessonPhase(p).alarmUs,8.3203,4,'µs')
addLesson('04C','phaseLab',lessonProbe({holdSamples:4},17,3),
  ['偏移 17/32。计算从报警到触限相隔的纳秒数。','At offset 17/32, how many nanoseconds separate the trip and the stop?'],
  ['对照报警和触限时刻。到第 09 区加入断电延迟，检查这几纳秒是否够用。','Only a few nanoseconds separate the alarm and the stop. Add a switch delay in section 09 and check whether the cut comes in time.'],
  p=>{const t=lessonPhase(p).leadUs;return t===null?null:t*1000},4.18,2,'ns')
addLesson('04D','phaseLab',lessonProbe({holdSamples:4},10,1),
  ['保留 25% 寄生电容，旁路低通，读出报警时刻。','Keep the 25% parasitic and bypass the low-pass filter. When does the alarm fire?'],
  ['和 04B 比较，滤波使首次报警后移了两个采样周期。','Compare with 04B. Filtering shifts the first trip back two sample periods.'],
  p=>lessonPhase(p).alarmUs,7.0703,4,'µs')
for(const [id,n,expected,question,tip] of [
  ['05A',2,1,['N = 2。统计因采样起点不同而改变判定的轨迹数。','Set N = 2. Count the traces where shifting the sampling phase changes whether the alarm fires.'],
    ['点击唯一一行，查看理想读出也会遇到的边界情况。','Open the single row and inspect a boundary case even an ideal readout encounters.']],
  ['05B',6,41,['把连续越阈要求提高到六点，统计判定翻转的轨迹数。','Require six consecutive samples at or above threshold. Count traces where the alarm depends on the sampling phase.'],
    ['每条轨迹只计一次，无论有多少个偏移会改变判定。','Count each trace once regardless of how many offsets change its verdict.']],
  ['05C',16,0,['要求连续十六点越阈，记录判定翻转的轨迹数。','With 16 consecutive high samples required, how many traces still give different results at different phases?'],
    ['回到第 03 区看漏报数。每个相位都给出相同结果时，也可能每次都漏报。','Check the miss count in section 03. An alarm can miss a stop at every phase.']]
]){
  addLesson(id,'flips',lessonProbe({holdSamples:n}),question,tip,(p,data)=>{
    const hold=p.readout.config.holdSamples
    return data.phases.traces.filter(t=>Math.min(...t.longest)<hold&&Math.max(...t.longest)>=hold).length
  },expected)
}
for(const [id,profile,change,expected,question,tip] of [
  ['06A',1,'newMiss',691,['仅接入寄生电容，N = 4，统计新增的漏报。','With parasitics alone and N = 4, how many new misses appear?'],
    ['按静止总电容归一化后，同一位移的相对增幅较小。','Normalizing to the total rest capacitance reduces the relative change for the same travel.']],
  ['06B',2,'later',2988,['只接低通。两路都能检出时，统计报警延后的次数。','Use only the low-pass filter. Among stops detected by both readouts, count the alarms that the filter delays.'],
    ['切到报警推迟，比较同一轨迹和偏移下的两路时间。','Inspect a delayed pair and compare both times at the same motion and offset.']],
  ['06C',3,'suppressed',608,['低通和寄生电容同时接入。记录消除的误报次数。','How many false alarms disappear with both parasitics and filtering?'],
    ['对照新增漏报数，查看消除误报的同时又漏掉了几次触限。','Compare the number of false alarms removed with the number of additional stops missed.']]
]){
  addLesson(id,'paired',{...lessonProbe({holdSamples:4}),comparison:{profile,change,index:0}},question,tip,
    (p,data)=>pairedAudit(data.paired,p.readout.config.holdSamples).stats[p.comparison.profile][change],expected)
}
function lessonScore(p,data){
  const {profile,leadUs,capPct,index}=p.design
  const i=index??selectDesign(data.design.tuning,profile,leadUs,capPct).selected?.index
  return i===undefined?null:designScore(data.design.holdout,profile,leadUs,i)
}
for(const [id,settings,key,expected,question,tip] of [
  ['07A',{},'onTime',3868,['误报上限 5%，预警至少提前 0.625 µs。记录自动选出的规则在检验组按时检出的次数。','Limit false alarms to 5% and require 0.625 µs of warning. How many stops does the selected rule detect on time in the test set?'],
    ['先在选型组确定阈值和连续点数，保持这两个参数不变，再用其余阻尼值检验。','Freeze the threshold and persistence on the tuning set before scoring at unseen damping levels.']],
  ['07B',{leadUs:0,capPct:0},'falseAlarms',32,['选型组要求零误报，不限制预警提前量。查检验组的误报次数。','Allow no false alarms on the tuning set and require no minimum warning time. Count false alarms on the test set.'],
    ['误报上限只约束选型组。换到检验组的五档阻尼，误报次数可能变化。','The cap constrains tuning data only. New damping levels can change the result.']],
  ['07C',{index:designIndex(1536,4)},'misses',3349,['手动选 1536 码、N = 4。记录检验组漏掉的触限次数。','Select code 1536 and N = 4 manually. How many held-out stops are missed?'],
    ['迟报仍有报警。计算漏报时排除迟报。','Late alarms still fire. Exclude them from the miss count.']],
  ['07D',{leadUs:2.5},'late',3646,['将预警要求改为提前 2.5 µs，记录自动规则在检验组的迟报次数。','Require 2.5 µs of warning. With automatic selection on, count late alarms on the test set.'],
    ['和 07A 比较。即使阈值不变，执行期限也能改变按时率。','Compare with 07A. Even at the same threshold, requiring more warning time can turn an on-time alarm into a late one.']]
]){
  addLesson(id,'design',{design:{...DEFAULT_DESIGN,...settings}},question,tip,
    (p,data)=>lessonScore(p,data)?.[key]??null,expected)
}

function lessonNoise(p,retention){
  const {config,drive,phase}=p.readout
  const {rule,amplitude}=p.noise
  const [threshold,n]=NOISE_RULES[rule]
  const {phases,hitUs}=readout(config,drive,FRONTS[3],DESIGN_RESOLUTION)
  if(hitUs!==null)return null
  return 100*noiseVerdict(phases[phase].samples,hitUs,threshold,n,amplitude,retention,NOISE_LEAD).falseAlarm
}
for(const [id,rule,voltagePct,dampingMilli,drive,phase,rho,expected,question,tip] of [
  ['08A',0,99,75,'ramp',22,0,98.55,['阈值 1504 码，N = 1。读出逐拍独立误差下的误报概率。','Use a threshold of 1504 and N = 1. Read the false-alarm probability when each sample has an independent error.'],
    ['沿斜坡观察首次报警的累积概率。每次重新抽取误差都提供新的越阈机会。','Trace the cumulative alarm probability along the ramp. Each independent error gives the reading another chance to cross the threshold.']],
  ['08B',1,91,17,'step',25,1,55.81,['阈值 1504 码，N = 4。读出整段偏移固定时的误报概率。','At 1504 and N = 4, what is the false-alarm probability with a fixed offset?'],
    ['正偏移可以连续抬高四拍的读数。比较逐拍独立误差。','A positive offset can raise all four readings in a row. Compare the result with independent errors at each sample.']],
  ['08C',2,92,37,'step',6,0.875,35.03,['阈值 1536 码，N = 4。每拍以 7/8 的概率沿用上次误差，记录误报概率。','Set the threshold to 1536 and N = 4. Read the false-alarm probability when each sample reuses the previous error with probability 7/8.'],
    ['每次刷新仍可能抽到相同误差，保留概率并非相邻误差相等的概率。','A refresh can draw the same error again. Retention differs from the probability of equal adjacent errors.']],
  ['08D',3,93,37,'step',16,1,21.71,['阈值 1696 码，N = 1。读出整段偏移固定时的误报概率。','At 1696 and N = 1, what is the false-alarm probability with a fixed offset?'],
    ['比较同一轨迹的独立误差。单点触发和四点触发受相关性的影响方向可以不同。','Compare independent errors on the same trace. Correlation can affect one- and four-sample alarms in opposite directions.']]
]){
  const holdSamples=NOISE_RULES[rule][1]
  addLesson(id,'noise',{...lessonProbe({voltagePct,dampingMilli,holdSamples},phase,3,drive),
    noise:{rule,amplitude:64}},question,tip,p=>lessonNoise(p,rho),expected,2,'%')
}
function lessonCutSetup(voltagePct,phase,delay){
  return {...lessonProbe({voltagePct,dampingMilli:5,holdSamples:1},phase,3),cutoff:{rule:0,delay}}
}
function lessonCut(p){
  const {config,drive,phase}=p.readout
  const {motion,replay}=prepareCutoff(config,drive)
  return {motion,trial:replay(phase,p.cutoff)}
}
addLesson('09A','cutoff',lessonCutSetup(98,3,32),
  ['驱动在 6.934 µs 切断。沿断电后的位移曲线读出触限时刻。','The drive switches off at 6.934 µs. Read the time when the plate reaches the stop.'],
  ['检查切断点的速度。断电后保留的动能足以使极板继续向前运动。','Inspect velocity at switch-off. Stored kinetic energy carries the plate forward after the cut.'],
  p=>lessonCut(p).trial.hitUs,7.696,3,'µs')
addLesson('09B','cutoff',lessonCutSetup(98,3,0),
  ['保留报警时刻并取消切断延迟。求断电后的峰值位移占间隙的百分比。','Keep the same trip time and remove the switch delay. Express the peak displacement after switch-off as a percentage of the gap.'],
  ['与 09A 对比。提前切断会改变自由运动的初始位置和速度。','Compare with 09A. Earlier switch-off changes the initial position and speed of free motion.'],
  p=>{const {coastPeak}=lessonCut(p).trial;return coastPeak===undefined?null:100*coastPeak},62.13,2,'%')
addLesson('09C','cutoff',lessonCutSetup(101,16,32),
  ['用断电指令时刻减去开环触限时刻，换算为纳秒。','Subtract the open-loop stop time from the scheduled switch-off time. Report the delay in nanoseconds.'],
  ['比较计划断电和实际触限的时刻。极板已经触限时，即使报警已发出，也不能算作完成了断电。','The alarm fires, but the stop precedes the scheduled cut. The command time does not imply a completed switch.'],
  p=>{const {motion,trial}=lessonCut(p);return trial.outcome==='lateCommand'?(trial.commandUs-motion.open.hitUs)*1000:null},9.05,2,'ns')
addLesson('09D','cutoff',lessonCutSetup(91,0,32),
  ['这条轨迹持续驱动也不会触限。读出实际切断时刻。','When is the drive cut on a trace that would have stayed clear?'],
  ['对照开环曲线。这里断电改变了运动，但不计为避免触限。','Compare open-loop motion. Switching changes the trajectory without averting a stop.'],
  p=>{const {motion,trial}=lessonCut(p);return motion.open.hitUs===null?trial.cutUs:null},8.125,3,'µs')
function lessonDischarge(p){
  const {motion,trial}=lessonCut(p)
  return discharge(motion,trial,p.discharge)
}
for(const [id,rcTicks,shuntPct,timing,expected,question,tip] of [
  ['10A',32,0,false,78.97,['去掉端口并联电容，读出放电后的峰值位移百分比，与 80% 限位对照。','Remove the terminal shunt capacitor. Record the peak displacement as a percentage of the gap and compare it with the 80% stop.'],
    ['读出链路仍含 25% 寄生。端口并联电容参与储能，两项设置独立。','The sensing chain still has 25% parasitic capacitance. The terminal shunt stores energy separately.']],
  ['10B',32,25,true,8.5475,['在执行端并入 25% C₀，记录重新触限的时刻。','Add a shunt capacitance of 25% C₀ across the actuator. When does the plate reach the stop?'],
    ['保持电阻不变，和 10A 对照。观察残余电荷随时间衰减。','Keep resistance fixed and compare with 10A. Watch residual charge decay.']],
  ['10C',4,25,false,68.30,['将电阻减至 10B 的八分之一，读出放电后的峰值位移百分比。','Set the resistance to one eighth of the value in 10B. Record peak displacement after switch-off as a percentage of the gap.'],
    ['电荷更快流走。对照理想断电曲线，检查两条轨迹是否完全重合。','Charge drains faster. Compare with the ideal cut and inspect whether both curves coincide.']],
  ['10D',128,100,true,8.1123,['端口并联 C₀，RC₀ 取 T₀/4，记录触限时刻。','With a C₀ shunt and RC₀ = T₀/4, when does the plate reach the stop?'],
    ['对照电阻发热曲线。到达触限时计算结束，此时仍可能有剩余电荷。','Inspect resistor heating. Integration ends at the stop and charge may still remain.']]
]){
  addLesson(id,'discharge',{...lessonCutSetup(96,16,32),discharge:{rcTicks,shuntPct}},question,tip,
    p=>{const run=lessonDischarge(p);return !run.initial?null:timing?run.hitUs:100*run.peak},
    expected,timing?4:2,timing?'µs':'%')
}

function lessonPair(id,phase,side='right'){
  return {policies:{...DEFAULT_COMPARISON,id,phase},sensitivity:{side,clock:null}}
}
const lessonComparison=p=>prepareComparison(p.policies.id).compare(p.policies)
function lessonDifference(p){
  const {left,right}=lessonComparison(p)
  return left.alarmUs===null||right.alarmUs===null?null:left.alarmUs-right.alarmUs
}
addLesson('11A','comparison',lessonPair(9,0),
  ['#9，相位 0。计算 A 比 B 晚报警的时间。','At #9, phase 0, how much later does A trip than B?'],
  ['A 的阈值较低，但需要连续四个样本达到阈值。比较两路的连续计数。','A has a lower threshold but requires four consecutive samples. Compare the two counters.'],
  lessonDifference,1.25,2,'µs')
addLesson('11B','comparison',lessonPair(23248,14),
  ['#23248，相位 14。用 A 的报警时刻减去 B 的，保留正负号。','For #23248 at phase 14, subtract the trip time under B from that under A. Keep the sign.'],
  ['与 11A 的顺序相反。观察这条斜坡跨越两个阈值所需的时间。','The order reverses from 11A. Check how long this ramp takes to cross both thresholds.'],
  lessonDifference,-0.625,3,'µs')
addLesson('11C','comparison',lessonPair(9,10),
  ['检查 #9 的 32 个采样偏移，数出仅 A 触限的偏移数。','At #9, how many of the 32 offsets lead to a stop only under A?'],
  ['统计所有相位的配对差异。当前选中的单个相位不能代表整条轨迹。','Count paired differences across all phases. One offset cannot represent the entire path.'],
  p=>lessonComparison(p).paired.counts.leftOnly,13)
addLesson('11D','comparison',lessonPair(171,0),
  ['检查 #171 的 32 个相位，数出 A 和 B 都触限的相位数。','At #171, how many phases reach the stop under both A and B?'],
  ['分别查看两路报警和断电时刻。终态相同也能对应不同的控制过程。','Inspect the trips and cuts separately. Equal stop flags can hide different controller behavior.'],
  p=>lessonComparison(p).paired.counts.both,32)
function lessonSensitivity(p){
  const {id,phase,delay,load}=p.policies
  const {clock,side}=p.sensitivity
  return prepareSensitivity(id).inspect({id,phase,delay,load,rule:p.policies[side],clock})
}
for(const [id,path,phase,side,key,expected,question,tip] of [
  ['12A',23248,14,'right','delta',1,['#23248 的 B 路。只改一个样本，找出能改变触限结果的最小码差，保留正负号。','For rule B on #23248, change one sample just enough to reverse the stop decision. Report the smallest change in ADC codes, including its sign.'],
    ['看第 21 号样本。仅提高一个码就越过比较器阈值。','Inspect sample #21. One extra code crosses the comparator threshold.']],
  ['12B',23248,14,'left','delta',-2,['同相位切到 A 路，求使触限判定翻转的最小有符号码差。','Keep the same phase and switch to A. Find the smallest change to one sample that reverses the stop decision. Keep the sign.'],
    ['检查第 18 号样本。把它降到阈值以下，就能打断连续四点达标的记录。','Inspect sample #18. A lower code can break a streak of four.']],
  ['12C',171,0,'right','flips',11,['#171 的 B 路。统计能单独改变触限判定的采样位置。','For B at #171, how many single-sample positions can reverse the stop verdict?'],
    ['每次只跨越一处阈值。首报变化的次数和触限翻转的次数不同。','Cross the threshold at one position per trial. Changes in first trip and in final stop do not have the same count.']],
  ['12D',9,0,'left','changedTrips',5,['#9 的 A 路。统计能单独改变首报时刻的采样位置。','For A at #9, how many positions can change the first trip?'],
    ['对照触限翻转数。报警记录可以变化，而执行器仍来不及避免触限。','Compare the number of stop reversals. The trip record can change while the cut still comes too late.']]
]){
  addLesson(id,'sensitivity',lessonPair(path,phase,side),question,tip,p=>{
    const r=lessonSensitivity(p)
    return key==='delta'?r.critical?.delta??null:r[key]
  },expected)
}
for(const [id,options,bin,key,expected,question,tip] of [
  ['13A',{},13,'leftOnly',70705,['从 A 换为 B，统计整个网格中避免的触限次数。','Across the grid, how many stops are avoided by moving from A to B?'],
    ['只计 A 触限且 B 未触限的相位对。新增触限要单列。','Count A-only stops. Report newly introduced stops separately.']],
  ['13B',{riseMax:0},0,'rightOnly',0,['只看阶跃，记录从 A 换为 B 后新增的触限次数。','Restrict the grid to steps. How many stops does switching from A to B add?'],
    ['把上升档上限恢复到 31，对比全网格中的反例。','Restore the maximum rise index to 31 and inspect the counterexamples in the full grid.']],
  ['13C',{phase:0},14,'rightOnly',1904,['只看相位 0，统计仅 B 触限的轨迹数。','At phase zero alone, how many paths stop only under B?'],
    ['只有一个偏移时，每条轨迹只贡献一对结果。','With a single offset each path contributes exactly one pair.']],
  ['13D',{delay:0,load:0},0,'leftOnly',2161581,['零延迟、理想断电。统计 B 相对 A 避免的触限次数。','With zero delay and an ideal cut, how many stops does B avoid relative to A?'],
    ['比较 13A。执行延迟和残余电荷都会改变规则之间的差异。','Compare with 13A. Actuation delay and residual charge both influence the difference between rules.']]
]){
  addLesson(id,'atlas',{atlas:{settings:{...DEFAULT_ATLAS,...options},axis:'rise',bin}},question,tip,
    (p,data)=>compareAtlas(data.atlas,p.atlas.settings).selected[key],expected)
}
for(const [id,errorPpm,byte,key,expected,question,tip] of [
  ['14A',-43750,129,'good',81928,['时钟偏差 −43750 ppm，相位 0。记录完全正确的字节数。','At −43750 ppm and phase 0, how many bytes are fully correct?'],
    ['逐字节核验数据和停止位。向慢端再移 1 ppm 看看。','Check both data and stop bits. Move another 1 ppm toward a slower clock.']],
  ['14B',-43751,129,'first',129,['接收时钟从 −43750 ppm 再调慢 1 ppm，找出第一个出错的字节编号。','Slow the receiver by 1 ppm from −43750 ppm. Find the index of the first byte with an error.'],
    ['编号从 0 开始。这个字节的八个数据位都正确，采样停止位时却已经进入下一个起始位。','Indices start at zero. All eight data bits match but the stop sample lands on the next start.']],
  ['14C',-43751,130,'missed',17,['时钟偏差为 −43751 ppm。统计接收器错过多少个字节的起始位。','At −43751 ppm, how many byte starts are missed across the stream?'],
    ['第 130 号字节起始时，接收器仍忙。漏收和停止位错误分别计数。','The receiver is still busy when byte #130 starts. Missed starts and bad stops are counted separately.']],
  ['14D',55556,2939,'badStop',3,['接收时钟偏快 55556 ppm。数出停止位错误次数。','At +55556 ppm, how many stop-bit errors occur?'],
    ['检查第 2939 号字节的停止位采样位置。再把偏差降到 55555 ppm。','Inspect the stop sample for byte #2939. Reduce the mismatch to 55555 ppm and compare.']]
]){
  addLesson(id,'uart',{uart:{phase:0,errorPpm,byte}},question,tip,
    (p,data)=>receiveTx(data.uart,p.uart)[key],expected)
}

function lessonBeam(p,data){
  const m=data.beam.models.find(row=>row.model===p.beam.model)
  return {model:m,row:m.held.find(r=>r.lengthUm===p.beam.lengthUm)}
}
addLesson('15A','beam',{beam:{model:'stress',lengthUm:240}},
  ['计算 240 µm 梁五次吸合读数的算术平均值。','What is the arithmetic mean of the five readings for the 240 µm beam?'],
  ['原表均值列为 11.36 V。这里使用逐项读数重算，保留两者差异。','The printed column gives 11.36 V. The lab keeps the discrepancy and uses the individual readings.'],
  (p,d)=>lessonBeam(p,d).row.observed,11.37,2,'V')
addLesson('15B','beam',{beam:{model:'bending',lengthUm:240}},
  ['仅保留弯曲刚度。留出 240 µm 梁，记录模型对它的预测电压。','For bending alone, what voltage is predicted when the 240 µm group is held out?'],
  ['全部五个 240 µm 读数同时留出，拟合使用其余八种长度。','All five readings at 240 µm stay out of the fit. The other eight lengths determine the prediction.'],
  (p,d)=>lessonBeam(p,d).row.prediction,11.524,3,'V')
addLesson('15C','beam',{beam:{model:'power',lengthUm:220}},
  ['用经验幂律模型，读出九组留出预测的均方根误差。','What is the held-out RMSE across the nine lengths for the power law?'],
  ['比较弯曲与张力模型。幂律可以预测电压，但它没有单独辨识模量和应力。','Compare with bending plus tension. The power law predicts voltage without identifying modulus and stress separately.'],
  (p,d)=>lessonBeam(p,d).model.rmse,0.137,3,'V')
addLesson('15D','beam',{beam:{model:'membrane',lengthUm:300}},
  ['只考虑张力。逐个梁长比较留出预测的绝对误差，填入误差最大的梁长。','For the tension-only model, find the beam length with the largest absolute error when held out of the fit.'],
  ['比较每种长度的预测与实测均值。误差最大的长度会随模型改变。','Compare predictions and group means. The worst length changes with the model.'],
  (p,d)=>lessonBeam(p,d).model.worstUm,300,0,'µm')
addLesson('16A','repeats',{repeatId:1953000},
  ['组合 #1953000。记录无约束拟合的模量，保留正负号。','For selection #1953000, record the modulus from the unconstrained fit. Keep the sign.'],
  ['这组读数拟合出的模量为负，违反了梁模型的物理约束。','A negative fitted modulus violates the physical constraint on this beam. The fit fails for this selection.'],
  (p,d)=>beamCombination(d.basis,p.repeatId).youngGpa,-3.43,2,'GPa')
addLesson('16B','repeats',{repeatId:1562250},
  ['从组合 #1562250 出发。每次只换一个读数，数出能改变模量符号的替换方案。','Start with selection #1562250. Count the ways to change the sign of the fitted modulus by replacing one reading.'],
  ['九种长度各有四个替换位置。相同读数占用的位置仍分别计数。','Each length has four alternatives. Equal readings in different positions still count separately.'],
  (p,d)=>beamDiagnostic(d.basis,p.repeatId).flips,34)
addLesson('16C','repeats',{repeatId:124},
  ['组合 #124 的模量最高，读出它对应的应力。','What stress accompanies the maximum-modulus selection #124?'],
  ['与最低模量组合对比。两种参数共同解释电压随长度的变化。','Compare with the minimum-modulus selection. Both parameters contribute to the voltage trend.'],
  (p,d)=>beamCombination(d.basis,p.repeatId).stressMpa,1.481,3,'MPa')
addLesson('16D','repeats',{repeatId:0},
  ['每组都取第一条读数，记录拟合模量。','What modulus results from choosing the first reading at every length?'],
  ['原表没有建立不同长度之间的测量配对。只把这种组合用于灵敏度分析。','The table supplies no cross-length pairing. Treat this selection as a sensitivity test.'],
  (p,d)=>beamCombination(d.basis,p.repeatId).youngGpa,127,2,'GPa')
const lessonFlex=(p,d)=>flexStudy(d.flex,p.flex)
addLesson('17A','flex',{flex:{...FLEX_DEFAULT,midpointPct:54}},
  ['中点位移为气隙的 54%。找出同一电压下另一平衡点的位移百分比。','The beam midpoint has moved through 54% of the gap. At the same voltage, find the other equilibrium position as a percentage of the gap.'],
  ['比较对称模态的最低特征值。相同电压下两点的稳定性不同。','Compare the lowest eigenvalues for symmetric modes. The two equilibria have different stability at the same voltage.'],
  (p,d)=>{const s=lessonFlex(p,d),i=p.flex.midpointPct
    const point=i===null?null:flexPartner(s,s.path[i])
    return point?100*point.u:null},42.840,3,'%')
addLesson('17B','flex',{flex:{...FLEX_DEFAULT}},
  ['用六项轴向伸长模型，读出 240 µm 梁的临界电压。','What is the fold voltage for the six-term stretching model at 240 µm?'],
  ['保持材料参数不变，比较不同形函数项数的结果。','Hold the material parameters fixed and compare different expansion orders.'],
  (p,d)=>lessonFlex(p,d).fold.voltage,10.902759,6,'V')
addLesson('17C','flex',{flex:{...FLEX_DEFAULT,order:1}},
  ['改用一项形函数，计算临界点中点位移占气隙的百分比。','With only one shape term, what fraction of the gap is traversed at the fold?'],
  ['与六项近似对比。极值电压与对应的形状需要分别检查。','Compare with six terms. Check convergence of the peak voltage and its shape separately.'],
  (p,d)=>100*lessonFlex(p,d).fold.u,49.627,3,'%')
addLesson('17D','flex',{flex:{model:'stress',lengthUm:300,order:12,midpointPct:54}},
  ['忽略轴向伸长。300 µm 梁用十二项模型，记录 54% 位移时的电压。','Without stretching, what voltage gives 54% travel for the twelve-term 300 µm beam?'],
  ['这是峰后平衡点。比较它和同电压稳定支的位移。','This equilibrium lies beyond the fold. Compare its displacement with the stable branch at the same voltage.'],
  (p,d)=>{const s=lessonFlex(p,d),i=p.flex.midpointPct;return (i===null?s.fold:s.path[i]).voltage},7.876100,6,'V')
const lessonRefit=(p,d)=>d.refit.studies.find(s=>s.order===p.refit.order&&s.model===p.refit.model)
addLesson('18A','refit',{refit:{model:'stress',lengthUm:300,order:4}},
  ['重新拟合四项弯曲与张力模型，记录对留出的 300 µm 梁的预测电压。','Fit the four-term bending and tension model without the 300 µm group. Read its prediction for that length.'],
  ['只用另外八种长度重拟合。对照一项近似的留出预测。','Use the other eight beam lengths for the fit. Compare the prediction with the one-term model for the same held-out length.'],
  (p,d)=>lessonRefit(p,d).held.find(r=>r.lengthUm===p.refit.lengthUm).prediction,8.3749,4,'V')
addLesson('18B','refit',{refit:{model:'stress',lengthUm:240,order:12}},
  ['弯曲与张力模型取十二项。读出全组拟合的模量。','What is the full-fit modulus for twelve terms with bending and tension?'],
  ['区分全组拟合和当前留出行的八组拟合结果。','Distinguish the fit using all lengths from the eight-length fit for the selected row.'],
  (p,d)=>lessonRefit(p,d).full.youngGpa,97.750,3,'GPa')
addLesson('18C','refit',{refit:{model:'stretch',lengthUm:240,order:12}},
  ['计入轴向伸长，记录十二项全组拟合的条件数。','With stretching, what is the condition number of the twelve-term full fit?'],
  ['分别检查电压对两个材料参数的灵敏度。即使数值已经收敛，一个参数的改变仍可能抵消另一个参数的影响。','Inspect sensitivities to both material parameters. Numerical convergence still permits compensation between the parameters.'],
  (p,d)=>lessonRefit(p,d).full.condition,11.891,3)
addLesson('18D','refit',{refit:{model:'stretch',lengthUm:220,order:4}},
  ['轴向伸长模型取四项，记录分组留出的均方根误差。','For the four-term stretching model, read the RMSE when each length is left out in turn.'],
  ['把项数提高到十二，比较留出误差的变化幅度。','Increase the order to twelve and inspect the change in held-out error.'],
  (p,d)=>lessonRefit(p,d).rmse,0.15747,5,'V')
function lessonPlan(p,d){
  const {minimum,noise,counts}=p.allocation
  const problem=planSolve(d.refit.scenarios,d.beam.groups,noise)
  return {best:problem.frontier[minimum-2],mine:planEvaluate(problem,counts)}
}
addLesson('19A','allocation',{allocation:{...PLAN_DEFAULT}},
  ['等方差，至少覆盖五种梁长。记录最优分配在最差情形下的效率。','Assume equal variance and cover at least five lengths. Read the lowest D-efficiency the optimal plan achieves across all fits.'],
  ['最优分配对二十种情形取最差值。比较每种长度各测一次的分配。','The optimum maximizes the minimum over twenty scenarios. Compare with one reading per length.'],
  (p,d)=>100*lessonPlan(p,d).best.efficiency,92.92,2,'%')
addLesson('19B','allocation',{allocation:{...PLAN_DEFAULT,noise:'observed'}},
  ['按各组实测离散度加权，覆盖至少五种梁长，记录最优效率。','Using observed scatter and at least five lengths, what is the optimum efficiency?'],
  ['比较 19A 的最优分配，留意中间各长度的测量次数。','Compare the optimum in 19A and inspect counts at intermediate lengths.'],
  (p,d)=>100*lessonPlan(p,d).best.efficiency,81.84,2,'%')
addLesson('19C','allocation',{allocation:{...PLAN_DEFAULT,noise:'observed',minimum:9}},
  ['每种长度各测一次，按实测离散度加权，记录这次分配的效率。','Assign one reading to each length. Read the efficiency when the weights use the measured scatter at each length.'],
  ['九次测量覆盖九种长度仅有一种整数分配。试着把一次测量移往端点。','Nine readings covering nine lengths allow one integer plan. Try shifting a reading to an endpoint.'],
  (p,d)=>100*lessonPlan(p,d).mine.efficiency,44.08,2,'%')
addLesson('19D','allocation',{allocation:{...PLAN_DEFAULT,minimum:2,counts:[4,0,0,0,0,0,0,0,5]}},
  ['等方差，至少测两种长度，统计并列最优的分配方案。','With equal variance and at least two lengths, how many optimal plans tie?'],
  ['两端的 4 和 5 次互换后行列式不变。额外覆盖要求会改变解。','Exchanging four and five readings at the endpoints preserves the determinant. Additional coverage changes the solution.'],
  (p,d)=>lessonPlan(p,d).best.ties,2)
const lessonWitness=(p,d)=>witnessStudy(d.proof,p.witness)
addLesson('20A','proofLab',{witness:{trace:'delay1',edge:4,edit:null}},
  ['延迟一拍，首报后不再采样。标出正常输出切断的拍号。','With a one-edge delay and no new samples, on which edge does the normal controller cut?'],
  ['延迟计数使用物理时钟沿。暂停采样不会暂停倒计时。','The delay counts physical edges. A sampling pause leaves the timer running.'],
  (p,d)=>lessonWitness(p,d).path.find(r=>r.cut_active)?.edge??null,4)
addLesson('20B','proofLab',{witness:{trace:'delay511',edge:514,edit:null}},
  ['延迟 511 拍。定位晚切一拍的故障首次暴露的时钟沿。','At a delay of 511, on which edge is the one-cycle fault first observable?'],
  ['从首次报警的第 3 拍开始计时。第 3 拍自身不消耗延迟。','The timer starts on trip edge 3. That edge consumes none of the delay.'],
  (p,d)=>lessonWitness(p,d).fault[0]??null,514)
addLesson('20C','proofLab',{witness:{trace:'index255',edge:258,edit:null}},
  ['第 256 个有效样本触发首报。读取锁存的样本索引。','The 256th valid sample trips first. What sample index is latched?'],
  ['索引从 0 开始计，复位和重装沿不计为有效样本。','Indices start at zero. Reset and arm edges do not count as accepted samples.'],
  (p,d)=>{const r=lessonWitness(p,d).current;return r.alarm?r.first_index:null},255)
addLesson('20D','proofLab',{witness:{trace:'overflow257',edge:259,edit:null}},
  ['找到溢出首次置位的一拍，记录模型已接收的有效样本数。','How many valid samples has the model accepted when overflow first asserts?'],
  ['硬件计数已饱和。对照第 256 和第 257 个样本的溢出标志。','The hardware counter has saturated. Compare overflow at accepted samples 256 and 257.'],
  (p,d)=>lessonWitness(p,d).path.find(r=>r.overflow)?.accepted??null,257)


function lessonSupplySetup(name){
  const {config,drive,supply}=supplyCase(name)
  return {...lessonProbe(config,supply.phase,3,drive),supply}
}
const lessonSupplyRun=(p,mode='protect')=>simulateSupply(p.readout.config,p.readout.drive,p.supply,mode)
addLesson('21A','supply',lessonSupplySetup('residual'),
  ['源端时间常数设为 4 格，读出断电后极板触限的时刻。','Set the source time constant to four ticks. Read the time when the plate reaches the stop after switch-off.'],
  ['第 352 格的速度仍有 0.5067 m/s。减小放电电阻再检查结果。','The speed is still 0.5067 m/s at tick 352. Try a lower drain resistance.'],
  p=>lessonSupplyRun(p).hitUs,7.1842,4,'µs')
addLesson('21B','supply',lessonSupplySetup('safe'),
  ['把源端时间常数改成 8 格，读出有断电保护时的峰值位移百分比。','Increase the source time constant to eight ticks. With protection enabled, how far does the plate move at its peak, as a percentage of the gap?'],
  ['与 21A 同一时刻报警并切断，但极板的位移和速度都更小。','Trip and cut times match 21A. Travel and speed at switch-off are both smaller.'],
  p=>100*lessonSupplyRun(p).peak,73.22,2,'%')
addLesson('21C','supply',lessonSupplySetup('returnFlow'),
  ['找到电源接通期间的最大回流，以纳安计，保留负号。','What is the most negative recorded terminal current while the source is connected?'],
  ['检查第 637 格的端电压。回弹时电容减小，电荷可以经内阻流回电源。','Inspect terminal voltage at tick 637. Falling capacitance during rebound allows charge to flow back to the source.'],
  p=>{
    const r=lessonSupplyRun(p)
    const low=Math.min(0,...r.points.filter(pt=>!pt.disconnected).map(pt=>pt.currentNa))
    return low<0?low:null
  },-11.330,3,'nA')
addLesson('21D','supply',lessonSupplySetup('slow'),
  ['源端时间常数设为 256 格。持续驱动 12 个周期，读出峰值位移百分比。','With a 256-tick source constant, what peak travel occurs over twelve cycles of sustained drive?'],
  ['指令电压高于静态拉入值。观察窗口有限，不能据此判定长期稳定。','The command exceeds static pull-in. A finite observation window cannot establish long-term stability.'],
  p=>100*lessonSupplyRun(p,'sustain').peak,52.53,2,'%')

function lessonRecoverySetup(name,rule,phase,delay){
  return {...lessonSupplySetup(name),recovery:{rule,phase,delay}}
}
function lessonRecovery(p){
  const line=recoveryTimeline(p.readout.config,p.readout.drive,p.supply)
  return recoveryReading(line,recoverySchedule(line),p.recovery)
}
const lessonLimit=n=>n<0?null:n
addLesson('22A','recovery',lessonRecoverySetup('safe',0,0,32),
  ['源端时间常数取 8 格。从零逐格增加延迟，记录当前相位下能连续通过的最大延迟格数。','Set the source time constant to eight ticks. Starting at zero, find the largest delay for which every delay up to it still works at this phase.'],
  ['第 320 格报警。逐格对照最后一次有效切断和下一格的差异。','The trip occurs at tick 320. Compare the last successful switch with the very next tick.'],
  p=>lessonLimit(lessonRecovery(p).phaseMax),42)
addLesson('22B','recovery',lessonRecoverySetup('safe',0,17,26),
  ['源端时间常数取 8 格。从零逐格增加延迟，找出所有相位都能通过的最大连续延迟格数。','Keep the eight-tick source time constant. Starting at zero, find the largest delay through which every phase stays protected.'],
  ['第 17 相位报警最晚。检查延迟 25 和 26 的差异。','Phase 17 trips last. Compare delays 25 and 26.'],
  p=>lessonLimit(lessonRecovery(p).allMax),25)
addLesson('22C','recovery',lessonRecoverySetup('residual',0,0,32),
  ['源端时间常数取 4 格，延迟 32 格。统计完成切断并避免触限的相位数。','With a four-tick source and a delay of 32, how many phases switch and avoid the stop?'],
  ['同一报警规则下，采样偏移改变了首报所在的物理时钟沿。','A change of sampling phase shifts the first trip edge under the same rule.'],
  p=>lessonRecovery(p).coverage,9)
addLesson('22D','recovery',lessonRecoverySetup('safe',1,0,0),
  ['连续四次达到 1504 才报警。数出触限前未报警的相位。','For four consecutive codes at or above 1504, how many phases fail to trip before the stop?'],
  ['延迟已经为零。先看触限前还能采到几个点。','Delay is already zero. Count the samples available before the stop.'],
  p=>lessonRecovery(p).missed,32)
addLesson('22E','recovery',lessonRecoverySetup('slow',3,30,291),
  ['慢充电时，各相位都须在窗口内切断且避免触限。找出从零起连续可用的最大延迟格数。','For slow charging, increase the delay from zero. Find the last delay before any phase fails to switch within the window or reaches the stop.'],
  ['观察结束时仍在倒计时的命令未计入成功切断。','A countdown still pending at the end does not count as a completed switch.'],
  p=>lessonLimit(lessonRecovery(p).allMax),290)

function linkExercise(id,scenario,pulse,question,tip,measure,expected){
  addLesson(id,'linkLab',{link:{scenario,pulse}},question,tip,(p,d)=>{
    const trace=linkReplay(d.uart,p.link.scenario)
    return measure(trace.rows[p.link.pulse],trace)
  },expected)
}
linkExercise('23A','captured',7,
  ['原始时序下，标出报头末字节通过后解析器取得同步的拍号。','In the original timing trace, on which tick does the last header byte establish sync?'],
  ['接收器先输出字节，解析器下一拍使用它。','The parser consumes the registered byte one clock later.'],
  r=>r.flags&1?r.parserTick:null,966)
linkExercise('23B','clean',23,
  ['连续发送，记录解析器交付首个有效帧的拍号。','With back-to-back bytes, on which tick is the first frame valid?'],
  ['查看报头之后第 16 个字节的解析时刻。','Read the parser tick on the sixteenth byte after the header.'],
  r=>r.fields?r.parserTick:null,2902)
linkExercise('23C','bad_stop',8,
  ['拉低停止位。读出报错时已接收的字节数。','How many bytes have been accepted when the low stop bit is reported?'],
  ['坏停止位不会产生有效字节。','A bad stop never produces a valid byte.'],
  r=>r.code?r.received:null,8)
linkExercise('23D','dropped_byte',23,
  ['漏掉首个记录字节，读取解析器发现字段错位时的接收字节数。','After dropping the first record byte, how many bytes have been accepted when the field error appears?'],
  ['错误位置用本次接收前的计数，接收总数已包含当前字节。','The error position uses the earlier count. The accepted total includes this byte.'],
  r=>r.code?r.received:null,24)
linkExercise('23E','header_interference',15,
  ['改写报头，读取解析器重新同步时的接收字节计数。','After changing the header, read the accepted byte count when the parser regains sync.'],
  ['后续输入含完整的八字节新报头。','The rest of the sequence contains a complete new eight-byte header.'],
  r=>r.flags&1?r.received:null,16)
linkExercise('23F','false_start',0,
  ['低脉冲只有三拍，定位起始位错误送达解析器的拍号。','For a three-clock low pulse, on which tick does the start error reach the parser?'],
  ['输入同步需要两拍，确认起始位再等六拍，解析器再等一拍。','Allow two synchronizer clocks, six more to check the start and one to reach the parser.'],
  r=>r.code===1?r.parserTick:null,34)

function faultExercise(id,frame,offset,bit,repeat,question,tip,measure,expected){
  addLesson(id,'faultLab',{fault:{frame,offset,bit,repeat}},question,tip,
    (p,d)=>measure(faultStudy(d.uart.bytes,p.fault)),expected)
}
faultExercise('24A',0,15,0,false,
  ['翻转首帧样本数的最低位，记录首次检测到差异的组内序号。','Flip the lowest bit of the sample count in the first frame. At which slot can the checker first detect a difference?'],
  ['序号从 0 开始。首帧提供对照值，第二帧到达后才能比较。','Slots start at zero. The first record supplies the reference. Comparison starts with the second.'],
  s=>s.first,1)
faultExercise('24B',9,15,0,false,
  ['改动同组末帧的有效样本数，查首次差异的组内序号。','Change the sample count in the last record. At which slot is the difference first visible?'],
  ['本次核对需要包括最后一次输入，不能提前输出整组结果。','The final result must include the last input.'],
  s=>s.first,9)
faultExercise('24C',0,15,0,true,
  ['十帧的同一位一起翻转。统计核对字段与首帧不同的帧数。','With the same flip in all ten records, how many signatures differ from the first?'],
  ['比较原始值和修改值。同组一致仍可能与原始记录不同。','Compare each edited value with the original. A shared error can leave all ten records in agreement.'],
  s=>s.error?null:s.rows.filter(r=>r.difference).length,0)
faultExercise('24D',0,5,0,false,
  ['翻转首帧规则编号的最低位，读取解析器错误编号。','Toggle the low bit of the rule in record zero. Which parser error code appears?'],
  ['修改后的各字段仍可解码，但记录顺序不符。','The fields are individually valid, but the order has changed.'],
  s=>s.error?.code??null,5)
faultExercise('24E',0,12,1,false,
  ['把首帧连续计数从 1 改成 3，记录解析器报错位置。','Change the first run length from 1 to 3. What byte position does the parser report?'],
  ['八字节报头加首条记录的前 15 字节。','Count the eight header bytes and the first 15 bytes of the record.'],
  s=>s.error?.position??null,23)
faultExercise('24F',7,12,0,false,
  ['翻转第 7 帧连续计数的最低位。把整组差异掩码换算成十进制。','Flip the low bit of the run length in record 7. What is the decimal group mask?'],
  ['差异掩码最低位对应连续计数，次低位对应样本数。','Mask bit zero represents the streak and bit one the sample count.'],
  s=>s.mask,1)

function meterExercise(id,patch,question,tip,measure,expected,places=0,unit=''){
  addLesson(id,'meterLab',{...lessonProbe(),meter:{...METER_DEFAULT,...patch}},question,tip,
    p=>measure(meterStudy(p.readout.config,p.meter)),expected,places,unit)
}
meterExercise('25A',{},
  ['在 30% 行程处取样。数出同一码对应的独立位移区间。','Sample at 30% travel. How many separate intervals give the same code?'],
  ['沿横线检查两侧。区间边界由半整数决定。','Trace the horizontal line across both slopes. Half-integers set the edges.'],
  s=>s.selected.cells.length,2)
meterExercise('25B',{trackTicks:2},
  ['充电缩短到两拍，读取 30% 行程处的码值。','With two charging ticks, what code appears at 30% travel?'],
  ['电容越大，充到相同电压所需的时间越长。','A larger capacitor takes longer to reach the same voltage.'],
  s=>s.actual,993)
meterExercise('25C',{trackTicks:16,senseTicks:2},
  ['充电 16 拍，RC 基准两拍，统计全行程覆盖的整数码。','Charge for 16 ticks with a two-tick RC scale. How many codes occur over the stroke?'],
  ['从最小码数到最大码，两端均包含在内。','Count from minimum to maximum, including both ends.'],
  s=>s.curve.count,889)
meterExercise('25D',{code:1143},
  ['输入 1143。数出未取整响应恰好等于 1143 的位置。','Enter 1143. At how many positions does the unrounded response equal 1143 exactly?'],
  ['比较响应峰值与目标码中心。能读出整数码，并不保证能达到其中心。','Compare the peak to the bin center. A reachable bin may have an unreachable center.'],
  s=>s.selected.roots.length,0)
meterExercise('25E',{trackTicks:31},
  ['充电 31 拍。统计仍对应两个分离区间的码值个数。','With 31 charging ticks, how many codes still have two disjoint intervals?'],
  ['比较峰值和终点的整数码。两个斜率异号的分支会在最高码内相接。','Compare the peak and endpoint codes. The two slopes meet in the top bin.'],
  s=>s.curve.sharedCount,0)
meterExercise('25F',{biasPct:40},
  ['激励升至 40% Vπ，读取一次测量从电源取得的能量。','At 40% Vπ, how much energy does one reading draw from the probe source?'],
  ['将激励减半，比较供能与标定后的读数。','Halve the bias and compare the source work and calibrated code.'],
  s=>s.source,55.404,3,'fJ')

function loadingExercise(id,name,question,tip,measure,expected,places=0,unit=''){
  const {config,drive,meter,loading}=loadingCase(name)
  addLesson(id,'loadingLab',{...lessonProbe(config,0,0,drive),meter,loading},question,tip,p=>
    measure(loadingPair(p.readout.config,p.readout.drive,p.meter,p.loading,{trace:false})),expected,places,unit)
}
loadingExercise('26A','induced',
  ['驱动为 92% Vπ。接入检测支路，记录触限时刻。','At 92% Vπ, when does the plate reach the stop with the sense branch connected?'],
  ['比较两条轨迹的峰值。保持电容只在充电结束后才接入。','Compare the two peak travels. The hold capacitor connects only after charging.'],
  r=>r.on.hitUs,11.2231,4,'µs')
loadingExercise('26B','probe',
  ['驱动电压为零。统计触限前完整读出的次数。','With zero drive, how many readings complete before the stop?'],
  ['最后一次充电被触限打断，剩余的电场能还在。','The stop interrupts the last charge, leaving stored field energy.'],
  r=>r.on.samples.length,16)
loadingExercise('26C','rebound',
  ['回程第 13 号样本。用极板运动时的码值减去固定极板时的码值。','For sample 13 on return, what is the moving code minus the fixed code?'],
  ['比较充电开始与结束时的位置。回程时电容在下降。','Compare travel at the start and end of charging. Capacitance falls during return.'],
  r=>r.selected?.delta??null,1)
loadingExercise('26D','partial',
  ['相位取 31。统计完整读数中，有多少与极板固定在各次充电结束位置时的码值不同。','At phase 31, how many complete readings differ from the fixed code at the final position of each charge?'],
  ['末尾跨出观察窗的充电没有产生数字读数。','The charge that crosses the end of the window produces no reading.'],
  r=>r.on.wrong,44)
loadingExercise('26E','slow',
  ['四周期斜坡。接入检测支路后，记录触限时刻。','With a four-period ramp, when does the probed plate reach the stop?'],
  ['先看未接入时的峰值，再检查橙线末端。','Read the peak without sensing, then inspect the orange endpoint.'],
  r=>r.on.hitUs,55.7928,4,'µs')
loadingExercise('26F','step',
  ['比较默认阶跃下的两条轨迹，求检测支路使触限提前的纳秒数。','For the default step, by how many nanoseconds does sensing advance the stop?'],
  ['用未接入时的触限时刻减去接入后的触限时刻，再换算成纳秒。','Subtract the stop time with the probe connected from the time without it. Convert the difference to nanoseconds.'],
  r=>r.off.hitUs===null||r.on.hitUs===null?null:(r.off.hitUs-r.on.hitUs)*1000,15.651,3,'ns')

function dualExercise(id,patch,circuit,question,tip,measure,expected,places=0,unit=''){
  const setup={...lessonProbe(),meter:{...METER_DEFAULT,...circuit},dual:{...DUAL_DEFAULT,...patch}}
  addLesson(id,'dualLab',setup,question,tip,p=>{
    const scale=dualScale(p.readout.config,p.meter)
    return measure(prepareDual(p.meter).inspect(p.dual),scale)
  },expected,places,unit)
}
dualExercise('27A',{firstTicks:8,secondTicks:0,tolerance:0},{},
  ['单次充电 8 拍，读数无偏移。数出当前码对应几个互不相连的位移区间。','With one eight-tick charge and no error, how many intervals match the code?'],
  ['比较 25 区中同一码的两段位移。','Compare the two intervals for the same code in 25.'],
  r=>r.cells.length,2)
dualExercise('27B',{tolerance:0},{},
  ['加测两拍，误差取零。计算两个读数共同允许的跨度。','Add a two-tick reading with zero error. How wide is the joint range in nanometers?'],
  ['分别反演两个码，再求区间交集。','Invert each code separately, then intersect the intervals.'],
  (r,s)=>r.diameter*s.nm,5.189,3,'nm')
dualExercise('27C',{firstTicks:1,secondTicks:29,focus:'worst'},{},
  ['两次读数各允许偏差一档。查 1 拍与 29 拍组合的最坏跨度。','With one code of error per reading, what is the worst span for 1 and 29 ticks?'],
  ['最坏跨度包含所有兼容位置之间的间隔。','The worst span includes gaps between compatible intervals.'],
  (r,s)=>r.plan.diameter*s.nm,9.792,3,'nm')
dualExercise('27D',{firstTicks:1,secondTicks:5,budget:8},{},
  ['限制为八拍。统计可行方案。','How many schedules fit within eight ticks?'],
  ['每次读取留一拍放空。两次读取交换顺序只记一次。','Reserve a reset tick per reading and count reversed pairs once.'],
  r=>r.ranking.rows.length,16)
dualExercise('27E',{firstTicks:31,secondTicks:0},{holdRatio:8,parasiticPct:100},
  ['保持比为 8，寄生比为 100%。查最优单次方案的最坏跨度。','Set the hold ratio to 8 and parasitic capacitance to 100%. For the best single reading, find the widest possible position range.'],
  ['单次和双次使用同一个总拍数上限。','Both schedule types get the same total tick budget.'],
  (r,s)=>r.ranking.single.diameter*s.nm,16.185,3,'nm')
dualExercise('27F',{firstTicks:8,secondTicks:8,focus:'worst'},{},
  ['将相同的八拍充电重复两次，记录最坏跨度。','What is the worst span when the same eight-tick reading is repeated?'],
  ['两次误差可以相同，取平均不能消除共同偏移。','Both errors can agree. Averaging cannot remove a common offset.'],
  (r,s)=>r.plan.diameter*s.nm,1532.652,3,'nm')

let lessonDecoderTable
function decoderExercise(id,first,second,stalls,question,tip,measure,expected){
  addLesson(id,'decoderLab',{decoder:{first,second,stalls}},question,tip,
    p=>measure(decodeBounds(lessonDecoderTable??=decoderTable(),p.decoder)),expected)
}
decoderExercise('28A',1023,1026,0,
  ['在最宽区间内用定点上界减去下界，记录相差的格数。','For the widest interval, subtract the lower fixed-point bound from the upper bound. Report the number of steps.'],
  ['两端向外取整，保留连续模型的全部可行位置。','Round outward to keep every feasible position.'],
  r=>r.fixed[1]-r.fixed[0],322)
decoderExercise('28B',711,1808,0,
  ['先取整会得到虚假交集，检查电路实际返回的状态码。','Rounding before intersection creates a false overlap. Which status does the decoder return?'],
  ['比较两个分界编号。第一段的右界仍在另一段的左界之前。','Compare cut indices. The earlier interval ends before the other starts.'],
  r=>r.status,3)
decoderExercise('28C',625,1832,0,
  ['第一条串口记录使用末端分支。读出定点下界。','The first serial record uses the branch near the end of travel. Read its lower bound in fixed-point units.'],
  ['同一个读数可能对应两段位移。看第二个读数，选靠近 0.8 的那一段。','The second reading has two preimages. Check the one near 0.8.'],
  r=>r.fixed[0],52417)
decoderExercise('28D',970,1258,5,
  ['接收端暂停五拍。标出取走结果的拍号。','After five stalled ticks, on which edge is the result consumed?'],
  ['从请求拍 0 开始，只有响应和接收同时有效才交付。','Start at request edge 0. Transfer needs both response and take.'],
  r=>r.returnEdge,9)
decoderExercise('28E',8191,0,2,
  ['两个读数都越界，记录优先返回的状态码。','Both readings are outside the domain. Which status has priority?'],
  ['电路先检查短脉宽的读数。','The short reading is tested first.'],
  r=>r.status,1)
decoderExercise('28F',1025,1028,15,
  ['最后一条串口记录暂停接收十五拍。定位最早可再提交请求的拍号。','Stall the receiver for 15 ticks on the last serial record. Find the earliest edge when the next request can be accepted.'],
  ['取走结果后的下一拍才回到就绪状态。','Ready returns one edge after the result is consumed.'],
  r=>r.nextEdge,20)

function burstExercise(id,name,question,tip,measure,expected,places=0,unit=''){
  const {config,drive,meter,burst}=burstCase(name)
  addLesson(id,'burstLab',{...lessonProbe(config,0,0,drive),meter,burst},question,tip,p=>
    measure(burstRun(p.readout.config,p.readout.drive,p.meter,p.burst)),expected,places,unit)
}
burstExercise('29A','ramp',
  ['默认斜坡下，只看解码器接受的各组读数。数出返回区间未覆盖第二次采样位置的组数。','On the default ramp, how many accepted pairs give an interval that excludes the plate position at the second sample?'],
  ['第 65 组的区间只有 10 个定点单位宽。对照第二次采样时的仿真位置和区间上界。','Frame 65 spans only ten fixed-point units. Compare the simulated position at the second sample with the upper bound.'],
  r=>r.counts.miss,44)
burstExercise('29B','reverse',
  ['先长后短。统计被拒绝的读数组数。','How many pairs are rejected with the long pulse first?'],
  ['先看解码器是否接受读数，再检查返回区间。即使全部接受，第二次采样时的位置仍可能落在区间外。','Check coverage at the second sample. Even a run with no rejections can miss positions.'],
  r=>r.counts.reject,0)
burstExercise('29C','step',
  ['选阶跃的首组读数，标出长脉冲结束的拍号。','At which tick does the long pulse in the first step frame finish?'],
  ['短脉冲充电一拍，放空一拍，再开始长脉冲。','Charge for one tick, reset for one tick and then start the long pulse.'],
  r=>r.frames[0]?.b.tick??null,31)
burstExercise('29D','rescue',
  ['第 0 组共有九种偏移组合。数出其中多少个区间包含第二次采样时的位置。','In frame 0, how many of the nine offset pairs give an interval containing the position at the second sample?'],
  ['逐格检查两次偏移的组合。两种读数误差都取整数。','Inspect every offset pair. Both offsets are integers.'],
  r=>r.frames[0]?.offsets.filter(x=>x.state==='cover').length??null,2)
burstExercise('29E','return',
  ['找到回程中偏差最大的一组，读取有符号距离。','On return, what is the signed distance in nm for the largest miss?'],
  ['第二次采样时的位置低于区间下界，距离记为负。','A true position below the lower bound gives a negative value.'],
  r=>r.worst?r.worst.decision.error*r.run.device.gapUm*1000:null,-24.26,2,'nm')
burstExercise('29F','partial',
  ['首拍取 31。统计观察期内完成的读数组数。','With the first tick at 31, how many pairs finish within the observation window?'],
  ['最后一次短充电完成时，已没有时间完成另一半。','The last short charge completes with no time left for its partner.'],
  r=>r.frames.length,191)

function envelopeExercise(id,name,question,tip,measure,expected,places=0,unit=''){
  const {config,drive,meter,burst,envelope}=envelopeCase(name)
  addLesson(id,'envelopeLab',{...lessonProbe(config,0,0,drive),meter,burst,envelope},question,tip,p=>{
    const r=burstRun(p.readout.config,p.readout.drive,p.meter,p.burst,{trace:true})
    return measure(envelopeStudy(prepareEnvelope(p.envelope),r),r.run.device.gapUm/1000)
  },expected,places,unit)
}
envelopeExercise('30A','ramp',
  ['第 65 组，只用本组读数。求允许位置的总宽度。','At frame 65, what is the total width in nm using this pair alone?'],
  ['先按速度上限扩展第一次读数允许的位置区间，再与第二次读数允许的区间求交。','Expand the position interval from the first sample using the speed limit. Intersect it with the interval from the second sample.'],
  (s,k)=>s.rows[65]?s.rows[65].pair.width*k:null,23.6,1,'nm')
envelopeExercise('30B','tight',
  ['上限降至每拍 300 ppm，定位前向计算最先出现冲突的组号。','Lower the speed limit to 300 ppm per tick. Locate the first frame where the forward estimate has no possible position left.'],
  ['逐组都能覆盖，连在一起却违背了速度限制。','Each pair alone covers its endpoint but the sequence conflicts with the speed cap.'],
  s=>s.diagnostics.firstConflict,65)
envelopeExercise('30C','reverse',
  ['先用长脉冲。统计前向计算给出的区间包含第二次采样时仿真位置的组数。','With the long pulse first, how many final positions does the forward pass cover?'],
  ['两次采样只隔两拍。按这段时间扩展第一个读数允许的区间。','Only two ticks separate the samples. Use that time to expand the position interval from the first reading.'],
  s=>s.totals.forward.cover,192)
envelopeExercise('30D','fine',
  ['每拍细分为四步，每格 25 ppm。回看全程，记录第 65 组的总宽度。','Using four substeps and 25 ppm cells, what is the smoothed width in nm at frame 65?'],
  ['后续读数也能约束较早的位置。','Later readings can constrain earlier positions.'],
  (s,k)=>s.rows[65]?s.rows[65].smooth.width*k:null,16.9,1,'nm')
envelopeExercise('30E','fast',
  ['阶跃，每拍 6000 ppm，统计全程复核覆盖的组数。','For a step at 6000 ppm per tick, how many pairs does smoothing cover?'],
  ['只统计两次脉冲都完成的组。','Count frames with both pulses complete.'],
  s=>s.totals.smooth.cover,13)
envelopeExercise('30F','split',
  ['第 8 组只用两次读数。数出允许位置分成的区间数。','How many separate intervals does frame 8 permit using its pair alone?'],
  ['高位移处还有一小段，与主区间之间有空隙。','A short interval near the travel limit is separated from the main one by a gap.'],
  s=>s.rows[8]?.pair.ranges.length??null,2)

function tubeExercise(id,name,question,tip,read,expected,places=0,unit=''){
  addLesson(id,'tubeLab',{tube:TUBE_EXAMPLES[name]},question,tip,
    (p,data)=>read(tubeStudy(data.tube,p.tube)),expected,places,unit)
}
tubeExercise('31A','missed',
  ['先短后长，找出全程速度峰值所在时钟周期的起始编号。','With the short pulse first, which tick contains the global speed peak?'],
  ['每拍检查左右端点，还要检查两端之间的速度。','Compare the endpoints of each tick with speeds between them.'],
  r=>r.peakTick,2082)
tubeExercise('31B','reverse',
  ['先长后短，读出所选拍的速度峰值下界，以每拍 ppm 计。','Use the long pulse first. For the selected tick, read the lower bound on peak speed in ppm per tick.'],
  ['读取连续峰值区间的左端。','Read the left endpoint of the continuous peak bracket.'],
  r=>r.event.peak[0]/1e6,408.342849,6,'ppm')
tubeExercise('31C','boundary',
  ['在跨界示例中计算峰值上下界之差，以每拍 10⁻¹² 个间隙为单位。','In the boundary example, how many units of 10⁻¹² gap per tick separate the peak bounds?'],
  ['阈值落在上下界之间时，保留区间判定。','A cap inside the bracket calls for an interval verdict.'],
  r=>r.event.peak[1]-r.event.peak[0],1)
tubeExercise('31D','limit',
  ['先短后长。数出拍内峰值确定高于两端的拍数。','With the short pulse first, how many ticks have a peak provably above both ends?'],
  ['需要峰值下界高于两端速度的上界。','The lower peak bound must exceed the upper bound on both edges.'],
  r=>r.count,15)
tubeExercise('31E','largest',
  ['计算第 3368 拍的速度峰值至少比两端较大速度高出多少，以每拍 10⁻¹² 个初始间隙为单位。','For tick 3368, find how far the peak must exceed the faster endpoint. Use units of 10⁻¹² of the gap per tick.'],
  ['用峰值下界减去两个端点速度中较大值的上界。','Subtract the upper bound on the faster endpoint from the lower bound on peak speed.'],
  r=>r.event.excess[0],2630)
tubeExercise('31F','close',
  ['计算所选拍内峰值时刻区间的宽度，以 1/65536 拍为单位。','Read the width of the interval containing the peak time. Use units of 1/65536 of a tick.'],
  ['峰值时刻按子区间给出。','The peak time lies within a subinterval.'],
  r=>r.event.to-r.event.from,1)

function observerExercise(id,name,question,tip,read,expected,unit=''){
  addLesson(id,'observerLab',{observer:OBSERVER_EXAMPLES[name]},question,tip,
    (p,data)=>read(observerStudy(data.observer,p.observer)),expected,0,unit)
}
observerExercise('32A','hole',
  ['第 786 条。只保留最外两端时，统计被误收的短码。','At record 786, how many short codes would pass incorrectly if only the outer endpoints were saved?'],
  ['查看填平缺口后多接收的码数。','Count false acceptances after filling the gap.'],
  r=>r.hole.falseCodes.length,20)
observerExercise('32B','split',
  ['第 769 条。计算两段可行位置的总宽度。','What is the combined width of the two intervals at record 769 in ppm?'],
  ['分别计算两段的宽度再相加。','Add the two widths, excluding the gap.'],
  r=>r.selected.width,2500,'ppm')
observerExercise('32C','tail',
  ['第 770 条。读出保留区间的下界。','At record 770, what is the lower endpoint of the surviving interval in ppm?'],
  ['短窗读数只和右边一段相交。','The short reading intersects only the right branch.'],
  r=>r.selected.ranges[0][0],799800,'ppm')
observerExercise('32D','blocked',
  ['第 777 条的读数本身有效，检查电路返回的状态编号。','At record 777 the code itself is valid. Which status number does the circuit return?'],
  ['检查上一条是否已无可行位置。','Check whether the previous set was already empty.'],
  r=>r.selected.status,3)
observerExercise('32E','restart',
  ['在第 776 条重新开始，统计与原始串口记录不同的条数。','How many records change when a new run starts at record 776?'],
  ['下一轮的起始信号会消除本次修改的影响。','The next start removes the effect of this edit.'],
  r=>r.changes.length,2)
observerExercise('32F','corrupt',
  ['将第 130 条改为 624，统计回放内容随之改变的记录数。','Change record 130 to 624. How many records differ from the original replay?'],
  ['计入被改的这一条和所有受影响的后续记录。','Include the edited record and all affected successors.'],
  r=>r.changes.length,254)

function diagnosisExercise(id,name,question,tip,read,expected){
  addLesson(id,'diagnosisLab',{diagnosis:DIAGNOSIS_EXAMPLES[name]},question,tip,
    (p,data)=>read(diagnosisStudy(data.diagnosis,p.diagnosis)),expected)
}
diagnosisExercise('33A','late',
  ['第 132 条出错。标出前向估计第一次矛盾的记录编号。','After a change to reading 132, which reading first conflicts with the history?'],
  ['比较被改动的记录编号和第一次出现冲突的记录编号。','Compare the edited and first conflicting indices.'],
  r=>r.firstConflict,134)
diagnosisExercise('33B','unique',
  ['假定只翻转了一位。从唯一通过检查的修复方案中读出原始码值。','Assume exactly one bit changed. What was the unique original code?'],
  ['查看单比特修复列表。','Read the one-bit correction list.'],
  r=>r.bitRepairs[0].corrected,1024)
diagnosisExercise('33C','located',
  ['定位到第 57 条后，统计剩余的单比特修复方案。','How many one-bit corrections remain after locating the error at reading 57?'],
  ['同一条记录的不同位可以给出不同原码。','Different bits at one index can lead to different original codes.'],
  r=>r.bitRepairs.length,2)
diagnosisExercise('33D','seven',
  ['先长后短。统计单比特修复涉及的不同位置。','In this long-first example, how many distinct indices could contain the flipped bit?'],
  ['按记录编号去重。','Count distinct reading indices.'],
  r=>r.positions,2)
diagnosisExercise('33E','silent',
  ['这条序列未触发矛盾。统计全程仍与约束相容的单比特改动。','With no conflict, how many one-bit changes across the run still obey the bounds?'],
  ['兼容并不表示原码没有变化。','A compatible history can include a changed code.'],
  r=>r.bitRepairs.length,1141)
diagnosisExercise('33F','range',
  ['允许一条记录任意出错，统计能替换越界码 624 的不同取值。','Allow one arbitrary word error. How many replacement values restore consistency after code 624?'],
  ['统计全部修复值，包括需要翻转多位的值。','Include values requiring more than one bit change.'],
  r=>r.total,6)

function enduranceExercise(id,name,question,tip,read,expected){
  addLesson(id,'enduranceLab',{endurance:ENDURANCE_EXAMPLES[name]},question,tip,
    p=>read(stressBlock(p.endurance.profile,p.endurance.offset).rows[p.endurance.tick]),expected)
}
enduranceExercise('34A','delay',
  ['块偏移为 2，延迟 511 拍。记下开始断电的拍号。','At block offset 2 the delay is 511. At which tick does the cut start?'],
  ['块内拍号从 0 开始，暂停采样时延迟仍在计时。','Ticks start at zero. The delay advances even during pauses.'],
  r=>r.due===null?-1:r.due-1,513)
enduranceExercise('34B','overflow',
  ['偏移 3。读出第 258 拍后已接收的有效样本数。','At offset 3 how many samples have been accepted after tick 258?'],
  ['首次溢出发生在接收第 257 个样本时。','Overflow first asserts on acceptance of sample 257.'],
  r=>r.accepted,257)
enduranceExercise('34C','index',
  ['偏移 4，第 257 拍。查首次触发记录中的样本编号。','At offset 4, tick 257, which index is stored for the first trip?'],
  ['样本编号从 0 开始。','Accepted sample indices start at zero.'],
  r=>r.first_index,255)
enduranceExercise('34D','sixteen',
  ['块偏移为 5。数出截至首次报警那一拍连续达到阈值的样本数。','At offset 5, how long is the high streak at the first trip?'],
  ['等于设定值也计入连续长度。','Equality with the captured threshold counts.'],
  r=>r.run_length,16)
enduranceExercise('34E','rearm',
  ['偏移 7。读取第 513 拍断电输出的逻辑值，填 0 或 1。','At offset 7, tick 513, is the cut output zero or one?'],
  ['检查第 4 拍的重新使能是否取消了旧的断电计划。','Check whether rearming at tick 4 cancelled the previous deadline.'],
  r=>r.cut_active,0)
enduranceExercise('34F','last',
  ['线程 1。查最后一个块接收的有效样本数。','How many valid samples did the last block of thread 1 accept?'],
  ['查看第 2047 拍后累计的有效样本。','Read the accepted total after tick 2047.'],
  r=>r.accepted,1790)

function spectrumExercise(id,name,question,tip,read,value,places=6){
  addLesson(id,'spectrumLab',{spectrum:SPECTRUM_EXAMPLES[name]},question,tip,
    (p,d)=>read(spectrumStudy(d.flex,p.spectrum)),value,places)
}
spectrumExercise('35A','odd',
  ['第二阶振型，计算左半电极读数减去右半电极读数的差。','What is the left minus right signal for the second mode?'],
  ['读数异号，做差后幅值加倍。','The two readings have opposite signs. Subtraction doubles their magnitude.'],
  x=>x.signal.difference,2.014143)
spectrumExercise('35B','even',
  ['中点达到临界位移的 99% 时，求第一阶频率与零偏基频之比。','At 99% of the critical midpoint displacement, what is the first frequency divided by the zero-bias fundamental?'],
  ['在阶次按钮中读取频率比。','Read the frequency ratio on the first mode button.'],
  x=>x.branch.ratio,0.163977)
spectrumExercise('35C','offset',
  ['把分界移至梁长的 53%，读取第一阶振型的差分信号。','What is the differential signal for the first mode at a 53% split?'],
  ['把分界移回正中，可以消除这一项。','Returning the split to the center cancels this term.'],
  x=>x.signal.difference,0.339152)
spectrumExercise('35D','limit',
  ['取最后两个正电压裕量，求基频曲线的对数斜率。','What is the log slope of the fundamental between the last two positive voltage margins?'],
  ['把算出的斜率和四次方根的指数对照。','Compare with the exponent of the fourth root.'],
  x=>x.selected.exponent,0.249984)
spectrumExercise('35E','neutral',
  ['在静态吸合点读出第一阶频率比。','At the static fold, what is the first frequency ratio?'],
  ['此时第一阶失去恢复刚度。','The first mode loses its restoring stiffness here.'],
  x=>x.branch.ratio,0,0)
spectrumExercise('35F','fourth',
  ['梁长 300 µm，计算第四阶频率与零偏基频之比。','What is the fourth frequency of the 300 µm beam divided by its zero-bias fundamental?'],
  ['频率比始终以同一根梁的零偏基频为分母。','The denominator is the unbiased fundamental for this beam.'],
  x=>x.branch.ratio,5.593305)

function ringExercise(id,name,question,tip,read,value,places=6,unit=''){
  addLesson(id,'ringLab',{ring:RING_EXAMPLES[name]},question,tip,
    (p,d)=>read(ringStudy(d.flex,p.ring)),value,places,unit)
}
ringExercise('36A','split',
  ['保留四个对称振型。以零偏周期为单位读出中点触限时间。','Using four symmetric modes, find when the midpoint reaches the stop. Give the time in periods at zero bias.'],
  ['读取四项轨迹的末点。','Read the end of the four-mode trace.'],
  a=>a.many.hit,1.034609,6,'T₀')
ringExercise('36B','four',
  ['电压取 92.4%，记录四项解的采样峰值占气隙的百分比。','At 92.4% voltage, read the highest sampled displacement for four modes as a percentage of the gap.'],
  ['点峰值，与四周期末点比较。','Select Peak and compare with the end of the four cycles.'],
  a=>100*a.many.rows[a.many.peak].u,66.0964,4,'%')
ringExercise('36C','six',
  ['相同电压下改用六项，以零偏周期为单位读取触限时间。','Keep the voltage fixed and use six modes. Read the time to the stop in periods at zero bias.'],
  ['对照图上曲线的末点与下方自适应积分记录，填图上的末点时刻。','Compare the endpoint and the adaptive result below. Use the lab endpoint.'],
  a=>a.many.hit,1.245008,6,'T₀')
ringExercise('36D','early',
  ['半个周期时，求整片电容与初始值之比。','At half a period, what is the full capacitance relative to its initial value?'],
  ['读取梁形下方的 C/C₀。','Read C/C₀ below the shape.'],
  a=>a.current.cap,1.524535)
ringExercise('36E','lossless',
  ['无阻尼时，读取第四个周期末的累计耗散。','How much dissipation accumulates over four cycles without damping?'],
  ['展开当前时刻的能量收支。','Inspect the energy terms.'],
  a=>a.current.loss,0,6)
ringExercise('36F','damped',
  ['强阻尼，保留四项，读出触限时累计耗散。','In the high damping example, how much dissipation accumulates at the four-mode stop?'],
  ['展开能量收支，读取耗散一项。','Expand the energy panel and read the dissipation.'],
  a=>a.current.loss,0.534664)

function barrierExercise(id,name,question,tip,read,value){
  addLesson(id,'barrierLab',{barrier:BARRIER_EXAMPLES[name]},question,tip,
    (p,d)=>{
      const s=p.barrier
      return read(barrierStudy(barrierFamily(d.flex,d.barrier,s.model,s.lengthUm),s))
    },value)
}
barrierExercise('37A','edge',
  ['位移界取 68%，启用端部修正。找出通过判据的最高电压，以毫伏计。','At a 68% displacement bound, enable the clamp correction. Find the highest voltage in millivolts that passes all tests.'],
  ['看当前位移界对应的整数毫伏上限。','Read the whole-millivolt limit at this barrier.'],
  x=>x.selected.limit,9708)
barrierExercise('37B','next',
  ['增加 1 mV，统计三个判据中仍通过的个数。','After a 1 mV increase, how many of the three tests still pass?'],
  ['最后一项要求严格大于零。','The last margin must be strictly positive.'],
  x=>x.result.checks.filter(Boolean).length,1)
barrierExercise('37C','plain',
  ['关闭端部修正，读出整条曲线的最高点电压。','Without the clamp correction, what is the highest limit in millivolts?'],
  ['点最高点，读取当前上限。','Choose Highest and read the current limit.'],
  x=>x.maxima[Number(x.settings.ends)].limit,9274)
barrierExercise('37D','tight',
  ['电压取 9.500 V，找出首个能排除的整数位移百分比。','At 9.500 V, find the smallest whole percentage of the gap that the displacement cannot reach under the model.'],
  ['从左向右找上限达到阶跃电压的第一档。','Find the leftmost limit that reaches the step voltage.'],
  x=>x.tight,58)
barrierExercise('37E','low',
  ['电压取 8 V，求最小可证位移界占气隙的百分比。','At 8 V, what percentage of the gap is the tightest verified bound?'],
  ['点最小界，读取滑块的百分数。','Select Tightest and read the percentage.'],
  x=>x.tight,34)
barrierExercise('37F','long',
  ['300 µm 无伸长梁，计算端部修正对最高上限的增量。','For the 300 µm beam without stretching, how many millivolts does the clamp correction add to the highest limit?'],
  ['比较两种判据各自的最高点。','Compare the two peak limits.'],
  x=>x.maxima[1].limit-x.maxima[0].limit,344)

function robustExercise(id,name,question,tip,read,value){
  addLesson(id,'robustLab',{robust:ROBUST_EXAMPLES[name]},question,tip,
    (p,d)=>read(robustStudy(d.refit,d.robust,p.robust)),value)
}
robustExercise('38A','paired',
  ['位移界取 67%。用凸包给出的电压上限减去独立取值的矩形给出的上限，结果用毫伏表示。','Set the displacement bound to 67%. Subtract the limit for independent parameter ranges from the limit for the convex hull. Give the difference in mV.'],
  ['用第二栏的电压上限减去第三栏的。','Subtract the third limit from the second.'],
  x=>x.test.point.paired-x.test.point.corner,316)
robustExercise('38B','corner',
  ['单独取最小模量和最小预应力，读取这档电压上限。','Combine the minimum modulus and minimum prestress. Read the resulting voltage limit in mV.'],
  ['查看图中橙色叉号对应的上限。','Read the limit of the orange cross.'],
  x=>x.selected.limit,9641)
robustExercise('38C','next',
  ['在凸包上限上再加 1 mV，统计十组参数中仍通过的组数。','How many of the ten fits still pass 1 mV above the hull limit?'],
  ['计入全组拟合和九次按梁长整组留出的拟合。','Count the fit using all lengths and the nine fits that each omit one length.'],
  x=>x.test.witnesses.slice(0,10).filter(w=>w.result.proved).length,9)
robustExercise('38D','shift',
  ['把位移界改到 50%，找出限制凸包上限的拟合编号。','At a 50% displacement bound, find the ID of the fit that sets the voltage limit for the convex hull.'],
  ['找差值为零的第一根柱。','Find the first bar with zero difference.'],
  x=>x.test.point.limiting[0],1)
robustExercise('38E','middle',
  ['无伸长、位移 56%。找出限制上限的拟合所留出的梁长。','Without stretching at 56% travel, what beam length in µm did the limiting fit omit?'],
  ['选最低项，核对参数来源。','Select the minimum and read its source.'],
  x=>x.family.fits[x.test.point.limiting[0]].omit,260)
robustExercise('38F','tie',
  ['无伸长、位移 60%。数出上限并列最低的参数组。','Without stretching at 60% travel, how many fits tie for the lowest limit?'],
  ['数出与最低值之差为零的柱。','Count bars with zero difference from the minimum.'],
  x=>x.test.point.limiting.length,2)

function guardExercise(id,name,question,tip,read,value){
  addLesson(id,'guardLab',{guard:GUARD_EXAMPLES[name]},question,tip,
    (p,d)=>{const bounds=guardBounds(d.robust);return read(guardStudy(bounds,p.guard),bounds)},value)
}
guardExercise('39A','single',
  ['翻转一个电压位，读取电路纠正的位号。','One voltage bit flipped. Which position did the circuit change back?'],
  ['读纠正位置，编号从 1 开始。','Read the correction position. Positions start at 1.'],
  x=>x.decoded.changed,3)
guardExercise('39B','double',
  ['同时翻转第 1、3 位，读取综合征。','Flip positions 1 and 3. What is the syndrome?'],
  ['将出错位的编号按位异或。','Take the bitwise XOR of the error positions.'],
  x=>x.decoded.syndrome,2)
guardExercise('39C','address',
  ['读出相邻的正确码字，记录状态码。','Which status code describes an intact word from the adjacent address?'],
  ['比较地址标签和请求地址。','Compare the decoded tag with the requested address.'],
  x=>x.decoded.status,3)
guardExercise('39D','triple',
  ['三位翻转。计算错误上限高出原值的毫伏数。','By how many mV does this three-bit error inflate the limit?'],
  ['用查表输出减去配对上限。','Subtract the paired limit from the output limit.'],
  x=>x.decoded.status<2?x.decoded.limit-x.expected:null,2)
guardExercise('39E','missing',
  ['翻转第 1、2、28 位，读取综合征。','Which syndrome results from flipping positions 1, 2 and 28?'],
  ['总奇偶位对应零列，表中没有编号为 31 的校验列。','Overall parity has a zero column. There is no check column numbered 31.'],
  x=>x.decoded.syndrome,31)
guardExercise('39F','next',
  ['在上限加 1 mV 处，统计会误放行的三位翻转组合。','At the limit plus 1 mV, how many three-bit patterns produce a false pass?'],
  ['查看下方 4,495 组三错的统计。','Check the sweep of all 4,495 triples below.'],
  (x,bounds)=>x.known?guardTriples(bounds,x.settings.request,x.settings.mv).overclaims:null,148)

function foldExercise(id,name,question,tip,read,value){
  addLesson(id,'foldLab',{fold:FOLD_EXAMPLES[name]},question,tip,
    (p,d)=>read(foldStudy(guardBounds(d.robust),p.fold)),value)
}
foldExercise('40A','triple',
  ['把原第 5 帧的三位翻转送入新接线，读取恢复出的地址标签。','What tag does the new wiring recover for the three flips in frame 5?'],
  ['查看接线后那一列，与请求 935 比较。','Compare the wired column to request 935.'],
  x=>x.mixed.decoded.tag,679)
foldExercise('40B','quad',
  ['读地址和请求地址相同。原来的最小码距是 4，接通全部连线后再读一次最小码距。','Match the read and request addresses. Connect every tap and read the new minimum distance. The original distance was 4.'],
  ['查看两列的最小位差。','Read the minimum bit difference for each design.'],
  x=>x.mixed.minimum,6)
foldExercise('40C','cut',
  ['断开 V1 到 T8，统计四位冲突。','How many four-bit collisions appear after removing V1 to T8?'],
  ['数全部冲突，包括超出电压范围的组合。','Include collisions that decode outside the voltage range.'],
  x=>x.mixed.supports.length,4)
foldExercise('40D','v8',
  ['断开 V8 到 T3，统计导致误放行的三位翻转组合。','Disconnect V8 from T3. Count the three-bit flip patterns that cause a false pass.'],
  ['每个误放行的四位冲突对应四个三位组合。','Each four-bit false pass corresponds to four triples.'],
  x=>4*x.mixed.falsePass,12)
foldExercise('40E','five',
  ['读地址与请求地址相同，接通全部连线，读取这组五位翻转后的电压上限。','With all taps and a matched address, what limit in mV results from these five flips?'],
  ['这次翻转超出了四位保证。','This case exceeds the four-bit guarantee.'],
  x=>x.mixed.decoded.status<2?x.mixed.decoded.limit:null,9959)
foldExercise('40F','other',
  ['读址 951，请求 935。叠加三位翻转，读出错误的电压上限。','Read address 951 for request 935. What false limit in mV results from the three flips?'],
  ['错址且同时翻转三位时，检查标签能否与请求相同。','Check whether the tag can match the request after fetching the wrong word and flipping three bits.'],
  x=>x.mixed.decoded.status<2?x.mixed.decoded.limit:null,11109)

function pulseExercise(id,name,question,tip,read,value){
  addLesson(id,'pulseLab',{pulse:PULSE_EXAMPLES[name]},question,tip,
    (p,d)=>read(pulseStudy(d.refit,d.pulse,p.pulse)),value)
}
pulseExercise('41A','edge',
  ['脉宽保持不变。计算联合考虑弯曲与预张力后，电压上限增加了多少毫伏。','How many additional mV does the joint mechanical bound allow?'],
  ['比较同一脉宽下的两个电压上限。','Compare the two voltage limits at the same pulse width.'],
  x=>x.chosen.joint.limit===null?null:x.chosen.joint.limit-x.chosen.base.limit,914)
pulseExercise('41B','next',
  ['电压再加 1 mV，查仍能通过的最大脉宽格数。','Raise the voltage by 1 mV. Find the longest pulse that still passes, in pulse-width bins.'],
  ['一格等于 R Cg₀ 的 1/1024。','Each tick is one 1024th of R Cg₀.'],
  x=>x.last,1023)
pulseExercise('41C','delay',
  ['保持 12 V，脉宽调至最后通过的一格，计算剩余的电压余量。','At 12 V and the last passing width, how many mV remain?'],
  ['用联合上限减去输入电压。','Subtract the applied voltage from the joint limit.'],
  x=>x.chosen.joint.limit===null?null:x.chosen.joint.limit-x.settings.mv,3)
pulseExercise('41D','noShunt',
  ['去掉并联电容，记录最大通过脉宽。','Remove the shunt capacitor. Read the greatest allowed pulse width in bins.'],
  ['读取联合估计的脉宽界。','Read the width limit of the joint estimate.'],
  x=>x.last,870)
pulseExercise('41E','long',
  ['找出任意脉宽都能通过的最高电压。','What is the voltage limit in mV for arbitrary duration?'],
  ['查看脉宽趋于无穷时的上限。','Use the infinite-duration bound.'],
  x=>x.forever,6283)
pulseExercise('41F','thin',
  ['梁长改为 300 µm，位移界取 79%。查限制联合上限的参数组号。','At 300 µm and 79% travel, which fit ID sets the joint limit?'],
  ['读取机械能下界最小的拟合编号。','Find the fit with the lowest mechanical energy bound.'],
  x=>x.chosen.joint.limiting[0],5)

function portExercise(id,name,question,tip,read,value){
  addLesson(id,'portLab',{port:PORT_EXAMPLES[name]},question,tip,
    (p,d)=>read(portStudy(d.refit,d.pulse,p.port)),value)
}
portExercise('42A','late',
  ['比较六档放电电阻，数出关断后才首次触限的档数。','How many of the six paths first hit the stop after switch-off?'],
  ['数一数关断后到达 80% 的行。','Count rows that reach 80% after switch-off.'],
  x=>x.runs.filter(r=>r.cut&&r.hit!==null&&r.hit>r.switchTime).length,2)
portExercise('42B','fast',
  ['放电分母取 4。求峰值位移占间隙的百分比，取最近整数。','At drain divisor 4, what percentage of the gap does the peak reach? Round to the nearest integer.'],
  ['读峰值列，保留到整数百分比。','Round the peak column to whole percent.'],
  x=>Math.round(x.run.peak.u*100),67)
portExercise('42C','dump',
  ['选最快放电路径。求关断瞬间端电压占源电压的百分比，取最近整数。','Select the fastest discharge. Express the terminal voltage at switch-off as a percentage of the supply, rounded to the nearest integer.'],
  ['选择关断点并读取橙色曲线。','Select the switch and read the orange curve.'],
  x=>x.run.cut?Math.round(100*x.run.cut.term):null,73)
portExercise('42D','close',
  ['梁长 280 µm，数出六档中在观察期内避免触限的档数。','At 280 µm, how many paths stay below the stop for the observed interval?'],
  ['关断很晚，查看六个触限时刻。','The switch occurs late. Check all six stop times.'],
  x=>x.runs.filter(r=>r.hit===null).length,0)
portExercise('42E','early',
  ['梁长改为 300 µm。统计触限之前已接入放电电阻的路径。','At 300 µm, how many paths connect the drain before hitting the stop?'],
  ['比较计划切换和实际终点。','Compare the scheduled switch with the actual endpoint.'],
  x=>x.runs.filter(r=>r.cut&&r.cut.cycles<r.final.cycles).length,0)
portExercise('42F','bound',
  ['载入第 41 区临界脉冲，求当前路径最大位移占间隙的百分比，取最近整数。','With the boundary pulse from lab 41, what percentage of the gap does the selected peak reach? Round to the nearest integer.'],
  ['对照模态计算与连续模型的位移界。','Compare the modal result with the continuous bound.'],
  x=>Math.round(x.run.peak.u*100),11)

function packedExercise(id,name,question,tip,read,value){
  addLesson(id,'packedLab',{packed:PACKED_EXAMPLES[name]},question,tip,
    (p,d)=>read(packedStudy(d.packed,p.packed)),value)
}
packedExercise('43A','edge',
  ['扣除固定下降项后，计算位平面额外扣减的毫伏数。','How many mV do bit planes subtract in addition to the fixed decrement?'],
  ['从初始上限中依次扣除固定项和最终上限。','Subtract the fixed term and the final limit from the base.'],
  x=>x.query.base-x.query.bias*x.query.prefix-x.query.limit,74)
packedExercise('43B','next',
  ['脉宽增加一格，求电压上限的降幅。','Increase the pulse width by one bin. How far does the voltage limit drop in mV?'],
  ['新块的初值是旧块末值。','The new base equals the previous block’s last value.'],
  x=>x.query.base-x.query.limit,13)
packedExercise('43C','long',
  ['从请求到应答，数出读取六个位平面所用的时钟数。','How many clocks elapse before a six-plane reply?'],
  ['每平面含四个 16 位字，另计两拍。','Allow four 16-bit words per plane and two extra clocks.'],
  x=>x.query.latency,26)
packedExercise('43D','flat',
  ['选常数块，记录电路实际读取的残差字数。','Select Flat block. How many residual words does the circuit read?'],
  ['查看应答前的地址轨迹。','Inspect addresses before the reply.'],
  x=>x.query.items.length,0)
packedExercise('43E','last',
  ['读取最后一组第 8192 格的电压上限。','What is the mV limit at tick 8192 of the last profile?'],
  ['选择末块并读应答值。','Read the reply in the last block.'],
  x=>x.query.limit,6712)
packedExercise('43F','trim',
  ['前缀含七格。合计固定下降项的毫伏数。','Take the first seven bins. How many mV does the fixed term subtract in total?'],
  ['用每格基准降幅乘前缀长度。','Multiply the base decrement per bin by the number of bins in the prefix.'],
  x=>x.query.bias*x.query.prefix,224)

function gateExercise(id,name,question,tip,read,value){
  addLesson(id,'gateLab',{gate:GATE_EXAMPLES[name]},question,tip,
    (p,d)=>read(gateStudy(d.packed,p.gate)),value)
}
gateExercise('44A','round',
  ['向下取整，计算电压上限被高估的毫伏数。','How many extra mV would rounding down allow?'],
  ['比较上取整和下取整的电压列。','Compare the voltage limits for rounding up and rounding down.'],
  x=>x.comparison.slice(0,2).some(r=>r.limit===null)?null:x.comparison[1].limit-x.comparison[0].limit,12)
gateExercise('44B','edge',
  ['从命令发出算起，标出脉冲结束的拍号。','At which clock does the pulse end after accepting the command?'],
  ['启动前要完成换算和查表。','Include the time spent converting the width and reading the table before the pulse starts.'],
  x=>x.plan.end,1060)
gateExercise('44C','tail',
  ['留一拍关断余量，读取换算后的查表格数。','Include one clock for turn-off. Read the pulse width used for the table lookup, in bins.'],
  ['给持续拍数加上余量后再换算。','Include the tail before converting the duration.'],
  x=>x.plan.width,1025)
gateExercise('44D','abort',
  ['在第 55 拍撤销，统计输出累计为高的拍数。','Cancel at clock 55. How many high clocks were delivered?'],
  ['从撤销拍减去首次为高的拍号。','Subtract the first high edge from the cancellation edge.'],
  x=>x.plan.high,19)
gateExercise('44E','slow',
  ['取最长查表延迟，标出输出开始为高的拍号。','At maximum lookup latency, which edge first drives high?'],
  ['除法、请求和应答均消耗时钟。','Allow clocks for division, request and reply.'],
  x=>x.plan.start,52)
gateExercise('44F','short',
  ['输入一拍。正确换算后记录非零脉宽格数。','For a pulse of one clock cycle, how many bins does the controller request after rounding up?'],
  ['分子小于分母时向上取整。','Round upward when the numerator is smaller than the divisor.'],
  x=>x.plan.width,1)

function durationExercise(id,name,question,tip,read,value){
  addLesson(id,'durationLab',{duration:DURATION_EXAMPLES[name]},question,tip,
    (p,d)=>read(durationStudy(d.packed,p.duration)),value)
}
durationExercise('45A','first',
  ['比较未量化公式和向上取整的结果，统计未量化公式多放行了多少组计时输入。','Compared with rounding up, how many more timing inputs pass when the circuit uses the direct formula?'],
  ['读“上取整少放”一栏。','Read the ceiling loss count.'],
  x=>x.counts.recovered,1852928)
durationExercise('45B','extra',
  ['取序号 832，读取以拍为单位的 RC 下界。','What RC floor corresponds to index 832?'],
  ['序号从 0 开始。','Start counting at zero.'],
  x=>x.request?.rc,127)
durationExercise('45C','outside',
  ['找出总时长首次超过 8 RC 的一组输入，查它预留的关断拍数。','Find the first set of inputs with a total duration above 8 RC. How many clocks does it allow for turn-off?'],
  ['读所选输入的关断余量。','Read the tail for the selected tuple.'],
  x=>x.request?.tail,10)
durationExercise('45D','zero',
  ['统计向下取整会落在零格的输入组数。','How many timing tuples would round down to zero?'],
  ['只看当前档位和电压。','Use the current profile and voltage.'],
  x=>x.counts.zero,696200)
durationExercise('45E','most',
  ['在当前分类中选最后一组输入，算出请求拍数和关断余量之和。','How many clocks in total does the last tuple use?'],
  ['把请求拍数和关断余量相加。','Add the requested clocks and tail.'],
  x=>x.selected?.total,7711)
durationExercise('45F','empty',
  ['将分界两侧分数的分母相加。','What is the sum of the two endpoint denominators?'],
  ['与 RC 下界允许的最大值 16383 比较。','Compare it with the RC floor limit of 16383.'],
  x=>x.bracket[1]+x.bracket[3],16384)

function ratioExercise(id,name,question,tip,read,value){
  addLesson(id,'ratioLab',{ratio:RATIO_EXAMPLES[name]},question,tip,
    (p,d)=>read(ratioStudy(d.packed,p.ratio)),value)
}
ratioExercise('46A','first',
  ['第 16 拍，用右积减去左积。','At clock 16, what is the right product minus the left?'],
  ['使用整数计算，检查右侧余量。','Use the integer products and check the margin.'],
  x=>x.at.margin,7230)
ratioExercise('46B','excess',
  ['计算左积超过右积的差值。','By how much does the left product exceed the right?'],
  ['这组请求在分界外。','This request lies beyond the boundary.'],
  x=>x.at.left-x.at.right,41)
ratioExercise('46C','equal',
  ['两个乘积相等，记录输出状态码。','When the two products are equal, read the output status code.'],
  ['查看最后一拍。','Read the last clock.'],
  x=>x.at.status,1)
ratioExercise('46D','seven',
  ['翻转七位，读取状态码。','What is the status after seven bit flips?'],
  ['检查存储字的综合征。','Inspect the word syndrome.'],
  x=>x.at.status,4)
ratioExercise('46E','mixed',
  ['记录实际读到的地址。','Which address is actually read?'],
  ['把请求地址与错址掩码按位异或。','XOR the request address with the address mask.'],
  x=>x.address,1776)
ratioExercise('46F','cross',
  ['在装错页的示例中，统计额外翻转的位数。','In the example with the wrong ROM page, count the bit flips in addition to the page error.'],
  ['橙色高亮标出被改动的位。','Orange highlights mark flipped bits.'],
  x=>x.settings.bits.length,2)

export const LESSONS=Object.freeze(lessonList)
const lessonIndex=new Map(LESSONS.map(item=>[item.id,item]))
export function lessonById(id){
  if(!lessonIndex.has(id))throw new RangeError('Unknown exercise')
  return lessonIndex.get(id)
}
export function lessonValue(id,project,data){
  const item=lessonById(id)
  const value=item.read(project,data)
  if(value!==null&&!Number.isFinite(value))throw new RangeError('Invalid exercise result')
  return value===null?null:Number(value.toFixed(item.places))
}

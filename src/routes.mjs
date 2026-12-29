import {LESSONS} from './lessons.mjs'
import {bookStats} from './notebook.mjs'

// The order within a route follows one engineering question. Use the section
// recorded in the lesson itself so a reordered navigation bar cannot redirect it.
export const STUDY_ROUTES=Object.freeze([
  {
    title:['读出会错过触限吗？','Can a stop go undetected?'],
    task:['先记录机械触限时刻。保持驱动不变，依次改变采样相位、带宽和码误差，找出报警结论翻转的条件。',
      'Record the mechanical stop. Hold the drive fixed and vary phase, bandwidth and code errors to find when the alarm verdict changes.'],
    sections:['experiment','sweep','audit','phaseLab','flips','paired','design','noise']
  },{
    title:['报警后还有多少时间？','Time left after a trip?'],
    task:['从断电后仍触限的案例出发，分开比较惯性、残余电荷和供电内阻。先解释一条轨迹，再查全网格。',
      'Start with a stop after cutoff. Separate inertia, residual charge and source resistance. Explain one trajectory before inspecting the whole grid.'],
    sections:['cutoff','discharge','supply','recovery','comparison','sensitivity','atlas']
  },{
    title:['一条报警记录可信吗？','Is the trip record reliable?'],
    task:['对齐发送与接收时钟，给一帧记录引入单比特错误。再回到控制器，检查暂停、重新使能和断电期限。',
      'Align the transmitter and receiver clocks and flip one frame bit. Return to the controller to check pauses, rearming and the cut deadline.'],
    sections:['uart','linkLab','faultLab','proofLab','enduranceLab']
  },{
    title:['重复测量改变哪些推断？','Do repeated tests agree?'],
    task:['沿用同一组文献读数，检查逆算的模量和张力如何一起变化。再比较留出误差、测量分配和配对参数界。',
      'Use one published dataset to track how modulus and tension vary together. Compare held-out errors, measurement allocation and paired parameter bounds.'],
    sections:['beam','repeats','refit','allocation','robustLab']
  },{
    title:['一个码能确定位置吗？','One code, one position?'],
    task:['先数出同一码对应的分离区间，再接入探针检查它对运动的影响。比较双次测量与定点解码的上下界。',
      'Count disjoint intervals for one code. Check how the probe changes the motion. Compare dual readings with the fixed-point decoder bounds.'],
    sections:['meterLab','loadingLab','dualLab','decoderLab']
  },{
    title:['两次读数之间发生了什么？','Between two readings?'],
    task:['检查运动中的双次读数是否包住末位，再追查速度界的来源。将区间送入在线观测器，观察错码出现多久后才产生矛盾。',
      'Check whether two moving readings enclose the final position. Trace the speed bound to its source. Feed intervals into the observer and measure the delay before a bad code causes a contradiction.'],
    sections:['burstLab','envelopeLab','tubeLab','observerLab','diagnosisLab']
  },{
    title:['断开电源后梁还会触限吗？','A stop after switch-off?'],
    task:['从平衡分支和振型走到瞬态。对比能量界核验的范围和开关电路仿真的轨迹，留意首次触限发生在断电前还是断电后。',
      'Follow equilibrium branches and modes into transient motion. Compare the energy bound with switched trajectories and locate the first stop relative to switch-off.'],
    sections:['flex','spectrumLab','ringLab','barrierLab','pulseLab','portLab']
  },{
    title:['脉冲门控何时会误放行？','Can the gate let a fault pass?'],
    task:['从存储位翻转和错址入手，沿压缩查表与门控时序检查取整方向。最后用整数乘积复核同一个放行条件。',
      'Trace memory bit flips and wrong addresses into the packed lookup and gate. Check rounding, then reproduce the admission decision with integer products.'],
    sections:['guardLab','foldLab','packedLab','gateLab','durationLab','ratioLab']
  }
].map(r=>Object.freeze({title:Object.freeze(r.title),task:Object.freeze(r.task),sections:Object.freeze(r.sections)})))

export function routeProgress(route,rows){
  if(!STUDY_ROUTES.includes(route))throw Error('Unknown study route')
  bookStats(rows)
  const seen=new Set(rows.map(r=>r.id))
  const items=route.sections.map(section=>{
    const exercises=LESSONS.filter(x=>x.section===section)
    const pending=exercises.filter(x=>!seen.has(x.id))
    return {section,total:exercises.length,checked:exercises.length-pending.length,next:pending[0]?.id??null}
  })
  return {items,total:items.reduce((n,r)=>n+r.total,0),checked:items.reduce((n,r)=>n+r.checked,0),
    next:items.find(x=>x.next)?.next??null}
}

import {SECTIONS} from './project.mjs'

// The report never serializes an entire project or the live document.
// Each section owns an explicit list of parameters and text readouts.
const reportSections={
  experiment:['model','readout display','conclusion state clock gap cap metrics explain legend'],
  sweep:['model','','key','grid'],
  audit:['threshold','','hold rates tradeDetail barKey','bars'],
  phaseLab:['model','readout','phaseVerdict phaseSetup phaseScore phaseNote clockDetail'],
  flips:['model','','flipStats flipRows','flipStats'],
  paired:['model','comparison','pairHeading pairTotals pairProfiles pairTrace','pairProfiles'],
  design:['design','design readout','designChoice designRank designNote designLegend designProbe designAxis','designMap'],
  noise:['noise','noise readout','noiseOutcome noiseSetup noiseCount noiseBounds noiseSummary noiseKey'],
  cutoff:['cutoff','cutoff readout','cutOutcome cutEvents cutSetup cutExplanation cutLegend cutStats'],
  discharge:['discharge','discharge cutoff readout','rcOutcome rcEmpty rcSetup rcReadings rcEnergy rcResidual rcResult rcDetail'],
  comparison:['comparison','policies','cmpOutcome cmpSetup cmpSummary cmpTrace cmpReason'],
  sensitivity:['sensitivity','sensitivity policies','senseOutcome senseSetup senseSummary senseDelta senseVerdict senseKey','senseMap'],
  atlas:['atlas','atlas','atlasCondition atlasCounts atlasExplain atlasBy atlasLegend atlasBin','atlasChart'],
  uart:['uart','uart','uartReadout uartCounts uartVerdict uartWhy uartMargin'],
  beam:['beam','beam','beamSelection beamObservations beamValues beamMaterial beamRounding beamExplain'],
  repeats:['beam','repeatId','repeatSummary repeatBin repeatVerdict repeatBoundary repeatStats repeatAlternatives','repeatHist'],
  flex:['flex','flex','flexStatus flexPercent flexMaterial flexMargins flexMeaning flexAgreement flexConvergence'],
  refit:['refit','refit','refitSelection refitRMSE refitObservation refitEstimate refitExplain','refitErrorChart'],
  allocation:['refit','allocation','planComparison planCurrent planVerdict planBest planFeasible','planFrontier'],
  proofLab:['witness','witness','witnessStatus witnessConfig witnessEdge witnessMetrics witnessNote witnessResult'],
  supply:['supply','supply readout','supplyVerdict supplySetup supplyRead supplyMetrics supplyEnergy supplyBalance'],
  recovery:['recovery','recovery supply readout','recoveryVerdict recoverySetup recoveryStats recoveryDetail recoveryLegend'],
  linkLab:['link','link','linkVerdict linkSummary linkByte linkTime linkExplanation linkRead linkNote'],
  faultLab:['faults','fault','faultVerdict faultChange faultCounts faultExplain faultMetrics faultKey','faultMap'],
  meterLab:['meter','meter readout','meterResult meterShape meterPhysical meterCenters meterStats meterHeat'],
  loadingLab:['loading','loading meter readout','loadingVerdict loadingSetup loadingStats loadingReading loadingLegend loadingHeat'],
  dualLab:['dual','dual meter readout','dualObservation dualMetrics dualTimes dualNotes dualLegend'],
  decoderLab:['decoder','decoder','decoderStatus decoderRanks decoderBounds decoderExplain'],
  burstLab:['burst','burst meter readout','burstVerdict burstSummary burstNumber burstEnd'],
  envelopeLab:['envelope','envelope burst meter readout','envelopeReading envelopeNumber envelopeFocus envelopeWarning'],
  tubeLab:['tube','tube','tubeInterval tubeLocal tubeReadings tubeExplain tubeLegend'],
  observerLab:['observer','observer','observerVerdict observerItem observerValues observerMeaning observerChanges'],
  diagnosisLab:['diagnosis','diagnosis','diagnosisAlarm diagnosisExplanation diagnosisDetail diagnosisProof'],
  enduranceLab:['endurance','endurance','enduranceLocal enduranceCounter enduranceInput enduranceExplanation enduranceMatch endurancePairReport enduranceMinuteDetail prefixResult prefixProof'],
  spectrumLab:['spectrum','spectrum','spectrumValues spectrumSignals spectrumParity spectrumReason spectrumApprox'],
  ringLab:['ring','ring','ringTime ringOne ringOnePeak ringMany ringManyPeak ringEnergy ringLegend'],
  barrierLab:['barrier','barrier','barrierVerdict barrierMeaning barrierMargins barrierSmallest barrierGain'],
  robustLab:['robust','robust','robustSelected robustMaterial robustSource robustBound robustMeaning'],
  guardLab:['guard','guard','guardVerdict guardSummary guardLegend guardOrigin guardWireTime guardClaims','guardBits'],
  foldLab:['fold','fold','foldMessage foldSelection foldAllHeader foldAllCounts'],
  pulseLab:['pulse','pulse','pulseConclusion pulseDuration pulseEnergy pulseText pulseTight pulseBranch'],
  portLab:['port','port','portReading portDetail portResidual portConclusion portBound portScope'],
  packedLab:['packed','packed','packedHead packedSummary packedFormula packedAction packedStatus packedReply'],
  gateLab:['gate','gate','gateRead gateSummary gateDigit gateExplain gateLock'],
  durationLab:['duration','duration','durationBand durationProof durationFormula durationExplain'],
  ratioLab:['ratio','ratio','ratioDigit ratioSummary ratioSyndrome ratioWordHex ratioExplain ratioImage']
}

export function reportContext(project,external=null){
  const {section,format,language}=project
  const n=SECTIONS.indexOf(section)+1
  if(!n||!['zh-CN','en'].includes(language)||!Object.hasOwn(reportSections,section))throw Error('Unknown report section or language')
  const t=(zh,en)=>language==='en'?en:zh
  const [guide,keys,readings,grid]=reportSections[section]
  const settings={}
  for(const key of keys.split(' ').filter(Boolean)){
    if(!Object.hasOwn(project,key))throw Error('Incomplete project')
    settings[key]=project[key]
  }
  if([3,5,6].includes(n))settings.holdSamples=project.readout.config.holdSamples
  if(n===2)settings.grid=t('固定网格 · 186 组','Fixed grid · 186 cases')
  const source=language==='en'&&['model','threshold'].includes(guide)?'README.en.md':'docs/'+guide+t('.md','.en.md')
  let scope=t('这里使用理想模型和数值仿真。结论限于给定输入与观察窗，未校准实际器件。','Idealized simulation for these inputs and observation window. The device has not been calibrated.')
  if(n>=2&&n<=8||n>=11&&n<=13)
    scope=t('仿真数据中的相位共享运动轨迹，相关计数不能直接换算成器件失效率。','Clock phases share simulated motion. Correlated counts do not establish device failure rates.')
  if([14,20,23,24,28,32,33,39,40,43,44,45,46].includes(n))
    scope=t('数字模型与回放仅覆盖手册规定的输入和错误条件。尚未验证实板时序、功耗或电气容差。','Digital models and replay cover the documented inputs and faults. Board timing, power and electrical margins remain unmeasured.')
  if(n>=15&&n<=19)
    scope=t('文献静态电压与模型计算。九种梁长各五个读数，无法据此验证动态断电。','Model calculations use five published static readings at each of nine lengths. They cannot validate dynamic cutoff.')+
      ' Chuang, Hu & Chang (2012) · DOI 10.3390/s121217094 · CC BY 3.0 · data/processed/beam-2012.json'
  if(n===31)scope=t('区间外包适用于给定驱动和连续模型，未包含仪器误差。','Enclosures apply to the prescribed continuous model and drives. Measurement errors are excluded.')
  if(n===34)scope=t('两组软件长测采用不同输入。只有抽样块有电路仿真记录。跨组差异不表示组内错误。','The two software runs use different inputs. Only sampled blocks have circuit traces. Cross-run differences do not imply a mismatch within a run.')
  if([37,38,41].includes(n))
    scope=t('能量界是模型内的充分条件。未通过时无法凭此判据推断触限。','The energy bound is sufficient under the model assumptions. An inconclusive result does not imply contact.')
  if([36,42].includes(n))
    scope=t('计算仅检查有限时间窗的跨中位移，无法排除偏心接触或后续触限。','The finite simulation checks midpoint displacement. Off-centre contact and later crossings remain possible.')
  let measurement=null
  if(n===1&&external){
    measurement={}
    for(const key of ['source','drive','quantity','unit','count','matched','excluded','startUs','endUs','rmse','mae','bias','maxAbs','peakErrorUs','offsetUs',
      'maxGapUs','largestGapUs','skippedGaps','coveredUs','windowUs','coverage','timeBias','timeMae','timeRmse','timeMaxAbs','timePeakUs']){
      const v=external[key]
      if(v===null||Number.isFinite(v)||typeof v==='string')measurement[key]=v
    }
    scope+=' '+t('误差按重叠区内的外部值减仿真值计算，不外推。外部 CSV 来源未经验证。合成示例不能作为实测。项目不保存原始数据。','Errors use external minus simulated values over the overlap only, without extrapolation. External CSV provenance is unverified. Synthetic examples are not measurements. Projects omit raw samples.')
    scope+=' '+t('逐点统计按样本等权。时间统计只积分窗口内相邻有效点之间的折线，跳过超过间隔上限的区间。覆盖率以整个仿真时窗为分母。插值峰值不能证明真实峰值。','Sample statistics give each reading one vote. Time statistics integrate linear traces between adjacent in-window readings within the gap limit. Coverage uses the full simulation window. Interpolated peaks do not establish physical peaks.')
  }
  return {section,number:String(n).padStart(2,'0'),format,language,settings,source,scope,measurement,readings:readings.split(' '),grid}
}

export function reportDocument(report,png){
  if(!['zh-CN','en'].includes(report.language)||typeof png!=='string'||!/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(png))
    throw Error('Expected a PNG and report language')
  const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;")
  const t=(zh,en)=>report.language==='en'?en:zh
  const title=esc(report.number+' · '+report.title)
  const list=values=>'<ul>'+values.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>'
  const fields=obj=>'<dl>'+Object.entries(obj).map(([key,v])=>'<dt>'+esc(key)+'</dt><dd>'+esc(JSON.stringify(v,null,2))+'</dd>').join('')+'</dl>'
  const tables=report.tables.map(rows=>'<div class="scroll"><table>'+rows.map(row=>'<tr>'+row.map(cell=>'<td>'+esc(cell)+'</td>').join('')+'</tr>').join('')+'</table></div>').join('')
  return `<!doctype html>
<html lang="${report.language}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; object-src 'none'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>PullInLab · ${title}</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:980px;padding:clamp(14px,4vw,42px);color:#123547;font:16px/1.55 system-ui,sans-serif;overflow-wrap:anywhere}header{border-top:5px solid #08756b;padding-top:16px;color:#15685f;font-weight:650}h1{font-size:clamp(23px,3.5vw,34px);line-height:1.22}img{width:100%;display:block;border:1px solid #cadcde}h2{font-size:19px;border-bottom:1px solid #b1c9cb;padding:6px 0;margin:24px 0 12px}li{padding:4px}ul{padding-left:20px}dl{display:grid;grid-template-columns:minmax(90px,25%) 1fr;gap:8px 14px;font:14px/1.6 monospace}dt{font-weight:bold;color:#08685f}dd{margin:0;white-space:pre-wrap}.scroll{overflow:auto;margin-top:16px}table{border-collapse:collapse;font-size:14px;width:100%}td{padding:6px;border:1px solid #b1c9cb}tr:nth-child(odd){background:#eff6f5}footer{color:#435e6b;font-size:14px}@media print{body{padding:0}.scroll{overflow:visible}table{font-size:10px;table-layout:fixed}h2{break-after:avoid}tr,img{break-inside:avoid}}
${'<'+'/style>'}</head><body>
<header>PullInLab · ${esc(report.format)} · ${esc(report.section)} · ${esc(report.time)}</header>
<h1>${title}</h1>
<img alt="${title}" src="${png}">
<h2>${t('本区读数','Section readings')}</h2>
${list(report.values)}${tables}
${report.measurement?'<h2>'+t('波形对照摘要','Trace comparison summary')+'</h2>'+fields(report.measurement):''}
<h2>${t('相关参数','Relevant settings')}</h2>${fields(report.settings)}
<h2>${t('来源与限制','Source and limits')}</h2><p>${esc(report.scope)}</p>
<footer>${t('随包手册','Bundled guide')} · ${esc(report.source)}<br>${t('此快照保留屏幕读数的显示精度。另存项目和区内 CSV 可供复算。','This snapshot retains displayed precision. Save the project and section CSV separately for further analysis.')}</footer>
</body></html>\n`
}

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {execFileSync,spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {gateEnergy} from '../gate/read.mjs'
import {ratioPage,ratioReference} from '../ratio/generate.mjs'
import {RATIO_COLUMNS,ratioCut,ratioEncode,ratioDecode,ratioDecision,ratioTrace} from '../ratio/model.mjs'
import {RATIO_DEFAULT,RATIO_EXAMPLES,ratioSettings,ratioFrame,ratioStudy,ratioCsv} from '../src/ratio.mjs'
import {projectSetup,revisionFields,RATIO_FORMAT,DURATION_FORMAT} from '../src/project.mjs'
import {lessonInputs,blankProject} from '../tools/lessons.mjs'

const data={energy:gateEnergy()}
const view=s=>ratioStudy(data,typeof s==='string'?RATIO_EXAMPLES[s]:s)
const read=f=>readFileSync(new URL('../ratio/'+f,import.meta.url))
const frames=read('replay.hex').toString().trim().split('\n')
const cli=fileURLToPath(new URL('../tools/ratio.mjs',import.meta.url))
const run=(...args)=>execFileSync(process.execPath,[cli,...args],{encoding:'utf8'})
const first=view('first')

test('the register rectangle shortens 13838/13839 without changing a single accepted numerator',()=>{
  const [a,b,c,d]=ratioCut(13838,13839)
  assert.deepEqual([a,b,c,d],[8254,8255,1,1])
  assert.equal(b*c-a*d,1)
  for(let r=1;r<=16383;r++)
    assert.equal(Math.min(8254,Math.floor(r*13838/13839)),Math.min(8254,Math.floor(r*a/b)))
})
test('smallest, largest and exact ratios stay in range',()=>{
  for(const [p,q] of [[1,16383],[8,1],[1,1],[8254,16383],[131064,16383],[8192,1024],[16383,8192]]){
    const [a,b,c,d]=ratioCut(p,q)
    assert(a>=1&&a<=8254&&b>=1&&b<=16383&&a*q<=p*b&&p*d<c*q)
    for(let n=1;n<=8254;n++)
      assert.equal(Math.min(16384,Math.ceil(n*q/p)),Math.min(16384,Math.ceil(n*b/a)))
  }
  for(const args of [[0,1],[1,0],[1,16384],[9,1],[1.1,1]])assert.throws(()=>ratioCut(...args))
})
test('serial prefix products are bounded throughout the 14 digits',()=>{
  for(const [a,b,total,rc] of [[16383,16383,16383,16383],[0,1,0,16383],[8254,8255,1024,1025],[6794,6703,4830,4594]]){
    const steps=ratioTrace(a,b,total,rc)
    assert.equal(steps.length,14)
    for(const r of steps){
      assert.equal(r.left,(total>>r.bit)*b)
      assert.equal(r.right,(rc>>r.bit)*a)
      assert(Math.max(r.left,r.right)<=16383*(2**(14-r.bit)-1))
    }
  }
  assert.throws(()=>ratioTrace(1,1,1,16384))
})
test('valid ROM entries use all 28 data bits and match the code columns',()=>{
  const word=ratioEncode(8254,16383,7,24000)
  assert.deepEqual(ratioDecode(word,7,24000),{a:8254,b:16383,ok:true,syndrome:0})
  for(let i=0;i<48;i++)assert.equal(ratioDecode(word^(1n<<BigInt(i)),7,24000).syndrome,
    i<28?RATIO_COLUMNS[i]:1<<(i-28))
  for(const w of [-1n,1n<<48n,Number(word)])assert.throws(()=>ratioDecode(w,7,24000))
  for(const args of [[0,1,0,1],[8255,8192,0,1],[2,0,1,1],[9,1,1,1],[1,1,8,1],[1,1,1,24001]])
    assert.throws(()=>ratioEncode(...args))
})
test('the final verdict is registered after the fourteenth product step',()=>{
  assert.equal(first.rows[0].syndrome,0)
  assert(first.rows.slice(0,16).every(r=>r.status===0))
  assert.deepEqual(first.rows.slice(2,16).map(r=>r.bit),Array.from({length:14},(_,i)=>13-i))
  assert.deepEqual([first.at.left,first.at.right,first.at.margin,first.at.status],[8453120,8460350,7230,1])
  assert.equal(view('excess').at.margin,-41)
  assert.equal(view('excess').at.status,2)
  assert.equal(view('equal').at.margin,0)
  assert.equal(view('equal').at.status,1)
  assert.equal(view('stop').at.status,2)
})
test('invalid requests take priority over a storage alarm and time horizon',()=>{
  const broken=BigInt('0x'+first.word)^1n
  for(const patch of [{mv:0},{mv:24001},{rc:0},{ticks:0},{mv:14848}])
    assert.equal(ratioDecision({...RATIO_DEFAULT,...patch},broken).status,3)
  assert.equal(ratioDecision({...RATIO_DEFAULT,rc:1},broken).status,4)
  assert.equal(ratioDecision({...RATIO_DEFAULT,rc:1},broken^1n).status,5)
  assert.throws(()=>ratioDecision({...RATIO_DEFAULT,rc:16384},broken))
})
test('the eighth flip hides an error at the intended address',()=>{
  const seven=view('seven'),eight=view('eight')
  assert.equal(seven.output.left,eight.output.left)
  assert.equal(seven.output.right,eight.output.right)
  assert.deepEqual([seven.at.status,seven.at.syndrome,seven.silent],[4,32,false])
  assert.deepEqual([eight.at.status,eight.at.syndrome,eight.extra],[1,0,true])
  assert.equal(eight.clean.status,2)
})
test('removing any one of the four flips prevents this same-page alias',()=>{
  const {settings:s,output,extra,source,address}=view('mixed')
  assert.equal(address,1776)
  assert.equal(source.profile,6)
  assert.equal(source.mv,14832)
  assert(output.pass&&extra)
  for(const i of s.bits)assert.equal(view({...s,bits:s.bits.filter(k=>k!==i)}).at.status,4)
})
test('wrong image is outside the same-page guarantee, even at only two flips',()=>{
  const {settings:s,clean,output,extra,source,index,address}=view('cross')
  assert.deepEqual([index,address,source.profile,source.mv],[181,0,0,14592])
  assert.deepEqual([clean.status,output.status,output.decoded.syndrome,extra],[2,1,0,true])
  assert.equal(view({...s,loaded:s.page}).output.status,4)
  assert.equal(view({...s,bits:[0]}).output.status,4)
  assert.equal(view({...s,bits:[]}).output.status,4)
})
test('reserved rows at both ends of the voltage grid carry keyed invalid words',()=>{
  const ref=ratioReference()
  for(const page of [0,93]){
    const {words,report}=ratioPage(page,ref)
    assert.equal(report.valid,page?8*193:8*255)
    for(const [i,w] of words.entries()){
      const mv=page*256+(i&255)
      const d=ratioDecode(w,i>>8,mv)
      assert.equal(d.syndrome,0)
      assert.equal(d.ok,mv>0&&mv<=24000)
    }
  }
  assert.throws(()=>ratioPage(94,ref))
})
test('every public ROM word agrees with an independently inverted directed bound',()=>{
  const words=read('ratios.hex').toString().trim().split('\n')
  assert.equal(words.length,2048)
  for(const [i,w] of words.entries()){
    const x=view({...RATIO_DEFAULT,profile:i>>8,mv:14592+(i&255)})
    assert.equal(x.word,w)
    const [p,q]=x.nominal.bracket
    assert.equal(x.output.pass,1024*q<=1025*p)
  }
})
test('every replay frame reproduces the registered products and status in the board stream',()=>{
  const buf=read('expected.bin')
  assert.equal(buf.subarray(0,8).toString(),'PL20R001')
  for(let i=0;i<256;i++){
    const s=ratioFrame(frames,i),{at}=view(s)
    const p=(i+1)*16
    assert.equal(buf.readUInt16BE(p),i*256+at.status*16+s.profile)
    assert.equal(buf.readUInt16BE(p+2),s.mv)
    assert.equal(buf.readUInt16BE(p+4),s.ticks+s.tail)
    assert.equal(buf.readUInt16BE(p+6),s.rc)
    assert.equal(buf.readUInt32BE(p+8),at.left)
    assert.equal(buf.readUInt32BE(p+12),at.right)
  }
  assert.throws(()=>ratioFrame(frames,256))
  assert.throws(()=>ratioFrame(['x',...frames.slice(1)],0))
})
test('settings require all exact fields and a strictly ordered set of flipped bits',()=>{
  for(const patch of [{profile:8},{mv:32768},{ticks:8192},{tail:64},{rc:16384},{page:94},{loaded:-1},
    {swap:2048},{cursor:17},{bits:[48]},{bits:[1,1]},{bits:[2,0]},{bits:Array(1)},{bits:['1']},
    {bits:[1.2]},{bits:null},{alias:0}])assert.throws(()=>ratioSettings({...RATIO_DEFAULT,...patch}))
  const {loaded,...short}=RATIO_DEFAULT
  assert.throws(()=>ratioSettings(short))
  const s=ratioSettings(RATIO_EXAMPLES.seven)
  s.bits.length=0
  assert.equal(RATIO_EXAMPLES.seven.bits.length,7)
})
test('CSV uses one row per clock and retains both voltage pages and the final clean verdict',()=>{
  const lines=ratioCsv(view('cross')).trim().split('\n')
  assert.equal(lines.length,18)
  const last=lines.at(-1).split(',')
  assert.deepEqual(last.slice(0,10),['60','57','0','15541','6799','0','6703','181','0 2','0'])
  assert.deepEqual(last.slice(-4),['0','0','1','2'])
  assert.equal(lines[2].split(',')[11],'1')
  assert(lines.every(r=>r.split(',').length===21))
})
test('CLI preserves masks and refuses frame overrides, out-of-range and ambiguous fields',()=>{
  assert.equal(run('--csv'),ratioCsv(first))
  assert.equal(run('--frame','15','--csv'),ratioCsv(view('mixed')))
  assert.deepEqual(JSON.parse(run('--case','seven','--bits','0,1,2,6,9,24,25,33')),view('eight'))
  for(const args of [['--case','toString'],['--frame','0','--swap','2'],['--frame','256'],
    ['--bits','1,2,1'],['--bits','+1'],['--loaded','94'],['--mv','01']])
    assert.equal(spawnSync(process.execPath,[cli,...args]).status,2)
})
test('revision 41 stores image selection and bit faults without changing revision 40',()=>{
  const d=lessonInputs(),old=blankProject(d,'en',DURATION_FORMAT)
  assert.deepEqual(revisionFields(RATIO_FORMAT),[...revisionFields(DURATION_FORMAT),'ratio'])
  assert.deepEqual(projectSetup(old,d.paired),old)
  assert.throws(()=>projectSetup({...old,ratio:RATIO_DEFAULT},d.paired))
  const setup={...old,section:'ratioLab',format:RATIO_FORMAT,ratio:RATIO_EXAMPLES.cross}
  assert.deepEqual(projectSetup(setup,d.paired),setup)
  assert.throws(()=>projectSetup({...setup,ratio:{...RATIO_DEFAULT,swap:2048}},d.paired))
})

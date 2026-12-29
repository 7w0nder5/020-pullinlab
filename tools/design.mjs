import {readFileSync} from 'node:fs'
import {designStudy,designScore,selectDesign,designCsv} from '../src/design.mjs'
const args=process.argv.slice(2)
const path=new URL('../validation/design.json',import.meta.url)
if(!args.length) process.stdout.write(JSON.stringify(designStudy())+'\n')
else if(args.length===1 && args[0]==='--check'){
  const data=designStudy()
  if(JSON.stringify(data)!==JSON.stringify(JSON.parse(readFileSync(path))))throw Error('Design archive differs')
  for(const key of ['tuning','holdout'])console.log(key,data[key].hits,data[key].clears)
  console.table(data.fronts.map((front,i)=>{
    const {selected,feasible}=selectDesign(data.tuning,i,0.625,5)
    if(!selected)return {...front,feasible}
    const test=designScore(data.holdout,i,0.625,selected.index)
    return {...front,feasible,threshold:selected.threshold,n:selected.n,tuneOnTime:selected.onTime,
      testOnTime:test.onTime,testFalse:test.falseAlarms}
  }))
}else if(args.length===4 && args[0]==='--csv' && args.slice(1).every(v=>String(Number(v))===v)){
  process.stdout.write(designCsv(JSON.parse(readFileSync(path)),...args.slice(1).map(Number)))
}else throw Error('Usage: node tools/design.mjs [--check | --csv PROFILE LEAD_US CAP_PCT]')

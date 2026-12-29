import {readFileSync} from 'node:fs'
import {experiment, summary, csv, DEFAULTS} from '../src/lab.mjs'
import {phaseCsv, clockCsv, readoutSetup} from '../src/readout.mjs'
try {
  const args = process.argv.slice(2)
  const views = new Map([['--csv','travel'],['--sensor','sensor'],['--branch','branch'],['--phases','phases']])
  views.set('--clocks','clocks')
  const view = views.get(args.at(-1))
  if (view) args.pop()
  if (args.length > 1 || args[0]?.startsWith('-')) throw new Error('Usage: node tools/run.mjs [config.json] [--csv|--sensor|--branch|--phases|--clocks]')
  const config = args.length ? JSON.parse(readFileSync(args[0], 'utf8')) : DEFAULTS
  if (view==='clocks') process.stdout.write(clockCsv(config))
  else if (view==='phases' && config && Object.hasOwn(config,'front')) {
    const setup = readoutSetup(config)
    process.stdout.write(phaseCsv(setup.config,setup.front))
  }
  else if (view==='phases') process.stdout.write(phaseCsv(config))
  else {
    const result = experiment(config)
    process.stdout.write(view ? csv(result,view) : JSON.stringify(summary(result), null, 2) + '\n')
  }
} catch (err) {
  console.error(err.message)
  process.exitCode = 2
}

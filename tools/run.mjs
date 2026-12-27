import {readFileSync} from 'node:fs'
import {experiment, summary, csv, DEFAULTS} from '../src/lab.mjs'
try {
  const args = process.argv.slice(2)
  const asCsv = args.at(-1) === '--csv'
  if (asCsv) args.pop()
  if (args.length > 1 || args[0]?.startsWith('-')) throw new Error('Usage: node tools/run.mjs [config.json] [--csv]')
  const config = args.length ? JSON.parse(readFileSync(args[0], 'utf8')) : DEFAULTS
  const result = experiment(config)
  process.stdout.write(asCsv ? csv(result) : JSON.stringify(summary(result), null, 2) + '\n')
} catch (err) {
  console.error(err.message)
  process.exitCode = 2
}

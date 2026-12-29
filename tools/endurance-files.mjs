import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {stressArchive} from '../stress/evidence.mjs'
import {prepareEndurance} from '../src/endurance.mjs'

export function enduranceInputs(profile='control'){
  const log=stressArchive(profile).raw.trimEnd().split(/\r?\n/).map(line=>JSON.parse(line))
  const wire=gunzipSync(readFileSync(new URL('../stress/'+profile+'-rtl.gz',import.meta.url)))
  return prepareEndurance(profile,log,wire)
}

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { readMeasured, tableOf, worse } from './numbers.ts'
import { numbersIn, stepsFor, wrongWith } from './release.ts'

const ROOT = join(import.meta.dirname, '..')

test('there is one number for all of Aplat', () => {
  const [[, version], ...others] = numbersIn(ROOT)
  assert.match(version!, /^\d+\.\d+\.\d+$/)
  assert.deepEqual(others.map(([, one]) => one), others.map(() => version))
  assert.match(readFileSync(join(ROOT, 'compose.yml'), 'utf8'), /image: ghcr\.io\/elsmr\/aplat:/)
})

test('the number has to be newer than the last one', () => {
  assert.deepEqual([wrongWith('1.4.0', null), wrongWith('1.10.0', '1.9.0')], [null, null])
  for (const wrong of [undefined, '1.4', 'v1.4.0', '1.04.0', '1.4.0-rc1', '1.4.0; rm -rf /']) assert.match(wrongWith(wrong, null)!, /like 1\.4\.0/)
  assert.match(wrongWith('1.4.0', '1.4.0')!, /not newer/)
})

test('whatever leaves this computer is only for the owner, and what is signed is in the image', () => {
  const steps = stepsFor('1.4.0', '1.3.0')
  const outside = /\b(push|gh |wrangler|imagetools|git (tag|commit)|npm publish)\b/
  assert.deepEqual(steps.filter(({ run }) => run.some((line) => outside.test(line))), steps.filter(({ only }) => only === 'owner'))
  const at = (what: RegExp) => steps.findIndex(({ run }) => run.some((line) => what.test(line)))
  const order = [/SIGN=/, /docker build /, /docker\/try /, /docker push/, /:latest/].map(at)
  assert.deepEqual([order, order.includes(-1), at(/:latest/)], [order.toSorted((a, b) => a - b), false, steps.length - 1])
  assert.equal(steps.filter(({ run }) => run.some((line) => line.includes('SIGN='))).length, 1)
  assert.ok(steps.some(({ run }) => run.includes('docker/try aplat:1.4.0-arm64 ghcr.io/elsmr/aplat:1.3.0')))
})

test('without --trial it only says what it would do', () => {
  const { stdout, status } = spawnSync(process.execPath, [join(ROOT, 'release/release.ts'), '999.0.0'], { encoding: 'utf8' })
  assert.deepEqual([status, /Nothing was done/.test(stdout)], [0, true])
})

const SAID = `aplat:x, 1 screens: 165 MB to download
  renderer       90 MB
after 60 s      280 MB in 6 processes
at rest        0.3 % of a core
touched 40 of 40: middle 6.4 ms, 95% 9.0 ms, most 14.2 ms
after touches   285 MB in 6 processes
`
test('the numbers stand next to those of the release before, and one that became much worse is said', () => {
  const now = readMeasured(SAID)
  assert.deepEqual(now, { size: 165, rest: 280, touched: 285, processor: 0.3, tap: 6.4 })
  assert.match(tableOf({ 1: now }, { version: '1.3.0', numbers: { 1: { ...now, rest: 250 } } }), /\| Memory at rest \| 280 MB \(250\) \|[^]*In brackets: 1\.3\.0/)
  assert.deepEqual([worse({ 1: now }, null), worse({ 1: now }, { 1: { ...now, tap: 5 } })], [[], []])
  assert.deepEqual(worse({ 1: now }, { 1: { ...now, rest: 250 } }), ['Memory at rest with 1 screen: 280 MB, and it was 250.'])
  assert.throws(() => readMeasured('Error'), /did not say/)
})

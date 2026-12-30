import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import './temp.ts'
import { openAlbum } from '../src/connections/norish/album.ts'
import { openKept } from '../src/connections/norish/kept.ts'
import { Old } from '../src/things/connection.ts'

/** An app that says how often it was asked, and answers when it is told to. */
const app = (t: TestContext, most = 10) => {
  let now = 1000
  t.mock.method(Date, 'now', () => now)
  const waiting: PromiseWithResolvers<unknown>[] = []
  const kept = openKept(most)
  const ask = () => { waiting.push(Promise.withResolvers()); return waiting.at(-1)!.promise }
  const said = async (key: string, answer: unknown) => { const got = kept.get(key, 0, ask); waiting.at(-1)!.resolve(answer); return got }
  return { kept, ask, said, waiting, pass: (ms: number) => { now += ms } }
}

test('everybody who asks the same gets one answer, until it is too old for them', async (t) => {
  const { kept, ask, waiting, pass } = app(t)
  const both = Promise.all([kept.get('a', 50, ask), kept.get('a', 50, ask)])
  waiting[0].resolve('first')
  assert.deepEqual([await both, waiting.length], [['first', 'first'], 1])
  pass(49)
  assert.deepEqual([await kept.get('a', 50, ask), waiting.length], ['first', 1])
  pass(1)
  const next = kept.get('a', 50, ask)
  waiting[1].resolve('second')
  assert.equal(await next, 'second')
})

test('after a change nobody gets an answer from before it, also not one that was on its way', async (t) => {
  const { kept, ask, said, waiting } = app(t)
  await said('plan 1', 'old')
  await said('recipe', 'stays')
  const slow = kept.get('plan 2', 50, ask)
  kept.forget('plan')
  const news = kept.get('plan 1', 50, ask)
  waiting[3].resolve('new')
  waiting[2].resolve('from before')
  assert.equal(await news, 'new')
  await new Promise(setImmediate)
  waiting[4].resolve('from after')
  assert.deepEqual([await slow, await kept.get('recipe', 50, ask), waiting.length], ['from after', 'stays', 5])
})

test('a change that is known needs no question, and an answer from before it does not undo it', async (t) => {
  const { kept, ask, said, waiting } = app(t)
  await said('list', [1])
  const slow = kept.get('list', 0, ask)
  kept.change('list', (list) => [...(list as number[]), 2])
  assert.deepEqual(await kept.get('list', 50, ask), [1, 2])
  waiting[1].resolve([1])
  await new Promise(setImmediate)
  waiting[2].resolve([1, 2, 3])
  assert.deepEqual([await slow, kept.last('list')], [[1, 2, 3], [1, 2, 3]])
})

test('without a new answer the last one comes with its age, and with none only the reason', async (t) => {
  const { kept, said, pass } = app(t)
  await said('a', 'last')
  pass(60)
  const fail = async () => { throw new Error('Too many.', { cause: { seconds: 5 } }) }
  await assert.rejects(kept.get('a', 50, fail), (error) => error instanceof Old && error.message === 'Too many.' && error.answer === 'last' && error.at.getTime() === 1000 && Object(error.cause).seconds === 5)
  await assert.rejects(kept.get('b', 50, fail), (error) => !(error instanceof Old))
})

test('it holds so many, and what nobody wanted for longest goes first', async (t) => {
  const { kept, ask, said } = app(t, 2)
  await said('a', 1)
  await said('b', 2)
  await kept.get('a', 50, ask)
  await said('c', 3)
  assert.deepEqual(['a', 'b', 'c'].map(kept.last), [1, undefined, 3])
})

test('pictures stay on the disk, private, and the first go when there are too many', async () => {
  const folder = `${mkdtempSync(`${tmpdir()}/album-`)}/files`
  const picture = (size: number) => ({ type: 'image/webp', bytes: Buffer.alloc(size, 1) })
  const album = openAlbum(folder, 100)
  assert.equal(await album.get('https://norish/a.webp'), null)
  await album.keep('https://norish/a.webp', picture(40))
  await album.keep('https://norish/script', { type: 'image/svg+xml', bytes: Buffer.from('<svg/>') })
  const [file, ...others] = readdirSync(folder)
  assert.deepEqual([others, statSync(folder).mode & 0o777, statSync(`${folder}/${file}`).mode & 0o777], [[], 0o700, 0o600])
  utimesSync(`${folder}/${file}`, 1, 1)
  writeFileSync(`${folder}/of-someone-else`, 'x'.repeat(1000))

  const again = openAlbum(folder, 100)
  assert.deepEqual(await again.get('https://norish/a.webp'), picture(40))
  await again.keep('https://norish/b.webp', picture(50))
  await again.keep('https://norish/c.webp', picture(50))
  assert.deepEqual(await Promise.all(['a', 'b', 'c'].map(async (name) => (await again.get(`https://norish/${name}.webp`))?.bytes.length ?? null)), [null, 50, 50])
  assert.equal(readdirSync(folder).length, 3)
})

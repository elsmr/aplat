import assert from 'node:assert/strict'
import { createCipheriv, randomBytes } from 'node:crypto'
import { test } from 'node:test'
import { read, unsealed, voiceKey } from '../src/protocol.ts'
import type { Sealed } from '../src/protocol.ts'
import { openEar } from '../src/voice/ear.ts'
import { openKnown } from '../src/voice/known.ts'
import { RATE, judge } from '../src/voice/pause.ts'

const key = voiceKey(Buffer.alloc(32, 1), Buffer.alloc(32, 2), Buffer.alloc(32, 3))
const sound = (seconds: number, loud: number) => Int16Array.from({ length: seconds * RATE }, (_, i) => Math.round(Math.sin(i * 0.3) * loud + Math.sin(i * 7.1) * 20))
const join = (...parts: readonly Int16Array[]) => Int16Array.from(parts.flatMap((part) => [...part]))
/** As the firmware does it. */
const seal = (samples: Int16Array, listening: number, count: number, by = key) => {
  const head = Buffer.alloc(9)
  head.writeUInt8(23)
  head.writeUInt32LE(listening, 1)
  head.writeUInt32LE(count, 5)
  const iv = Buffer.alloc(12)
  iv.writeUInt32LE(count)
  const cipher = createCipheriv('aes-256-gcm', by, iv).setAAD(head)
  return Buffer.concat([head, cipher.update(Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength)), cipher.final(), cipher.getAuthTag()])
}
const heard = (data: Buffer) => read(data) as Sealed

test('a piece of sound is only readable with the key of its connection, and not when it was changed', () => {
  const piece = seal(Int16Array.of(1, -2, 3), 5, 7)
  assert.equal(key.toString('hex'), 'cf86e564fa8d2e2057ccd6c36a6e65543880666b2614b6812b6475da4aaab989', 'like openssl')
  assert.equal(piece.toString('hex'), '1705000000070000008da6dbd773aaff77eddf3abc432d8349004a7fce9d1f', 'like WebCrypto')
  assert.deepEqual(unsealed(key, heard(piece)), Int16Array.of(1, -2, 3))
  assert.equal(unsealed(randomBytes(32), heard(piece)), null)
  for (const at of [1, 5, 9, piece.length - 1]) assert.equal(unsealed(key, heard(Buffer.from(piece.map((byte, i) => (i === at ? byte ^ 1 : byte))))), null)
  assert.equal(read(piece.subarray(0, -1)), null, 'half a sample')
  assert.equal(read(Buffer.of(23)), null)
  assert.deepEqual(read(Buffer.of(22)), { kind: 'ears' })
})

test('someone is done after a pause, and not in the middle', () => {
  const [room, voice] = [sound(1, 0), sound(1, 3000)]
  assert.equal(judge(join(room, voice)), 'speaks')
  assert.equal(judge(join(voice, room, voice, room)), 'speaks')
  assert.equal(judge(join(voice, room, voice, room, room)), 'done')
  assert.equal(judge(join(room, room, room)), 'speaks', 'may still begin')
  assert.equal(judge(sound(6, 0)), 'nothing')
  assert.equal(judge(join(sound(1, 0), ...Array(15).fill(join(sound(0.8, 3000), sound(0.2, 0))))), 'done', 'too long')
})

test('known words count as far as they are said, without accents and capitals', () => {
  const extra = openKnown(['Crème fraîche', 'Gehakt'])
  assert.ok(extra('creme') > extra('cre') && extra('Cre') > 0)
  assert.equal(extra('cress'), 0)
  assert.ok(extra('twee gehakt') > 0)
  assert.equal(extra('gehakte'), 0)
  assert.ok(extra('geh') > 0 && extra('gehakt', true) > 0)
  assert.equal(extra('geh', true), 0, 'half a word at the end is none')
  assert.equal(openKnown([])('gehakt'), 0)
})

const open = () => {
  const [sent, asked]: [Buffer[], (readonly string[])[]] = [[], []]
  const ear = openEar({ isThere: () => true, warm: () => {}, hear: async (sound, words) => { asked.push(words); return `${sound.length}` } }, () => {})
  ear.start((message) => sent.push(message), key)
  ear.hasMicrophone()
  return { ear, sent, asked }
}

test('a screen listens only after a tap, and the microphone is off before the text comes', async () => {
  const { ear, sent, asked } = open()
  assert.deepEqual(await ear.listen([], () => {}), { problem: 'Only after a tap' })
  assert.equal(sent.length, 0)
  ear.touched()
  let wasOffWith = 0
  const text = ear.listen(['Gehakt'], () => { wasOffWith = sent.length })
  assert.deepEqual([...sent[0]], [25, 1, 0, 0, 0])
  const speech = join(sound(0.5, 3000), sound(0.5, 0))
  for (let i = 0; i < 2; i++) ear.hear(heard(seal(speech.subarray(i * 8000, (i + 1) * 8000), 1, i)))
  ear.hear(heard(seal(speech.subarray(0, 8000), 1, 1)))
  ear.hear(heard(seal(speech.subarray(0, 8000), 1, 2, randomBytes(32))))
  for (let i = 0; i < 3; i++) ear.hear(heard(seal(sound(0.5, 0), 1, 3 + i)))
  assert.deepEqual(await text, { text: String(16_000 + 2 * 8000) }, 'not the one that came twice, nor the one with another key')
  assert.deepEqual([...sent[1]], [26, 1, 0, 0, 0])
  assert.deepEqual([wasOffWith, asked], [2, [['Gehakt']]])
})

test('it stops when somebody is done early, when it is not wanted, and when the screen goes', async () => {
  const { ear, sent, asked } = open()
  const listen = () => { ear.touched(); return ear.listen([], () => {}) }
  const first = listen()
  ear.hear(heard(seal(sound(0.5, 3000), 1, 0)))
  ear.enough(true)
  assert.deepEqual(await first, { text: '8000' })
  const second = listen()
  assert.deepEqual(await ear.listen([], () => {}), { problem: 'No microphone' }, 'one at a time')
  ear.hear(heard(seal(sound(0.5, 3000), 2, 1)))
  ear.enough(false)
  assert.deepEqual(await second, { text: '' })
  const third = listen()
  ear.stop()
  assert.deepEqual(await third, { text: '' })
  assert.equal(ear.isReady(), false)
  assert.equal(asked.length, 1)
  assert.deepEqual(sent.map(([kind]) => kind), [25, 26, 25, 26, 25, 26])
})

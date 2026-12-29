import assert from 'node:assert/strict'
import { createCipheriv, randomBytes } from 'node:crypto'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { listenMessage, read, unsealed, voiceKey } from '../src/protocol.ts'
import type { Sealed } from '../src/protocol.ts'
import { openEar } from '../src/voice/ear.ts'
import { loudness, madeLouder, openLevelling, voiceAndRoom } from '../src/voice/level.ts'
import { chosen, openKnown, openOnly, sayable, withLostLetters } from '../src/voice/known.ts'
import type { Speech } from '../src/voice/speech.ts'
import { RATE, openStream, sureUntil } from '../src/voice/stream.ts'
import type { News, Word } from '../src/voice/stream.ts'
import { hurry } from './clock.ts'

hurry()

const key = voiceKey(Buffer.alloc(32, 1), Buffer.alloc(32, 2), Buffer.alloc(32, 3))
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

const said = (text: string, from: number, each = 0.3): Word[] => text.split(' ').map((one, i) => ({ text: one, from: from + i * each, to: from + (i + 1) * each - 0.05 }))

test('a piece is sure at a pause, when it is long enough and something came after it', () => {
  const [first, second] = [said('een twee drie vier vijf zes zeven acht negen tien elf', 0), said('en verder', 3.8)]
  assert.equal(sureUntil([...first, ...second], 5), 11)
  assert.equal(sureUntil([...first, ...second.slice(0, 1)], 4.2), 0, 'the word after it may still move')
  assert.equal(sureUntil(said('een twee drie', 0).concat(second), 5), 3)
  assert.equal(sureUntil(first, 5), 0, 'nothing came after it')
  assert.equal(sureUntil(said('een twee drie vier vijf zes zeven acht negen tien elf twaalf', 0), 4), 0, 'no pause')
  assert.ok(sureUntil(said(Array(26).fill('een').join(' '), 0), 8) > 0, 'too long to wait for one')
})

/** Someone who says these words at these moments, in a room that is never quiet. */
const follow = async (words: readonly Word[], seconds: number) => {
  const [told, looks]: [News[], number[]] = [[], []]
  let [time, offset, ended]: [number, number, number | null] = [0, 0, null]
  /** The number of a sample is its value, so that a look can say where it begins. */
  const hear = async (sound: Int16Array) => {
    offset = sound[0] / 10
    looks.push(sound.length / RATE)
    return words.map((one) => ({ ...one, from: one.from - offset, to: one.to - offset })).filter(({ from, to }) => from >= 0 && to <= sound.length / RATE)
  }
  const stream = openStream(hear, [], (news) => told.push(news), () => { ended ??= time })
  for (; time < seconds && ended === null; time += 0.1) {
    stream.add(new Int16Array(RATE / 10).fill(Math.round(time * 10)))
    await new Promise(setImmediate)
  }
  await stream.end()
  return { told, looks, ended, text: told.map(({ sure }) => sure).filter(Boolean).join(' ') }
}

test('words come while they are said, stay after a pause, and a long text costs no more than a short one', async () => {
  const parts = Array.from({ length: 12 }, (_, i) => said(`deel ${i} heeft een paar woorden meer dan een ander deel`, i * 4))
  const { told, looks, ended, text } = await follow(parts.flat(), 60)
  assert.equal(text, parts.flat().map((one) => one.text).join(' '))
  assert.ok(told[0].maybe.startsWith('deel 0') && told[0].sure === '')
  assert.ok(Math.max(...looks) <= 9, `${Math.max(...looks)} seconds in one look`)
  assert.ok(Math.abs(ended! - (parts.at(-1)!.at(-1)!.to + 2)) < 0.3, `done at ${ended}`)
})

test('without a word it ends by itself, however loud it is', async () => {
  const { ended, text, looks } = await follow([], 60)
  assert.deepEqual([Math.round(ended!), text], [6, ''])
  assert.ok(Math.max(...looks) <= 3)
})

test('one word has no full stop, and a piece begins small in the middle of a sentence', async () => {
  assert.equal((await follow(said('Gehakt.', 0.3), 9)).text, 'Gehakt')
  assert.equal((await follow(said('Bel Jan. Morgen.', 0.3), 9)).text, 'Bel Jan. Morgen.')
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

const open = (hear: Speech['hear'] = async (sound) => (sound.length > RATE / 5 ? [{ text: 'Gehakt.', from: 0, to: 0.4 }] : [])) => {
  const [sent, asked, told]: [Buffer[], (readonly string[])[], string[]] = [[], [], []]
  const ear = openEar({ isThere: () => true, warm: () => {}, hear: (sound, words) => { asked.push(words); return hear(sound, words) } }, () => {})
  ear.start((message) => sent.push(message), key)
  ear.hasMicrophone()
  const listen = (words: readonly string[] = [], isOver = () => {}) => ear.listen(words, ({ sure }) => { if (sure) told.push(sure) }, isOver)
  return { ear, sent, asked, told, listen, kinds: () => sent.map(([kind]) => kind) }
}
const half = new Int16Array(RATE / 2).fill(100)

test('of a name someone may say all, or some words that mean something', () => {
  const texts = sayable(['Hertensteak met veenbessensaus', 'Zalm met dille', 'Vol-au-vent', 'Crème fraîche', 'Ei'])
  assert.equal(texts.get('hertensteak'), 'Hertensteak')
  assert.equal(texts.get('zalm met dille'), 'Zalm met dille')
  assert.equal(texts.get('creme fraiche'), 'Crème fraîche')
  assert.equal(texts.get('vol au vent'), 'Vol-au-vent')
  assert.equal(texts.get('ei'), 'Ei', 'all of a short name')
  for (const not of ['met', 'met dille', 'zalm met', 'steak']) assert.equal(texts.has(not), false, not)
  const pieces = [' Her', 'ten', 'steak', ' met', ' ve', '.', ' ']
  const { mayFollow, find } = openOnly(texts, pieces)
  const after = (text: string) => pieces.filter((_, i) => mayFollow(text, i))
  assert.deepEqual([after(''), after(' Her'), after(' Hertensteak')], [[' Her', ' ve'], ['ten'], [' met']])
  assert.deepEqual([find(' Hertensteak'), find(' Herten')], ['Hertensteak', null])
})

test('a known word that is clearly near is taken, one that may be it is offered, and the rest is not there', () => {
  const heard = { text: 'Hertesteek.', likely: -2 }
  const steak = (likely: number) => [{ text: 'Hertensteak', likely }]
  assert.deepEqual(chosen(heard, steak(-10)), { text: 'Hertensteak', instead: ['Hertesteek'] })
  assert.deepEqual(chosen(heard, steak(-14)), { text: null, instead: ['Hertensteak'] })
  assert.deepEqual(chosen(heard, steak(-30)), { text: null, instead: [] })
  assert.deepEqual(chosen({ text: 'Spek.', likely: -4 }, [{ text: 'Spek', likely: -4.5 }, { text: 'Spaghetti', likely: -5 }]), { text: 'Spek', instead: ['Spaghetti'] })
  assert.deepEqual(chosen({ text: 'Room', likely: -2 }, [{ text: 'Rum', likely: -6 }]), { text: null, instead: ['Rum'] }, 'a short word has to be nearer')
  assert.deepEqual(chosen({ text: 'Spijt', likely: -1 }, [{ text: 'Spaghetti', likely: -9 }]), { text: null, instead: ['Spaghetti'] }, 'far longer than what was heard')
  assert.deepEqual(chosen(heard, []), { text: null, instead: [] })
})

test('the last letter of a known word comes back when the next word begins with it, and else nothing changes', () => {
  const heard = (text: string, words: readonly string[]) => withLostLetters(text.split(' ').map((text) => ({ text })), words).map(({ text }) => text).join(' ')
  const known = ['Gehakt', 'Kip met rijst', 'Appels', 'Mosterd']
  assert.equal(heard('melk en gehak toe', known), 'melk en gehakt toe')
  assert.equal(heard('Moster doen', known), 'Mosterd doen')
  for (const right of ['geef me twee', 'een appel schillen', 'gehak aan', 'gehak', 'gehakt toe', 'gehak, toe', 'gehard toe']) assert.equal(heard(right, known), right)
  assert.equal(heard('gehak toe', []), 'gehak toe')
})

test('what it may be instead is told once, at the end, and only for something short', async () => {
  const told: News[] = []
  const stream = openStream(async () => [{ text: 'Zalm', from: 0, to: 0.4, instead: ['Zalf'] }], [], (news) => told.push(news), () => {})
  stream.add(new Int16Array(RATE))
  await stream.end()
  assert.deepEqual(told, [{ sure: '', maybe: 'Zalm' }, { sure: 'Zalm', maybe: '', instead: ['Zalf'] }])
})

test('asking to listen is proven, and never the same twice', () => {
  const asks = listenMessage(key, 5, 7)
  assert.equal(asks.toString('hex'), '1a0500000007000000f79baab5d7017df75f2ea40f989e33bb', 'like openssl')
  assert.notDeepEqual(listenMessage(key, 5, 8).subarray(9), asks.subarray(9))
})

test('a screen listens only after a tap, and the microphone is off before the last words come', async () => {
  const { ear, sent, told, asked, listen, kinds } = open()
  assert.equal(await listen(), 'Only after a tap')
  assert.equal(sent.length, 0)
  ear.touched()
  let toldBefore = -1
  const all = listen(['Gehakt'], () => { toldBefore = told.length })
  assert.deepEqual(sent[0], listenMessage(key, 1, 0))
  assert.equal(await listen(), 'No microphone', 'one at a time')
  ear.hear(heard(seal(half, 1, 0)))
  ear.hear(heard(seal(half, 1, 0)))
  ear.hear(heard(seal(half, 1, 1, randomBytes(32))))
  ear.enough(true)
  assert.equal(await all, null)
  assert.deepEqual([told, toldBefore, asked], [['Gehakt'], 0, [['Gehakt']]])
  assert.deepEqual(kinds(), [26, 27])
})

test('a tap in the middle of a look loses nothing', async () => {
  const told: News[] = []
  let answer = (_: readonly Word[]) => {}
  const looks: number[] = []
  const stream = openStream((sound) => { looks.push(sound.length); return new Promise((resolve) => { answer = resolve }) }, [], (news) => told.push(news), () => {})
  stream.add(new Int16Array(RATE))
  stream.add(new Int16Array(RATE))
  const all = stream.end()
  answer(said('een', 0))
  await wait(1)
  answer(said('een twee', 0))
  await all
  assert.deepEqual([looks, told.at(-1)], [[RATE, 2 * RATE], { sure: 'een twee', maybe: '' }])
  const quick = openStream(async (sound) => { looks.push(sound.length); return said('een', 0) }, [], (news) => told.push(news), () => {})
  quick.add(new Int16Array(RATE))
  await quick.end()
  assert.deepEqual([looks.length, told.at(-1)], [3, { sure: 'een', maybe: '' }], 'nothing new is not heard again')
})

test('a lost piece does not end the listening, and a screen that stops by itself does', async () => {
  const { ear, told, listen, kinds } = open()
  ear.touched()
  const all = listen()
  ear.hear(heard(seal(half, 1, 0)))
  ear.hear(heard(seal(half, 1, 9)))
  assert.deepEqual(kinds(), [26], 'it goes on')
  ear.hear(heard(seal(new Int16Array(), 1, 10)))
  assert.equal(await all, null)
  assert.deepEqual([told.at(-1), kinds()], ['Gehakt', [26, 27]], 'what was said until then counts')
})

test('it says go on for as long as someone speaks, and nothing after that', async () => {
  const { ear, sent, listen, kinds } = open()
  ear.touched()
  const all = listen()
  await wait(1600)
  assert.deepEqual(sent, [0, 1, 2].map((turn) => listenMessage(key, 1, turn)))
  ear.enough(false)
  assert.equal(await all, null)
  await wait(800)
  assert.deepEqual(kinds(), [26, 26, 26, 27])
})

test('it stops when it is not wanted, when the screen goes, and when the model fails', async () => {
  const { ear, told, listen } = open()
  ear.touched()
  const first = listen()
  ear.hear(heard(seal(half, 1, 0)))
  ear.enough(false)
  assert.equal(await first, null)
  ear.touched()
  const second = listen()
  ear.stop()
  assert.equal(await second, null)
  assert.deepEqual([ear.isReady(), told], [false, []])
  const broken = open(async () => { throw new Error('no') })
  broken.ear.touched()
  const third = broken.listen()
  broken.ear.hear(heard(seal(half, 1, 0)))
  broken.ear.enough(true)
  assert.equal(await third, 'Try again')
})

test('a far voice gets louder, a near one is never too loud, and a room without a voice stays quiet', () => {
  assert.deepEqual([...madeLouder(Int16Array.of(1024, -512))], [0.5, -0.25])
  assert.deepEqual([...madeLouder(Int16Array.of(-32768, 16384))], [-0.5, 0.25])
  assert.deepEqual([...madeLouder(Int16Array.of(4, 0))], [4 * 32 / 32768, 0])
  assert.deepEqual([...madeLouder(new Int16Array(2))], [0, 0])
})

test('silence comes to lie at zero, over the borders of pieces, and a voice stays as it is', () => {
  const wave = Int16Array.from({ length: RATE }, (_, i) => 400 + 1000 * Math.sin(i * 0.2))
  const levelled = openLevelling()
  const [first, second] = [levelled(wave.subarray(0, 8001)), levelled(wave.subarray(8001))]
  assert.deepEqual([...first, ...second], [...openLevelling()(wave)])
  assert.ok(Math.abs(second.reduce((sum, one) => sum + one, 0) / second.length) < 2)
  assert.ok(Math.abs(loudness(second) - loudness(wave.map((one) => one - 400))) < 0.5)
  assert.deepEqual([...levelled(new Int16Array(3).fill(-32768))].map((one) => one >= -32768), [true, true, true])
  assert.deepEqual(voiceAndRoom([-60, -20, -61, -19, -60, -20, -60, -18, -62, -20, -60]), { voice: -19, room: -61 })
})

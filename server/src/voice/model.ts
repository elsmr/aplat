/**
 * Parakeet, a model that turns speech into text, in a worker of its own: it takes up to 1.5 GB, and ends when nobody has spoken for a while.
 * It runs in WebAssembly, so there is no program to install, and it needs no graphics card.
 */
import { readFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { parentPort, workerData } from 'node:worker_threads'
import * as ort from 'onnxruntime-web'
import { chosen, openKnown, openOnly, sayable, withLostLetters } from './known.ts'
import { madeLouder } from './level.ts'
import type { Word } from './stream.ts'

/** More threads are hardly quicker, and pages have to be drawn meanwhile. */
const MOST_THREADS = 4
/** The number of the piece of a word that stands for none, and how many steps in time can follow a piece: 0 to 4. */
const NONE = 8192
const STEPS = 5
const SECONDS = 0.08
/** Less sound than this, a fifth of a second, is no word. */
const LEAST = 3200
/** So many texts are followed at a time. */
const WIDTH = 4
/** The same when it only hears known names: they are far apart, and the right one may begin badly. */
const WIDTH_KNOWN = 8
/** So many words may still be one name. */
const MOST_SHORT = 7
/** A piece of a known word may be so much less likely than the best one, as the logarithm of a chance. */
const NEARLY = 8
const MOST_IN_ONE_STEP = 10
const MEMORY = [2, 1, 640]

/** A text that may be the right one, up to a moment in the sound. `likely` is without what known words add, `total` with it. */
type Guess = { at: number, text: string, parts: readonly Word[], likely: number, total: number, last: number, memory: readonly [ort.Tensor, ort.Tensor], inStep: number }

const { folder } = workerData as { folder: string }
ort.env.wasm.numThreads = Math.min(MOST_THREADS, availableParallelism())
const load = (name: string) => ort.InferenceSession.create(readFileSync(`${folder}/${name}`), { executionProviders: ['wasm'] })
const [shaper, encoder, decoder] = [await load('nemo128.onnx'), await load('encoder-model.w4a8.onnx'), await load('decoder_joint-model.int8.onnx')]
const pieces = readFileSync(`${folder}/vocab.txt`, 'utf8').trim().split('\n').map((line) => line.slice(0, line.lastIndexOf(' ')).replaceAll('▁', ' '))
/** It knows 25 languages and guesses which one it hears. A single word is then easily Russian. */
const usable = pieces.flatMap((piece, i) => (i === NONE || /^<.*>$/.test(piece) || /(?!\p{Script=Latin})\p{L}/u.test(piece) ? [] : [i]))

const floats = (data: Float32Array, dims: readonly number[]) => new ort.Tensor('float32', data, dims)
const ints = (value: number, dims: readonly number[]) => new ort.Tensor('int32', Int32Array.of(value), dims)
const empty = () => floats(new Float32Array(MEMORY[0] * MEMORY[2]), MEMORY)
const best = (numbers: Float32Array, among: readonly number[], count: number) =>
  among.reduce<readonly number[]>((top, i) => (top.length === count && numbers[i] <= numbers[top[count - 1]] ? top : [...top, i].sort((a, b) => numbers[b] - numbers[a]).slice(0, count)), [])
const logOfSum = (numbers: Float32Array) => {
  const most = numbers.reduce((a, b) => Math.max(a, b))
  return most + Math.log(numbers.reduce((sum, one) => sum + Math.exp(one - most), 0))
}

/** The sound in steps of 80 ms, each as what the decoder needs of it. */
const encode = async (sound: Int16Array) => {
  const samples = madeLouder(sound)
  const shaped = await shaper.run({ waveforms: floats(samples, [1, samples.length]), waveforms_lens: new ort.Tensor('int64', BigInt64Array.of(BigInt(samples.length)), [1]) })
  const { outputs, encoded_lengths } = await encoder.run({ audio_signal: shaped.features, length: shaped.features_lens })
  const [, size, count] = outputs.dims
  const data = outputs.data as Float32Array
  return Array.from({ length: Number(encoded_lengths.data[0]) }, (_, at) => floats(Float32Array.from({ length: size }, (_, i) => data[i * count + at]), [1, size, 1]))
}

/** A sign after a word may come long after it, so it does not count for how long the word is. */
const wordsOf = (parts: readonly Word[]) => parts.reduce<readonly Word[]>((words, { text, from, to }) => {
  const last = words.at(-1)
  if (!last || text.startsWith(' ')) return [...words, { text: text.trim(), from, to }]
  return [...words.slice(0, -1), { ...last, text: last.text + text, to: /[\p{L}\p{N}]/u.test(text) ? to : last.to }]
}, [])

type Search = {
  /** How many texts are followed at a time. */
  width: number
  /** What a text gets extra, and whether it `isOver`. */
  extra: (text: string, isOver?: boolean) => number
  /** The pieces that may come after a text, out of what the model thinks of each. */
  after: (text: string, chances: Float32Array) => readonly number[]
}
/** The likeliest texts for a sound, the best first. */
const search = async (steps: readonly ort.Tensor[], { width, extra, after }: Search) => {
  const guess = (one: Omit<Guess, 'total'>): Guess => ({ ...one, total: one.likely + extra(one.text, one.at >= steps.length) })
  /** Everything that can come after a guess. */
  const goOn = async ({ at, text, parts, likely, last, memory, inStep }: Guess): Promise<Guess[]> => {
    const said = await decoder.run({ encoder_outputs: steps[at], targets: ints(last, [1, 1]), target_length: ints(1, [1]), input_states_1: memory[0], input_states_2: memory[1] })
    const numbers = said.outputs.data as Float32Array
    const [chances, waits] = [numbers.subarray(0, NONE + 1), numbers.subarray(NONE + 1, NONE + 1 + STEPS)]
    const wait = best(waits, [0, 1, 2, 3, 4], 1)[0]
    const all = logOfSum(chances)
    const next = after(text, chances).map((i) => {
      const part = { text: pieces[i], from: at * SECONDS, to: (at + Math.max(1, wait)) * SECONDS }
      const step = wait || (inStep + 1 >= MOST_IN_ONE_STEP ? 1 : 0)
      return guess({ at: at + step, text: text + pieces[i], parts: [...parts, part], likely: likely + chances[i] - all, last: i, memory: [said.output_states_1, said.output_states_2], inStep: step ? 0 : inStep + 1 })
    })
    return [...next, guess({ at: at + Math.max(1, wait), text, parts, likely: likely + chances[NONE] - all, last, memory, inStep: 0 })]
  }
  let open: readonly Guess[] = steps.length ? [guess({ at: 0, text: '', parts: [], likely: 0, last: NONE, memory: [empty(), empty()], inStep: 0 })] : []
  let done: readonly Guess[] = []
  while (open.length) {
    const first = open.reduce((a, b) => (b.at < a.at ? b : a))
    const all = [...done, ...open.filter((one) => one !== first), ...await goOn(first)].sort((a, b) => b.total - a.total)
    const different = all.filter((one, i) => all.findIndex(({ text, at }) => text === one.text && Math.min(at, steps.length) === Math.min(one.at, steps.length)) === i)
    done = different.filter(({ at }) => at >= steps.length).slice(0, width)
    open = different.filter(({ at }) => at < steps.length).slice(0, width)
  }
  return done
}

/** Something short in a field that knows names is mostly one of them. So then it hears once more, and only those: the likeliest of them, the best first. */
const nearest = async (steps: readonly ort.Tensor[], words: readonly string[]) => {
  const { mayFollow, find } = openOnly(sayable(words), pieces)
  const found = await search(steps, {
    width: WIDTH_KNOWN,
    extra: (text, isOver) => (isOver && find(text) === null ? -Infinity : 0),
    after: (text, chances) => best(chances, usable.filter((i) => mayFollow(text, i)), WIDTH_KNOWN),
  })
  const known = found.flatMap(({ text, likely }) => { const name = find(text); return name === null ? [] : [{ text: name, likely }] })
  return known.filter(({ text }, i) => known.findIndex((one) => one.text === text) === i)
}

/** What is heard when known names get something extra, so much that they win from what sounds like them. */
const freely = async (steps: readonly ort.Tensor[], words: readonly string[]) => {
  const extra = openKnown(words)
  const [heard] = await search(steps, { width: WIDTH, extra, after: (text, chances) => {
    const top = best(chances, usable, WIDTH)
    const before = extra(text)
    const hoped = words.length ? usable.filter((i) => chances[i] > chances[top[0]] - NEARLY && !top.includes(i) && pieces[i].trim() && extra(text + pieces[i]) > before) : []
    return [...top, ...hoped]
  } })
  return { text: heard?.text.trim() ?? '', likely: heard?.likely ?? 0, all: wordsOf(heard?.parts ?? []) }
}

const hear = async (sound: Int16Array, words: readonly string[]) => {
  const steps = await encode(sound)
  const heard = await freely(steps, [])
  if (!words.length || !heard.all.length) return heard.all
  const inSentence = async () => withLostLetters((await freely(steps, words)).all, words)
  if (heard.all.length > MOST_SHORT) return inSentence()
  const { text, instead } = chosen(heard, await nearest(steps, words))
  const written = text !== null ? [{ text, from: heard.all[0].from, to: heard.all.at(-1)!.to }] : heard.all.length > 1 ? await inSentence() : heard.all
  return written.map((word, i) => (i ? word : { ...word, instead }))
}

parentPort!.on('message', async ({ number, sound, words }: { number: number, sound: Int16Array, words: readonly string[] }) => {
  if (sound.length < LEAST) return parentPort!.postMessage({ number, heard: [] })
  await hear(sound, words).then((heard) => parentPort!.postMessage({ number, heard }), (error) => parentPort!.postMessage({ number, problem: String(error?.message ?? error) }))
})

/**
 * Plays what the program `mic` hears, and says how loud and how clear it is. It keeps the sound nowhere.
 *
 * In `firmware/`, with the screen on USB: `node hear.ts [folder with the model for speech]`. Start it before the update: opening the port can restart the screen.
 */
import { execFileSync, spawn } from 'node:child_process'
import { createReadStream, readdirSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { inWords, loudness, openLevelling, voiceAndRoom } from '../server/src/voice/level.ts'
import { openSpeech } from '../server/src/voice/speech.ts'

const RATE = 16_000
const PIECE = RATE / 10
const BAUD = 460_800

/** Mu-law, as `mic` sends it: 30 dB louder than it was. */
const sampleOf = (byte: number) => {
  const turned = ~byte & 255
  const loud = (((turned & 15) << 3) + 132 << (turned >> 4 & 7)) - 132
  return turned & 128 ? -loud : loud
}

const play = (sound: Int16Array) => new Promise<void>((resolve) => {
  const player = spawn('ffplay', ['-loglevel', 'error', '-nodisp', '-autoexit', '-f', 's16le', '-ar', String(RATE), '-ch_layout', 'mono', '-af', 'dynaudnorm=maxgain=60', '-i', 'pipe:0'], { stdio: ['pipe', 'ignore', 'inherit'] })
  player.on('error', () => resolve()).on('exit', () => resolve())
  player.stdin.on('error', () => {})
  player.stdin.end(Buffer.from(sound.buffer, sound.byteOffset, sound.byteLength))
})

const port = process.env.PORT ?? `/dev/${readdirSync('/dev').find((name) => name.startsWith('cu.wchusbserial'))}`
const isPort = port.startsWith('/dev/')
const input = createReadStream(port)
if (isPort) input.once('open', () => execFileSync('stty', ['-f', port, String(BAUD), 'raw', '-echo']))
const model = process.argv[2]
const speech = model ? openSpeech(model) : null
let pieces: Int16Array[] = []
for await (const line of createInterface({ input })) {
  const [, what, more] = line.match(/(BOOT|READY|TAKE|SOUND|END|DONE)\b ?(.*)/) ?? []
  if (what === 'SOUND') {
    pieces.push(Int16Array.from(Buffer.from(more, 'base64'), sampleOf))
  } else console.log(what ? `${what} ${more}` : line)
  if (what === 'TAKE') pieces = []
  if (what !== 'END' || !pieces.length) continue
  const sound = Int16Array.from(pieces.flatMap((piece) => [...piece]))
  const offset = sound.reduce((sum, one) => sum + one, 0) / sound.length
  const steady = openLevelling()(sound)
  const loud = Array.from({ length: Math.floor(steady.length / PIECE) }, (_, i) => loudness(steady.subarray(i * PIECE, (i + 1) * PIECE)))
  console.log(`${(sound.length / RATE).toFixed(1)} s, ${inWords(voiceAndRoom(loud))}, silence lies at ${offset.toFixed(0)}, ${sound.filter((one) => Math.abs(one) >= 32_124).length} samples too loud, begins with ${loud.slice(0, 5).map((one) => one.toFixed(0)).join(' ')} dB`)
  if (speech?.isThere()) console.log(`Understood: ${(await speech.hear(steady, [])).map(({ text }) => text).join(' ')}`)
  await play(steady)
}
process.exit()

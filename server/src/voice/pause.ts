export const RATE = 16_000
/** Of so many samples one loudness: 50 ms. */
const FRAME = RATE / 20
const PER_SECOND = RATE / FRAME
/** Someone is done after so many seconds without speech, has said nothing after so many, and is cut off after so many. */
const SILENCE = 1.5
const NOBODY = 6
const MOST = 15
/** In decibels. A voice is so much louder than the room, and a pause is nearer to the room than to the voice. */
const LEAST_ABOVE = 9
const PAUSE_BELOW = 0.35
/** One click or a door is not speech. */
const LEAST_FRAMES = 3

const loudness = (frame: Int16Array) => 10 * Math.log10(frame.reduce((sum, one) => sum + one * one, 0) / frame.length + 1)
const at = (sorted: readonly number[], share: number) => sorted[Math.floor((sorted.length - 1) * share)]

/** What happens in the sound so far: someone 'speaks' or may still begin, is 'done', or there is 'nothing' to hear in it. */
export const judge = (sound: Int16Array): 'speaks' | 'done' | 'nothing' => {
  const frames = Array.from({ length: Math.floor(sound.length / FRAME) }, (_, i) => loudness(sound.subarray(i * FRAME, (i + 1) * FRAME)))
  const seconds = frames.length / PER_SECOND
  if (!frames.length) return 'speaks'
  const sorted = [...frames].sort((a, b) => a - b)
  const [room, voice] = [at(sorted, 0.1), sorted[Math.max(0, sorted.length - LEAST_FRAMES)]]
  if (voice - room < LEAST_ABOVE) return seconds >= NOBODY ? 'nothing' : 'speaks'
  const last = frames.findLastIndex((one) => one > room + (voice - room) * PAUSE_BELOW)
  return seconds >= MOST || (frames.length - 1 - last) / PER_SECOND >= SILENCE ? 'done' : 'speaks'
}

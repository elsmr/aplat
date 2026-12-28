/** Of what a wave keeps from one sample to the next. The rest is slower than any voice: below about 25 Hz. */
const KEEPS = 0.99

/** A microphone can have its silence somewhere else than at zero. Gives what takes that out of the pieces of one sound. */
export const openLevelling = () => {
  let [before, last]: [number | null, number] = [null, 0]
  return (samples: Int16Array) => samples.map((one) => {
    last = one - (before ?? one) + KEEPS * last
    before = one
    return Math.max(-32768, Math.min(32767, last))
  })
}

/** How loud a piece is, in decibels below the loudest that there is. */
export const loudness = (piece: Int16Array) => 20 * Math.log10(Math.max(1, Math.sqrt(piece.reduce((sum, one) => sum + one * one, 0) / piece.length)) / 32768)

/** A voice and the room between its words, out of how loud each tenth of a second was. */
export const voiceAndRoom = (loud: readonly number[]) => {
  const sorted = [...loud].sort((a, b) => a - b)
  const [room, voice] = [0.1, 0.9].map((share) => sorted[Math.floor((sorted.length - 1) * share)] ?? -Infinity)
  return { voice, room }
}
export const inWords = ({ voice, room }: ReturnType<typeof voiceAndRoom>) => `voice ${voice.toFixed(0)} dB, room ${room.toFixed(0)} dB`

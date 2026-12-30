import { FRAME, GLASS, SCREEN } from '@elsmr/eink-devices/schema'
import * as v from 'valibot'

export { known } from '@elsmr/eink-devices'

/** All that the emulator has to know of a device. */
const SEEN = v.pipe(
  v.object({ ...SCREEN.entries, glass: GLASS, frame: FRAME }),
  v.check(({ width, shades }) => width * Math.log2(shades) % 8 === 0, 'A row of pixels has to be whole bytes, so with 2 shades "width" is a multiple of 8, with 4 of 4 and with 16 of 2.'),
)
export type Seen = v.InferOutput<typeof SEEN>

/** One that somebody describes. Once, when it comes in: nothing that draws looks at it again. */
export const readDevice = (described: unknown): Seen => {
  const told = v.safeParse(SEEN, described)
  if (!told.success) throw new Error(`This is not a device that the emulator can show:\n${v.summarize(told.issues)}`)
  return told.output
}

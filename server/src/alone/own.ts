/**
 * Who draws the digits of clocks and countdowns while a screen is connected. The screen does, on everything that we send. For us
 * their place is empty, so a minute that passes is no change. As soon as anything there is not as the screen has it, we draw it all.
 */
import { isDeepStrictEqual } from 'node:util'
import { cutOut, overlap } from '../areas.ts'
import type { Picture } from '../areas.ts'
import type { Panel } from '@elsmr/aplat-dashboard/panel'
import { empty } from './pack.ts'
import type { Mark, Own } from './pack.ts'

/** A page may count a moment later than the screen. */
const LATE = [0, 500, 1000, 1500]

/** What a screen writes there, like `Part::face` in `protocol/src/alone/page.rs`. */
export const textAt = ({ kind, moment }: Pick<Own['marks'][number], 'kind' | 'moment'>, now: number) => {
  const two = (value: number) => String(value).padStart(2, '0')
  const at = new Date(now)
  const left = Math.max(0, moment - Math.floor(now / 1000))
  if (kind === 'clock') return `${two(at.getHours())}:${two(at.getMinutes())}`
  return kind === 'minutes' ? String(Math.ceil(left / 60)) : `${Math.floor(left / 60)}:${two(left % 60)}`
}

/** Whether the page shows what the screen would, and no two of the places are in each other's way. An example can have a time of its own. */
export const isRight = ({ marks, places, boxes }: Own, now: number) =>
  marks.every((mark) => LATE.some((late) => textAt(mark, now - late) === mark.said))
  && boxes.every((box, i) => places.every((place, j) => i === j || !overlap(box, place)))

/** Whether these are still on the page, apart from what they say. Another clock can stand in the same place, and then nothing around it changes. */
export const isStillThere = ({ marks }: Own, now: readonly Mark[]) => marks.every((mark) => now.some((other) => isDeepStrictEqual({ ...other, said: mark.said }, mark)))

/** The page with the places of the digits empty. Null when the screen cannot go on with them: the page changed around them, or the text gets longer or shorter. */
export const withoutDigits = (panel: Panel, { marks, places, boxes, ground }: Own, picture: Picture, now: number): Picture | null => {
  if (marks.some((mark) => textAt(mark, now).length !== mark.said.length)) return null
  const bare = places.reduce((result, place) => empty(panel, result, place), picture)
  return boxes.every((box) => cutOut(panel, bare, box).equals(cutOut(panel, ground, box))) ? bare : null
}

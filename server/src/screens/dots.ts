import type { Picture } from '../areas.ts'
import { pixels } from '@elsmr/aplat-dashboard/panel'
import type { Panel } from '@elsmr/aplat-dashboard/panel'

/** In millimetres. The middle of the dots is so far from the lower edge, inside the edge that pages of the kit leave free. */
const UP = 5
const APART = 4
const RADIUS = 0.8
const LINE = 0.3
/** White around them, for a page that is black there. */
const AROUND = 2.2

/** Draws a dot for each page over the lower edge, the one at `at` filled. */
export const withDots = (panel: Panel, picture: Picture, { count, at }: { count: number, at: number | null }): Picture => {
  if (count < 2 || at === null) return picture
  const [up, apart, around] = [UP, APART, AROUND].map((one) => pixels(panel, one))
  const [radius, line] = [RADIUS, LINE].map((one) => one * panel.dpi / 25.4)
  const y0 = panel.height - up
  const left = Math.round((panel.width - (count - 1) * apart) / 2)
  const right = left + (count - 1) * apart
  const result = Buffer.from(picture)
  for (let y = y0 - around; y <= Math.min(y0 + around, panel.height - 1); y++) for (let x = Math.max(0, left - around); x <= Math.min(right + around, panel.width - 1); x++) {
    const which = Math.min(Math.max(Math.round((x - left) / apart), 0), count - 1)
    const far = Math.hypot(x - left - which * apart, y - y0)
    if ((x < left || x > right) && far > around) continue
    const isInk = far <= radius && (which === at || far > radius - line)
    const [byte, bit] = [(y * panel.width + x) >> 3, 0x80 >> (x & 7)]
    result[byte] = isInk ? result[byte] & ~bit : result[byte] | bit
  }
  return result
}

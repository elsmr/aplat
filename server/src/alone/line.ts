import { readFileSync } from 'node:fs'
import { paste } from '../areas.ts'
import type { Picture } from '../areas.ts'
import type { Panel } from '@elsmr/aplat-dashboard/panel'
import type { Size } from '@elsmr/eink-devices'

/** As the screen draws it, 1 for ink, see `protocol/src/alone/say.rs`. */
const BATTERY_LOW = readFileSync(new URL('../../../protocol/src/alone/signs/battery-low.bin', import.meta.url))
const BATTERY = { width: 96, height: 88, fromEdge: 96 }
/** The letters that a screen has of its own, see `protocol/src/alone/letters.rs`: the width of each, then its rows of whole bytes, 1 for ink. */
const LETTERS = readFileSync(new URL('../../../protocol/src/alone/letters.bin', import.meta.url))
const FIRST = 32
/** Where the screen writes too when it is alone. */
const LINE = { x: 608, y: 32, width: 656, height: 48 }
const sizeOf = (width: number) => Math.ceil(width / 8) * LINE.height

const letter = (code: number) => {
  let at = 0
  for (let before = FIRST; before < code; before++) at += 1 + sizeOf(LETTERS[at])
  return { width: LETTERS[at], rows: LETTERS.subarray(at + 1, at + 1 + sizeOf(LETTERS[at])) }
}

/** Writes a small line over the top of a page, as the screen does when it is alone. A panel where it does not fit stays as it is. */
export const withLine = (panel: Panel, picture: Picture, text: string): Picture => {
  if (panel.width < LINE.x + LINE.width) return picture
  const letters = [...text].map((one) => letter(one.charCodeAt(0)))
  const pixels = Buffer.alloc(LINE.width / 8 * LINE.height, 0xff)
  let left = Math.floor((LINE.width - letters.reduce((sum, { width }) => sum + width, 0)) / 2)
  for (const { width, rows } of letters) {
    for (let y = 0; y < LINE.height; y++) for (let x = 0; x < width; x++) {
      const isInk = rows[y * Math.ceil(width / 8) + (x >> 3)] & 0x80 >> (x & 7)
      if (isInk) pixels[(y * LINE.width + left + x) >> 3] &= ~(0x80 >> (left + x & 7))
    }
    left += width
  }
  return paste(panel, picture, LINE, pixels)
}

/** Draws the sign of a low battery at the top right, where Home has it. A panel where it does not fit stays as it is. */
export const withLowBattery = (panel: Size, picture: Picture): Picture => {
  const { width, height, fromEdge } = BATTERY
  if (panel.width < LINE.x + LINE.width) return picture
  return paste(panel, picture, { x: panel.width - fromEdge - width, y: fromEdge, width, height }, Buffer.from(BATTERY_LOW.map((byte) => ~byte)))
}

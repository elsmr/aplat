import { cutOut, isWhite } from './screen.ts'
import type { Picture } from './screen.ts'

const PLACES = 6
const placeOf = (n: number) => ({ x: 104 + n * 288, y: 600, width: 200, height: 200 })
const isBlack = (pixels: Picture) => pixels.every((byte) => byte === 0)

/** A box that is black in one of six places, so that the glass says which page it has. */
export const box = (n: number) => {
  const { x, y, width, height } = placeOf(n)
  return `<div style="position:absolute;left:${x}px;top:${y}px;width:${width}px;height:${height}px;background:#000"></div>`
}
export const hasBox = (...all: readonly number[]) => (glass: Picture) =>
  Array.from({ length: PLACES }, (_, n) => cutOut(glass, placeOf(n))).every((place, n) => (all.includes(n) ? isBlack(place) : isWhite(place)))
/** The middle of that box, for a finger. */
export const middleOf = (n: number) => {
  const { x, y, width, height } = placeOf(n)
  return [x + width / 2, y + height / 2] as const
}

/** The files of a dashboard. `more` goes into "aplat" of its package.json. A page that asks for its things is shown when it has them, one that does not after a second. */
export const files = (name: string, body: string, more: object = {}) => ({
  'package.json': JSON.stringify({ aplat: { title: name, ...more } }),
  'index.html': `<!doctype html><html lang="en"><meta charset="utf-8"><title>${name}</title><body style="margin:0;background:#fff">${body}<script>home.listen(() => {})</script>`,
})

/** @import { Kind } from '@elsmr/eink-devices' */
/** @import { Seen } from './device.ts' */
/** @import { Area } from './glass.js' */

/** As the server does it: a photo gets its greys when nothing changed for so long, in ms. */
const REST = 1000
/** More than this part of the page, or more areas, change in one go. */
const LARGE = 1 / 4
const MOST = 8

const overlap = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
/** With four shades, black and white are the outer ones, and those between are only for photos. */
export const forGlass = (device) => (device.glass.greys ? { ...device, shades: 4 } : device)

/** The shade of each pixel, rounded like on the server. `dots` has only those that a page can have, `greys` also those of a photo, or is null. */
const shadesOf = ({ data }, { shades, glass }, greyOf) => {
  const from = new Uint32Array(data.buffer)
  const [dots, last] = [new Uint8Array(from.length), shades - 1]
  let greys = null
  for (let i = 0; i < from.length; i++) {
    const pixel = from[i]
    const light = ((pixel >>> 16 & 255) * 18 + (pixel >>> 8 & 255) * 183 + (pixel & 255) * 55) >>> 8
    dots[i] = glass.greys ? (light > 127 ? last : 0) : Math.round(light * last / 255)
    // Only the greys of a photo have more green than blue.
    const grey = glass.greys && (pixel >>> 8 & 255) !== (pixel >>> 16 & 255) && greyOf.get(pixel)
    if (grey) (greys ??= new Uint8Array(from.length))[i] = grey
  }
  return { dots, greys: greys && greys.map((grey, i) => grey || dots[i]) }
}

/** Where a column can begin. */
const edgesOf = ({ width, columns: { step, from } }) => {
  const rest = from === 'right' ? width % step : 0
  return [0, ...Array.from({ length: Math.floor(width / step) - 1 }, (_, i) => rest + (i + 1) * step), width]
}
/** Runs of what is true, as `[from, to]`. */
const runs = (all) => all.reduce((found, is, i) => {
  if (!is) return found
  const last = found.at(-1)
  return last?.[1] === i ? [...found.slice(0, -1), [last[0], i + 1]] : [...found, [i, i + 1]]
}, [])
/** The areas that differ, as large as the device can change them. */
export const areasOf = (device, before, now) => {
  const { width, height, rows: { step } } = device
  const edges = edgesOf(device)
  const lines = Array.from({ length: Math.ceil(height / step) }, () => new Uint8Array(edges.length - 1))
  for (let y = 0; y < height; y++) {
    const line = lines[Math.floor(y / step)]
    for (let column = 0; column < line.length; column++) {
      for (let i = y * width + edges[column], end = y * width + edges[column + 1]; i < end && !line[column]; i++) if (before[i] !== now[i]) line[column] = 1
    }
  }
  return runs(lines.map((line) => line.includes(1))).flatMap(([top, bottom]) => {
    const band = lines.slice(top, bottom)
    return runs(Array.from(edges.slice(1), (_, column) => band.some((line) => line[column]))).map(([left, right]) => {
      const isIn = band.map((line) => line.subarray(left, right).includes(1))
      const [y, end] = [(top + isIn.indexOf(true)) * step, Math.min(height, (top + isIn.lastIndexOf(true) + 1) * step)]
      return { x: edges[left], y, width: edges[right] - edges[left], height: end - y }
    })
  })
}

/** An area as the emulator takes it. */
export const packed = ({ width: across, shades }, picture, { x, y, width, height }) => {
  const bits = Math.log2(shades)
  const pixels = new Uint8Array(width * height * bits / 8)
  for (let i = 0; i < width * height; i++) pixels[i * bits >> 3] |= picture[(y + Math.floor(i / width)) * across + x + i % width] << 8 - bits - (i * bits & 7)
  return pixels
}
const paste = (width, to, from, area) => {
  for (let y = area.y; y < area.y + area.height; y++) to.set(from.subarray(y * width + area.x, y * width + area.x + area.width), y * width + area.x)
}

/**
 * Shows each new picture of a page on the glass as a real screen does: what changed, once the ink there is done with the change before.
 * A photo gets its greys once the page rests.
 *
 * @param {Seen} device as `forGlass` gives it
 * @param {(next: { kind: Kind | 'grey', area: Area, pixels: Uint8Array }) => Promise<void>} change that of `openDevice`
 * @param {object} [options]
 * @param {readonly { isLight: boolean, colour: readonly number[] }[]} [options.greys] red, green and blue of what is grey in a photo, dark or light. No other thing on the page may have these colours, and they need more green than blue
 */
export const followPage = (device, change, { greys: given = [] } = {}) => {
  const greyOf = new Map(given.map(({ isLight, colour: [red, green, blue] }) => [(0xff000000 | blue << 16 | green << 8 | red) >>> 0, isLight ? 2 : 1]))
  const { width, height } = device
  const whole = { x: 0, y: 0, width, height }
  /** What the glass shows when all under way is done. */
  const shown = new Uint8Array(width * height).fill(device.shades - 1)
  let page = null
  let underWay = []
  let photos = []
  let isNew = true
  let changedAt = 0
  let resting

  const show = async (area, picture, kind) => {
    underWay = [...underWay, area]
    paste(width, shown, picture, area)
    await change({ kind, area, pixels: packed(device, picture, area) })
    underWay = underWay.filter((one) => one !== area)
    goOn()
  }
  const goOn = () => {
    if (!page) return
    const { dots, greys } = page
    const isFree = (area) => !underWay.some((one) => overlap(one, area))
    // A photo goes back to dots before anything else changes there.
    const back = photos.filter((photo) => areasOf(device, photo.dots, dots).some((area) => overlap(area, photo.area)))
    photos = photos.filter((photo) => !back.includes(photo))
    if (back.length) return back.forEach(({ area, dots: before }) => { void show(area, before, 'grey') })
    const target = Uint8Array.from(dots)
    for (const photo of photos) paste(width, target, photo.greys, photo.area)
    const areas = areasOf(device, shown, target)
    const isLarge = areas.length > MOST || areas.reduce((sum, area) => sum + area.width * area.height, 0) > width * height * LARGE
    if (areas.length && (isNew || isLarge || device.listens === 'sometimes')) {
      if (underWay.length) return
      const kind = isNew ? 'flash' : device.listens === 'sometimes' ? 'refresh' : 'plain'
      isNew = false
      void show(whole, target, kind)
    } else if (areas.length) areas.filter(isFree).forEach((area) => { void show(area, target, 'plain') })
    else if (greys && !photos.length && !underWay.length && performance.now() - changedAt >= REST) {
      const coming = areasOf(device, dots, greys).map((area) => ({ area, dots, greys }))
      photos = coming
      coming.forEach(({ area }) => { void show(area, greys, 'grey') })
    }
  }
  const draw = (image) => {
    const next = shadesOf(image, device, greyOf)
    if (page && !areasOf(device, page.dots, next.dots).length && Boolean(page.greys) === Boolean(next.greys)) return
    page = next
    changedAt = performance.now()
    clearTimeout(resting)
    resting = setTimeout(goOn, REST)
    goOn()
  }
  return {
    draw,
    /** The whole glass flashes once, against traces. */
    clean: () => { if (page && !underWay.length) void show(whole, Uint8Array.from(shown), 'flash') },
  }
}

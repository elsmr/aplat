/** @import { Change, Kind, Size } from '@elsmr/eink-devices' */
/** @import { Seen } from './device.ts' */

/**
 * The glass of an e-ink device over time. Pure: the same changes at the same times always give the same picture.
 * All times are in milliseconds, from any start, and never go back.
 *
 * @typedef {Size & { x: number, y: number }} Area
 * @typedef {{ area: Area, wanted: Uint8Array, rule: Change, start: number, end: number }} Running
 * @typedef {{ device: Seen, shades: Uint8Array, traces: Int16Array, changes: readonly Running[], rested: number }} Glass `shades` and `traces` are without what still changes. A trace is how much lighter white is there than untouched paper.
 */

/** A trace is kept as whole numbers, so many for one step of L*. So fine because one change can add less than a hundredth of a step. */
const FINE = 1024
/** No trace has as many steps. */
const MOST = 16
/** Nobody sees less than a sixteenth of a step, so what is closer gets the same colour. */
const SEEN = FINE / 16
const fromLinear = (light) => (light <= 0.0031308 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - 0.055)
const toByte = (light) => Math.round(255 * fromLinear(Math.min(1, Math.max(0, light))))
/** L*, in which equal steps look equal, from how much light comes back, and the other way round. */
const toLightness = (share) => (share > 216 / 24389 ? 116 * Math.cbrt(share) - 16 : share * 24389 / 27)
const fromLightness = (lightness) => (lightness > 8 ? ((lightness + 16) / 116) ** 3 : lightness * 27 / 24389)
const between = (from, to, share) => from + (to - from) * share
const brightness = ([red, green, blue]) => red * 0.2126 + green * 0.7152 + blue * 0.0722

/** A colour of a device for a monitor. With `light` 1 a sheet that gives back all light is as white as the monitor can be. */
export const onMonitor = (colour, light = 1) => colour.map((share) => toByte(share * light))

const meet = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
const covers = (a, b) => a.x <= b.x && a.y <= b.y && a.x + a.width >= b.x + b.width && a.y + a.height >= b.y + b.height
const lengthOf = (phases) => phases.reduce((sum, [, ms]) => sum + ms, 0)

/** White, and nothing was ever on it. */
export const newGlass = (/** @type {Seen} */ device) => /** @type {Glass} */ ({
  device, shades: new Uint8Array(device.width * device.height).fill(device.shades - 1), traces: new Int16Array(device.width * device.height), changes: [], rested: -Infinity,
})

const traceAfter = ({ traces }, trace, isChanged) => {
  const [steps, share] = isChanged ? traces.changed : traces.same
  return Math.round(between(trace, steps * FINE, share))
}

/** The same glass, with all that is done by then in `shades` and `traces`. */
export const settle = (/** @type {Glass} */ glass, /** @type {number} */ at) => {
  const done = glass.changes.filter(({ end }) => end <= at)
  if (!done.length) return glass
  const [shades, traces] = [Uint8Array.from(glass.shades), Int16Array.from(glass.traces)]
  for (const { area, wanted, rule } of done) {
    const after = [false, true].map((isChanged) => Int16Array.from({ length: 2 * MOST * FINE }, (_, i) => traceAfter(rule, i - MOST * FINE, isChanged)))
    for (let y = 0, i = 0; y < area.height; y++) {
      for (let to = (area.y + y) * glass.device.width + area.x, end = to + area.width; to < end; to++, i++) {
        traces[to] = after[Number(shades[to] !== wanted[i])][traces[to] + MOST * FINE]
        shades[to] = wanted[i]
      }
    }
  }
  return { ...glass, shades, traces, changes: glass.changes.filter(({ end }) => end > at), rested: Math.max(glass.rested, ...done.map(({ end }) => end)) }
}

/** How many pixels too far to the left the chip takes the picture of an area that starts where it cannot. */
const shiftOf = ({ width, columns: { step, from } }, area) => (from === 'right' ? (width - area.x - area.width) % step : -(area.x % step))

/**
 * Changes a part of the glass. It waits while something there still changes, or while the device cannot do more at a time.
 *
 * @param {Glass} glass
 * @param {{ kind: Kind | 'grey', area: Area, pixels: Uint8Array }} change `pixels` as `inShades` gives them: packed from the high bits down, the width of the area a multiple of 8
 * @param {number} at
 * @returns {Glass} The last of `changes` is this one, with its `start` and `end`.
 */
export const change = (glass, { kind, area, pixels }, at) => {
  const now = settle(glass, at)
  const { device, shades, changes } = now
  const { atOnce, sleeps, changes: rules, greys } = device.glass
  const [rule, bits, shift] = [kind === 'grey' ? greys.change : rules[kind], Math.log2(device.shades), shiftOf(device, area)]
  const wanted = new Uint8Array(area.width * area.height)
  for (let y = 0, i = 0; y < area.height; y++) {
    for (let x = shift; x < area.width + shift; x++, i++) {
      const bit = (y * area.width + x) * bits
      const isInside = x >= 0 && x < area.width
      wanted[i] = isInside ? pixels[bit >> 3] >> 8 - bits - (bit & 7) & device.shades - 1 : shades[(area.y + y) * device.width + Math.min(device.width - 1, Math.max(0, area.x + x))]
    }
  }
  const inTheWay = changes.filter((one) => one.rule.table !== rule.table || meet(one.area, area)).map(({ end }) => end)
  const hasRoom = changes.map(({ end }) => end).sort((a, b) => b - a)[atOnce - 1] ?? at
  const wakes = sleeps && !changes.length && at - now.rested > sleeps.after ? sleeps.wakes : 0
  const start = Math.max(at, hasRoom, ...inTheWay) + wakes
  return { ...now, changes: [...changes, { area, wanted, rule, start, end: start + Math.max(lengthOf(rule.changed), lengthOf(rule.same)) }] }
}

/** How far the ink has come after `ms` of pushes. */
const shareAfter = (curve, ms) => {
  const i = curve.findIndex(([end]) => end >= ms)
  if (i < 1) return i ? 1 : curve[0][1]
  const [[from, low], [to, high]] = [curve[i - 1], curve[i]]
  return between(low, high, (ms - from) / (to - from))
}

/** Where a shade rests between ink (0) and paper (1). Its steps look equal, as the datasheets say. */
const placeOf = ({ shades, glass: { paper, ink, greys } }, shade) => {
  if (shades === greys?.places.length) return greys.places[shade]
  const [dark, light] = [ink, paper].map(brightness)
  return (fromLightness(between(toLightness(dark), toLightness(light), shade / (shades - 1))) - dark) / (light - dark)
}

/** Where a pixel is between ink and paper, some time after its change started. */
const placeAfter = (device, was, will, phases, elapsed) => {
  const { toBlack, toWhite } = device.glass
  const next = placeOf(device, will)
  const goals = { black: 0, white: 1, opposite: next < 0.5 ? 1 : 0, new: next }
  return phases.reduce(({ place, left }, [goal, ms]) => {
    const target = goals[goal] ?? place
    const curve = target < place ? toBlack : toWhite
    return { place: left > 0 ? between(place, target, shareAfter(curve, Math.min(left, ms)) / shareAfter(curve, ms)) : place, left: left - ms }
  }, { place: placeOf(device, was), left: elapsed }).place
}

/** One pixel for a canvas. */
const paint = ({ paper, ink }, place, trace, light) => {
  const colour = ink.map((share, i) => between(share, paper[i], place))
  const before = brightness(colour)
  const after = fromLightness(toLightness(before) + trace / FINE * place)
  const [red, green, blue] = onMonitor(colour, light * after / before)
  return (0xff000000 | blue << 16 | green << 8 | red) >>> 0
}

/**
 * What one would see at that moment, as red, green, blue and alpha.
 *
 * @param {Glass} glass
 * @param {number} at
 * @param {Area} [area] all of it if not given
 * @param {number} [light] see `onMonitor`
 * @param {boolean} [hasTraces] without them one sees only what the glass should show
 */
export const look = (glass, at, area = { x: 0, y: 0, width: glass.device.width, height: glass.device.height }, light = 1, hasTraces = true) => {
  const { device, shades, traces, changes } = settle(glass, at)
  const out = new Uint32Array(area.width * area.height)
  /** Few pixels differ in what they were, will be and what trace they have, so each such colour is made only once. */
  const fill = (part, wanted, colourOf) => {
    const sorts = 2 * MOST * FINE / SEEN
    const known = new Uint32Array(device.shades ** 2 * sorts)
    const [left, right] = [Math.max(area.x, part.x), Math.min(area.x + area.width, part.x + part.width)]
    for (let y = Math.max(area.y, part.y); y < Math.min(area.y + area.height, part.y + part.height); y++) {
      const [row, there, here] = [y * device.width, (y - part.y) * part.width - part.x, (y - area.y) * area.width - area.x]
      for (let x = left; x < right; x++) {
        const was = shades[row + x]
        const trace = hasTraces ? Math.round(traces[row + x] / SEEN) : 0
        const will = wanted ? wanted[there + x] : was
        const key = (was * device.shades + will) * sorts + trace + sorts / 2
        out[here + x] = known[key] ||= colourOf(was, will, trace * SEEN)
      }
    }
  }
  const moving = changes.filter(({ start }) => start < at)
  if (!moving.some(({ area: part }) => covers(part, area))) fill(area, null, (was, _, trace) => paint(device.glass, placeOf(device, was), trace, light))
  for (const { area: part, wanted, rule, start, end } of moving) {
    fill(part, wanted, (was, will, trace) => {
      const place = placeAfter(device, was, will, was === will ? rule.same : rule.changed, at - start)
      return paint(device.glass, place, hasTraces ? between(trace, traceAfter(rule, trace, was !== will), (at - start) / (end - start)) : 0, light)
    })
  }
  return new Uint8ClampedArray(out.buffer)
}

/**
 * The pixels of a turned page, packed from the high bits down. Rounded and not dithered, because that breaks up text.
 *
 * @param {Pick<Seen, 'width' | 'height' | 'shades'>} device
 * @param {0 | 90 | 180 | 270} turn how far the picture is turned clockwise
 * @param {Uint8Array} colours blue, green, red and alpha
 */
export const inShades = ({ width, height, shades }, turn, colours) => {
  const [start, right, down] = { 0: [0, 1, width], 90: [(height - 1) * width, -width, 1], 180: [height * width - 1, -1, -width], 270: [width - 1, width, -1] }[turn]
  const size = turn % 180 ? { width: height, height: width } : { width, height }
  const bits = Math.log2(shades)
  const pixels = new Uint8Array(size.width * size.height * bits / 8)
  for (let y = 0, i = 0; y < size.height; y++) {
    for (let x = 0; x < size.width; x++, i++) {
      const at = (start + y * down + x * right) * 4
      const light = (colours[at] * 18 + colours[at + 1] * 183 + colours[at + 2] * 55) >>> 8
      const shade = Math.round(light * (shades - 1) / 255)
      pixels[i * bits >> 3] |= shade << 8 - bits - (i * bits & 7)
    }
  }
  return { size, bits, pixels }
}

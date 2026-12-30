/** @import { Kind } from '@elsmr/eink-devices' */
/** @import { Seen } from './device.ts' */
/** @import { Area } from './glass.js' */
import { change, look, newGlass, onMonitor, settle } from './glass.js'

const MILLIMETRES = 25.4
const BUTTONS = { ArrowLeft: 'left', ArrowRight: 'right', Escape: 'green' }
const MOST = { many: 5, one: 1, none: 0 }
/** Pixels between the fingers of a mouse with Shift or Alt. */
const APART = 180
/** Of a finger of the mouse, like a real one reports it. */
const SIZE = 20
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Tells what fingers do on a canvas that shows a device. A mouse is a finger, with Shift it is two and with Alt three.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {Seen} device
 * @param {(fingers: { id: number, x: number, y: number, size: number }[]) => void} tell all that are down now, at most 60 times a second
 */
const followFingers = (canvas, { width, height, parts }, tell) => {
  const most = MOST[parts.find(({ kind }) => kind === 'touch')?.fingers ?? 'none']
  /** The fingers of every pointer that is down. */
  let pointers = new Map()
  let told = { at: 0, hand: '[]' }
  const handOf = () => [...pointers.values()].flatMap(({ fingers }) => fingers)
  const report = () => {
    const hand = JSON.stringify(handOf())
    if (hand === told.hand) return
    told = { at: performance.now(), hand }
    tell(handOf())
  }
  const inside = (value, side) => Math.max(0, Math.min(side - 1, Math.floor(value)))
  const place = ({ clientX, clientY }) => {
    const box = canvas.getBoundingClientRect()
    return { x: inside((clientX - box.left) / box.width * width, width), y: inside((clientY - box.top) / box.height * height, height) }
  }
  const follow = (event, { ids, apart }) => {
    const size = event.pointerType === 'touch' ? Math.min(255, Math.round(event.width)) : SIZE
    const first = { id: ids[0], ...place(event), size }
    const many = event.pointerType !== 'mouse' ? 1 : event.altKey ? 3 : event.shiftKey ? 2 : 1
    const fingers = ids.slice(0, many).map((id, i) => ({ ...first, id, x: inside(first.x + i * apart, width) }))
    pointers = new Map([...pointers, [event.pointerId, { ids, apart, fingers }]])
  }
  canvas.onpointerdown = (event) => {
    const free = Array.from({ length: most }, (_, id) => id).filter((id) => !handOf().some((finger) => finger.id === id))
    if (!free.length) return
    canvas.setPointerCapture(event.pointerId)
    follow(event, { ids: free.slice(0, event.pointerType === 'mouse' ? 3 : 1), apart: place(event).x + 2 * APART < width ? APART : -APART })
    report()
  }
  canvas.onpointermove = (event) => {
    const pointer = pointers.get(event.pointerId)
    if (!pointer) return
    const { length } = handOf()
    follow(event, pointer)
    if (handOf().length !== length || performance.now() - told.at >= 1000 / 60) report()
  }
  canvas.onpointerup = canvas.onpointercancel = ({ pointerId }) => {
    report()
    pointers = new Map([...pointers].filter(([id]) => id !== pointerId))
    report()
  }
}

/**
 * Puts a device into a page, as the first thing in `parent`.
 *
 * @param {HTMLElement} parent
 * @param {Seen} device
 * @param {object} [options]
 * @param {number} [options.monitorDpi] real pixels per inch of the monitor. Then the device has its true size, else it fills the window
 * @param {number} [options.light] see `onMonitor`
 * @param {boolean} [options.hasTraces] see `look`
 * @param {boolean} [options.isFast] every change is done at once
 * @param {Parameters<typeof followFingers>[2]} [options.onFingers]
 * @param {(button: 'left' | 'right' | 'green') => void} [options.onButton] the arrow keys and Escape
 */
export const openDevice = (parent, device, { monitorDpi, light = 1, hasTraces = true, isFast = false, onFingers = () => {}, onButton = () => {} } = {}) => {
  const { width, height, dpi, frame } = device
  const [box, canvas] = [document.createElement('div'), document.createElement('canvas')]
  const mm = monitorDpi ? `${monitorDpi / MILLIMETRES / devicePixelRatio}px` : `min(96vw / ${frame.width}, (100vh - 70px) / ${frame.height})`
  const long = (millimetres) => `calc(${millimetres} * ${mm})`
  Object.assign(canvas, { width, height })
  canvas.style = `position: absolute; left: ${long(frame.left)}; top: ${long(frame.top)}; width: ${long(width / dpi * MILLIMETRES)}; height: ${long(height / dpi * MILLIMETRES)}; touch-action: none`
  box.style = `position: relative; flex: none; width: ${long(frame.width)}; height: ${long(frame.height)}; border-radius: ${long(frame.radius)}; background: rgb(${onMonitor(frame.colour, light)})`
  box.append(canvas)
  parent.prepend(box)
  const ink = canvas.getContext('2d', { willReadFrequently: true })

  const whole = { x: 0, y: 0, width, height }
  let glass = newGlass(device)
  let isTraced = hasTraces
  let isMoving = false
  const draw = (area, at) => ink.putImageData(new ImageData(look(glass, at, area, light, isTraced), area.width, area.height), area.x, area.y)
  const move = () => {
    const at = performance.now()
    for (const { area, start } of glass.changes) if (start < at) draw(area, at)
    isMoving = glass.changes.length > 0
    if (isMoving) requestAnimationFrame(move)
  }
  const press = ({ key }) => { if (device.parts.some(({ kind, id }) => kind === 'button' && id === BUTTONS[key])) onButton(BUTTONS[key]) }
  followFingers(canvas, device, onFingers)
  addEventListener('keydown', press)
  draw(whole, 0)

  return {
    canvas,
    /** Resolves when it is done. See `change` in `glass.js`. With `isAtOnce` nobody sees how it comes there. */
    change: async (/** @type {{ kind: Kind | 'grey', area: Area, pixels: Uint8Array }} */ next, isAtOnce = isFast) => {
      glass = change(glass, next, performance.now())
      const { end } = glass.changes.at(-1)
      if (!isMoving && !isAtOnce) move()
      while (!isAtOnce && performance.now() < end) await wait(end - performance.now())
      glass = settle(glass, end)
      draw(next.area, end)
    },
    /** They come and go on the glass all the time, so they are right from the first moment. */
    showTraces: (/** @type {boolean} */ is) => {
      isTraced = is
      draw(whole, performance.now())
    },
    close: () => {
      removeEventListener('keydown', press)
      box.remove()
    },
  }
}

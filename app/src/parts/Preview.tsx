import { useEffect, useRef, useState } from 'react'
import { Picture, Screen } from '@elsmr/aplat-design'
import { GREYS } from '@elsmr/aplat-kit/picture.js'
import { openDevice } from '@elsmr/eink-emulator/canvas.js'
import { followPage, forGlass } from '@elsmr/eink-emulator/follow.js'
import { ask, loadPicture, sizeIn, useDrawing } from '../api.ts'
import { LIGHT, drawingOf, emulatedOf, tonesOf } from '../hardware.ts'
import type { Kind } from '../kinds.ts'
import type { Answers } from '../words.ts'

const AGAIN = 2000
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
/** A promise that somebody else ends. */
const deferred = () => {
  let resolve = () => {}
  const promise = new Promise<void>((done) => { resolve = done })
  return { promise, resolve }
}
type Shown = { id: string, version: string }
/** Live, what someone presses really happens. In Demo nothing is real. */
export type Way = 'live' | 'made-up'
type Finger = { x: number, y: number } | null

/** A page of the server that works like on a screen. `draw` gets each picture of it. Gives what to do with a finger, null when it is gone. */
const useLive = ({ id, version }: Shown, { panel }: Kind, way: Way, draw: (picture: Blob) => Promise<void>) => {
  const opened = useRef<string | null>(null)
  /** A press while the page is still loading waits for it, because until then the picture is only a still. */
  const isReady = useRef(deferred())
  const last = useRef(Promise.resolve())
  const before = useRef<Finger>(null)
  const size = JSON.stringify(sizeIn(panel))
  useEffect(() => {
    let isGone = false
    const watch = async () => {
      let after = 0
      while (!isGone) {
        try {
          opened.current ??= (await ask<Answers['POST previews']>('previews', { dashboard: id, version, way, ...JSON.parse(size) })).id
          const next = await loadPicture(`previews/${opened.current}.png?after=${after}`)
          if (isGone || !next.number) continue
          after = next.number
          await draw(next.blob)
          isReady.current.resolve()
        } catch {
          // The server closes one that nobody looked at for a while.
          opened.current = null
          after = 0
          await wait(AGAIN)
        }
      }
    }
    const close = () => {
      isGone = true
      if (opened.current) void ask(`previews/${opened.current}`, {}, 'DELETE').catch(() => {})
      opened.current = null
    }
    // Whoever only passes by does not open a page.
    const start = setTimeout(watch, 250)
    return () => { clearTimeout(start); close() }
  }, [id, version, way, size])

  return (finger: Finger) => {
    const at = finger ?? before.current
    const phase = !finger ? 'up' : before.current ? 'move' : 'down'
    before.current = finger
    // One after the other, or a page would see a finger go up before it came down.
    if (at) last.current = last.current.then(() => isReady.current.promise).then(() => ask(`previews/${opened.current}`, { phase, x: at.x, y: at.y })).then(() => {}, () => {})
  }
}

const pixelsOf = async (picture: Blob) => {
  const bitmap = await createImageBitmap(picture, { colorSpaceConversion: 'none' })
  const pen = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!
  pen.drawImage(bitmap, 0, 0)
  return pen.getImageData(0, 0, bitmap.width, bitmap.height)
}
const isCalm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
/** The glass of this kind of screen, in `place`. The first picture is there at once, and after that it changes as the ink does. */
const openGlass = (place: HTMLElement, screen: Kind, onFinger: (finger: Finger) => void) => {
  const device = forGlass(emulatedOf(screen))
  const { canvas, change, close } = openDevice(place, device, { light: LIGHT, onFingers: ([finger]) => onFinger(finger ?? null) })
  for (const { style } of [canvas, canvas.parentElement!]) Object.assign(style, { width: '100%', height: '100%', background: 'none' })
  canvas.role = 'img'
  canvas.ariaLabel = 'What it shows'
  let isFirst = true
  const { draw } = followPage(device, (next) => {
    const isAtOnce = isFirst || isCalm()
    isFirst = false
    return change(next, isAtOnce)
  }, { greys: GREYS })
  return { draw, close }
}

/** The most room that it takes. */
export const LARGE: [string, string] = ['100cqw', 'max(24rem, calc(100svh - 18.75rem))']
/** A dashboard on this kind of screen, large and as it would be there. It is made for one kind and one way: give it a `key` with those. */
export function Preview({ shown, screen, way, moves }: { shown: Shown, screen: Kind, way: Way, moves: string }) {
  const still = useDrawing(`${shown.version}.${shown.id}`, screen.panel)
  const place = useRef<HTMLSpanElement>(null)
  const glass = useRef<ReturnType<typeof openGlass>>(null)
  const [isLive, setLive] = useState(false)
  const press = useLive(shown, screen, way, async (picture) => { glass.current?.draw(await pixelsOf(picture)); setLive(true) })
  const pressed = useRef(press)
  pressed.current = press
  useEffect(() => {
    glass.current = openGlass(place.current!, screen, (finger) => pressed.current(finger))
    return () => glass.current?.close()
  }, [])
  return (
    <Screen
      screen={drawingOf(screen)} moves={moves} within={LARGE}
      picture={
        <span className="relative block size-full">
          <Picture tones={tonesOf(screen)} src={still} alt="" className="absolute inset-0 size-full" />
          <span ref={place} className={`absolute inset-0 block ${screen.panel.touch ? 'cursor-pointer' : ''} ${isLive ? '' : 'opacity-0'}`} />
        </span>
      }
    />
  )
}

import { useEffect, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import { Screen } from 'aplat-design'
import { ask, load, sizeIn, useDrawing } from '../api.ts'
import { drawingOf } from '../hardware.ts'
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
/** A page of the server that works like on a screen. Gives its newest picture, null until there is one, and what to do with a finger. */
const useLive = ({ id, version }: Shown, { panel }: Kind, way: Way) => {
  const [picture, setPicture] = useState<string | null>(null)
  const opened = useRef<string | null>(null)
  /** A press while the page is still loading waits for it, because until then the picture is only a still. */
  const isReady = useRef(deferred())
  const last = useRef(Promise.resolve())
  const size = JSON.stringify(sizeIn(panel))
  useEffect(() => {
    let isGone = false
    const watch = async () => {
      let after = 0
      while (!isGone) {
        try {
          opened.current ??= (await ask<Answers['POST previews']>('previews', { dashboard: id, version, way, ...JSON.parse(size) })).id
          const next = await load(`/previews/${opened.current}.png?after=${after}`)
          if (isGone || !next.number) continue
          after = next.number
          setPicture(next.src)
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

  /** One after the other, or a page would see a finger go up before it came down. */
  const touch = (phase: 'down' | 'move' | 'up', x: number, y: number) => {
    last.current = last.current.then(() => isReady.current.promise).then(() => ask(`previews/${opened.current}`, { phase, x, y })).then(() => {}, () => {})
  }
  return { picture, touch }
}

/** A dashboard on this kind of screen, large and as it would be there. */
export function Preview({ shown, screen, way, moves }: { shown: Shown, screen: Kind, way: Way, moves: string }) {
  const still = useDrawing(`${shown.version}.${shown.id}`, screen.panel)
  const { picture, touch } = useLive(shown, screen, way)
  const isDown = useRef(false)
  const { width, height, touch: canTouch } = screen.panel
  const tell = (phase: 'down' | 'move' | 'up') => (event: PointerEvent<HTMLDivElement>) => {
    if (!canTouch || (phase !== 'down' && !isDown.current)) return
    const glass = event.currentTarget.querySelector('img')!.getBoundingClientRect()
    const at = (place: number, start: number, length: number, most: number) => Math.min(most - 1, Math.max(0, Math.floor((place - start) / length * most)))
    if (phase === 'down') {
      if (!(event.target instanceof HTMLImageElement) || event.button !== 0) return
      event.currentTarget.setPointerCapture(event.pointerId)
    }
    isDown.current = phase !== 'up'
    touch(phase, at(event.clientX, glass.left, glass.width, width), at(event.clientY, glass.top, glass.height, height))
  }
  return (
    <div onPointerDown={tell('down')} onPointerMove={tell('move')} onPointerUp={tell('up')} onPointerCancel={tell('up')} onDragStart={(event) => event.preventDefault()} className={canTouch ? 'w-fit cursor-pointer touch-none select-none' : 'w-fit'}>
      <Screen screen={drawingOf(screen)} picture={picture ?? still} alt="What it shows" moves={moves} within={['100cqw', 'max(24rem, calc(100svh - 18.75rem))']} />
    </div>
  )
}

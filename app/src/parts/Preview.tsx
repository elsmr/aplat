import { useEffect, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import { Screen } from 'aplat-design'
import { ask, load, sizeIn, useDrawing } from '../api.ts'
import { drawingOf } from '../hardware.ts'
import { pretendedOf } from '../words.ts'
import type { Answers, Screen as OneScreen } from '../words.ts'

const AGAIN = 2000
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
/** `version` is null for an example. */
export type Shown = { id: string, version: string | null }
export type Tried = { way: string, state?: string }
export const whatOf = ({ id, version }: Shown) => (version ? `${version}.${id}` : `_example.${id}`)

/** What is known of an open preview. */
export type Told = Answers['GET previews/id']
/** A page of the server that works like on a screen. Gives its newest picture, null until there is one, and what to do with a finger. `onTold` gets null while nobody knows. */
const useLive = ({ id, version }: Shown, { panel }: Pick<OneScreen, 'panel'>, { way, state }: Tried, onTold: (told: Told | null) => void) => {
  const [picture, setPicture] = useState<string | null>(null)
  const [pretended, setPretended] = useState<readonly string[]>([])
  const opened = useRef<string | null>(null)
  const last = useRef(Promise.resolve())
  const size = JSON.stringify(sizeIn(panel))
  useEffect(() => {
    let isGone = false
    const what = version ? { dashboard: id, version, way, state } : { example: id }
    const watch = async () => {
      let after = 0
      while (!isGone) {
        try {
          opened.current ??= (await ask<Answers['POST previews']>('previews', { ...what, ...JSON.parse(size) })).id
          const next = await load(`/previews/${opened.current}.png?after=${after}`)
          if (isGone || !next.number) continue
          after = next.number
          setPicture(next.src)
          const told = await ask<Told>(`previews/${opened.current}`)
          if (!isGone) onTold(told)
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
    setPicture(null)
    setPretended([])
    onTold(null)
    // Whoever only passes by does not open a page.
    const start = setTimeout(watch, 250)
    return () => { clearTimeout(start); close() }
  }, [id, version, way, state, size])

  /** One after the other, or a page would see a finger go up before it came down. */
  const touch = (phase: 'down' | 'move' | 'up', x: number, y: number) => {
    const preview = opened.current
    if (!preview) return
    last.current = last.current.then(async () => {
      await ask(`previews/${preview}`, { phase, x, y })
      if (phase === 'up') setPretended((await wait(300).then(() => ask<Told>(`previews/${preview}`))).pretended)
    }).catch(() => {})
  }
  return { picture, pretended, touch }
}

/** A dashboard on this screen as it would be there. What someone presses really happens on its page. */
export function Preview({ shown, screen, tried, moves, nameOf, onTold }: { shown: Shown, screen: Pick<OneScreen, 'name' | 'model' | 'panel'>, tried: Tried, moves: string, nameOf: (app: string) => string, onTold: (told: Told | null) => void }) {
  const still = useDrawing(whatOf(shown), screen.panel)
  const { picture, pretended, touch } = useLive(shown, screen, tried, onTold)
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
    <div className="relative max-md:mx-auto max-md:w-fit">
      <div onPointerDown={tell('down')} onPointerMove={tell('move')} onPointerUp={tell('up')} onPointerCancel={tell('up')} onDragStart={(event) => event.preventDefault()} className={canTouch ? 'w-fit cursor-pointer touch-none select-none' : 'w-fit'}>
        <Screen screen={drawingOf(screen)} picture={picture ?? still} moves={moves} within={['100cqw', 'var(--high)']} />
      </div>
      <p role="status" className="absolute inset-x-0 bottom-0 empty:hidden text-center text-sm"><span className="inline-block rounded-lg bg-surface px-3 py-1.5 empty:hidden">{tried.way === 'live' ? '' : pretendedOf(pretended, nameOf)}</span></p>
    </div>
  )
}

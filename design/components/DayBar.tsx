import { useEffect, useRef } from 'react'
import type { KeyboardEvent, PointerEvent as Down } from 'react'
import { cn } from 'cn'

const WHOLE = 24 * 60
const HOURS = ['0:00', '6:00', '12:00', '18:00', '24:00']
type Props = {
  label: string
  /** What is on, from which minute of the day. The first one is at 0, and each goes on until the next. */
  blocks: readonly { at: number; name: string; /** That minute as a time. */ from: string }[]
  open: number
  onOpen: (i: number) => void
  /** Someone drags the start of this block there, or moves it with the arrow keys. It says how far that goes. */
  onMove: (i: number, at: number) => void
  /** They let go of it. */
  onDone: () => void
  /** Minutes. */
  step: number
}
/** A day at a glance: what is on when. Each block can be opened, and its start can be dragged. */
export function DayBar({ label, blocks, open, onOpen, onMove, onDone, step }: Props) {
  const bar = useRef<HTMLDivElement>(null)
  const stop = useRef(() => {})
  useEffect(() => () => stop.current(), [])
  const drag = (i: number) => (event: Down) => {
    if (event.button !== 0) return
    event.preventDefault()
    const { left, width } = bar.current!.getBoundingClientRect()
    // On the window, because the handle moves below the finger.
    const follow = ({ clientX }: PointerEvent) => onMove(i, Math.round((clientX - left) / width * WHOLE / step) * step)
    const end = () => { stop.current(); onDone() }
    stop.current = () => { removeEventListener('pointermove', follow); removeEventListener('pointerup', end); removeEventListener('pointercancel', end) }
    addEventListener('pointermove', follow)
    addEventListener('pointerup', end)
    addEventListener('pointercancel', end)
  }
  const byKey = (i: number) => (event: KeyboardEvent) => {
    const by = { ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step }[event.key]
    if (!by) return
    event.preventDefault()
    onMove(i, blocks[i].at + by)
    onDone()
  }
  return (
    <div>
      <div ref={bar} role="group" aria-label={label} className="relative flex h-18.5 overflow-hidden rounded-lg select-none">
        {blocks.map(({ at, name, from }, i) => (
          <button
            key={i} type="button" aria-pressed={i === open} onClick={() => onOpen(i)} style={{ width: `${((blocks[i + 1]?.at ?? WHOLE) - at) / WHOLE * 100}%` }}
            className={cn('flex h-full flex-none flex-col items-start justify-center overflow-hidden bg-subtle px-2.5 text-left text-[0.875rem] leading-tight whitespace-nowrap outline-offset-[-4px]! not-first:border-l-2 not-first:border-background', i === open && 'bg-primary text-primary-foreground outline-primary-foreground!')}
          ><span className="font-medium">{name}</span>{from}</button>
        ))}
        {blocks.map(({ at, name, from }, i) => i > 0 && (
          <span
            key={i} role="slider" tabIndex={0} aria-label={`${name} from`} aria-valuemin={0} aria-valuemax={WHOLE} aria-valuenow={at} aria-valuetext={from} onPointerDown={drag(i)} onKeyDown={byKey(i)} style={{ left: `${at / WHOLE * 100}%` }}
            className="absolute inset-y-0 grid w-6 -translate-x-1/2 cursor-ew-resize touch-none place-items-center rounded-md outline-offset-[-3px]! after:h-6 after:w-1 after:rounded-full after:bg-foreground after:ring-2 after:ring-background"
          />
        ))}
      </div>
      <div aria-hidden className="mt-1.25 flex justify-between text-[0.8125rem] text-muted-foreground">{HOURS.map((hour) => <span key={hour}>{hour}</span>)}</div>
    </div>
  )
}

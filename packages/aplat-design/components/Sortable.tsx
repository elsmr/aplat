import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent as Down, ReactNode } from 'react'
import { messageOf } from './Button.tsx'
import { Icon } from './Icon.tsx'
import { notify } from './Messages.tsx'

type Item = { id: string; name: string }
type Props = { label: string; items: readonly Item[]; /** Hears the ids in their new order, once someone lets go. */ onSort: (ids: string[]) => unknown; /** What stands in a line, behind its handle. */ children: (id: string) => ReactNode }

/** A list that someone puts in order: by dragging the handle of a line, or with the arrow keys on it. */
export function Sortable({ label, items, onSort, children }: Props) {
  const given = items.map(({ id }) => id)
  const [moved, move] = useState<readonly string[] | null>(null)
  const list = useRef<HTMLUListElement>(null)
  const stop = useRef(() => {})
  const [said, say] = useState('')
  // Until what comes from outside is what someone made of it, or has other lines: an answer can still be of the move before.
  useEffect(() => move((now) => (now && given.join(' ') !== now.join(' ') && given.toSorted().join(' ') === now.toSorted().join(' ') ? now : null)), [given.join(' ')])
  useEffect(() => () => stop.current(), [])
  const order = moved ?? given
  const nameOf = (id: string) => items.find((one) => one.id === id)?.name ?? id
  const put = (id: string, at: number, all: readonly string[]) => all.filter((one) => one !== id).toSpliced(at, 0, id)

  const sort = async (next: readonly string[]) => {
    try { await onSort([...next]) } catch (error) {
      move(null)
      notify('It is not in another order', { body: messageOf(error) })
    }
  }

  const drag = (id: string) => (event: Down) => {
    if (event.button !== 0) return
    event.preventDefault()
    let now = order
    // On the window, because the line itself moves to another place in the page meanwhile.
    const follow = ({ clientY }: PointerEvent) => {
      const others = [...list.current!.children].filter((line) => (line as HTMLElement).dataset.id !== id)
      const at = others.filter((line) => { const { top, height } = line.getBoundingClientRect(); return top + height / 2 < clientY }).length
      now = put(id, at, now)
      move(now)
    }
    const end = ({ type }: Event) => {
      stop.current()
      if (type === 'pointercancel') move(null)
      else if (now.join(' ') !== order.join(' ')) void sort(now)
    }
    stop.current = () => { removeEventListener('pointermove', follow); removeEventListener('pointerup', end); removeEventListener('pointercancel', end) }
    addEventListener('pointermove', follow)
    addEventListener('pointerup', end)
    addEventListener('pointercancel', end)
  }
  const byKey = (id: string, i: number) => (event: KeyboardEvent) => {
    const at = i + ({ ArrowUp: -1, ArrowDown: 1 }[event.key] ?? 0)
    if (at === i) return
    event.preventDefault()
    if (at < 0 || at >= order.length) return
    const next = put(id, at, order)
    move(next)
    say(`${nameOf(id)} is number ${at + 1} of ${order.length}`)
    void sort(next)
  }
  return (
    <>
      <ul ref={list} aria-label={label} className="border-t">
        {order.map((id, i) => (
          <li key={id} data-id={id} className="flex min-h-23 items-center gap-x-3 border-b py-3 sm:gap-x-4">
            {order.length > 1 && <button type="button" aria-label={`Move ${nameOf(id)}, number ${i + 1}`} title="Drag, or use the arrow keys" onPointerDown={drag(id)} onKeyDown={byKey(id, i)} className="-mx-1.5 grid h-10 w-7 shrink-0 cursor-grab touch-none place-items-center rounded-md text-muted-foreground hover:text-foreground active:cursor-grabbing"><Icon name="drag" /></button>}
            {children(id)}
          </li>
        ))}
      </ul>
      <p role="status" className="sr-only">{said}</p>
    </>
  )
}

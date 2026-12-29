import { useEffect, useRef, type ReactNode } from 'react'
import { cn } from 'cn'

export type Turn = {
  id: string
  said: string
  /** When, by which agent, and where it shows now. */
  when: string
  reply?: string
  /** What the agent did so far. While it works, the last one is what it does now. */
  steps?: readonly string[]
  isWorking?: boolean
  /** What it needs or offers, such as a Connection or a Button. Only while this turn is open. */
  children?: ReactNode
}

/** What you asked for and what came of it, where each turn is a version you can look at. The newest is last, and on a phone first. */
export const Talk = ({ turns, open, onOpen, className }: { turns: Turn[]; open: string; onOpen: (id: string) => void; className?: string }) => {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const [scrolls, turn] = [box.current, box.current?.querySelector<HTMLElement>('[aria-current]')]
    if (scrolls && turn) scrolls.scrollTop = turn.offsetTop + turn.offsetHeight - scrolls.clientHeight + 40
  }, [open, turns])
  return (
    <div ref={box} className={cn('relative -mx-2 flex min-h-0 flex-col overflow-y-auto px-2', className)}>
      <ol aria-label="What you asked" className="flex flex-col gap-5 pb-1 max-md:flex-col-reverse md:mt-auto">
        {turns.map(({ id, said, when, reply, steps = [], isWorking = false, children }) => {
          const isOpen = id === open
          return (
            <li key={id} aria-current={isOpen || undefined}>
              <button type="button" aria-pressed={isOpen} onClick={() => onOpen(id)} className={cn('block rounded-md text-left leading-tight font-medium text-pretty text-muted-foreground outline-offset-2 outline-ring hover:text-foreground focus-visible:outline-3', isOpen && 'text-[1.2em] text-foreground')}>{said}</button>
              <p className="text-xs text-muted-foreground">{when}</p>
              {isOpen && (
                <div aria-live="polite" className="mt-2.5">
                  {isWorking
                    ? <ul className="space-y-0.5">{steps.map((step, i) => <li key={step} className="flex items-baseline gap-2.5"><span aria-hidden className={cn('size-2.25 shrink-0 border-2 border-foreground', i < steps.length - 1 && 'bg-foreground')} />{step}</li>)}</ul>
                    : reply && <p>{reply}</p>}
                  {children && <div className="mt-3.5 flex flex-wrap items-center gap-x-5.5 gap-y-1">{children}</div>}
                </div>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}

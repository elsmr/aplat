import type { ReactNode } from 'react'
import { cn } from 'cn'
import { Button } from './Button.tsx'
import { useHeading } from './Section.tsx'
import { ToneIcon } from './Status.tsx'

/** What useQuery() from @tanstack/react-query returns. */
export type Query<T> = { data: T | undefined; error: unknown; isPending: boolean; refetch: () => unknown }
/** Local data that needs no request. */
export const ready = <T,>(data: T): Query<T> => ({ data, error: null, isPending: false, refetch: () => undefined })

type Empty = { title: string; body?: string }
function Nothing({ title, body }: Empty) {
  const Heading = useHeading()
  return (
    <div className="flex min-h-40 flex-col items-start justify-center gap-1 py-8">
      <Heading className="font-heading text-lg">{title}</Heading>
      {body && <p className="max-w-prose text-base text-muted-foreground">{body}</p>}
    </div>
  )
}

type Props<T> = { query: Query<T>; /** What is loading: "visits". */ what: string; /** Shown for a list without items. */ empty?: Empty; lines?: number; children: (data: T) => ReactNode }
/** Shows exactly one of: loading, error with retry, empty, data. */
export function State<T>({ query, what, empty, lines = 6, children }: Props<T>) {
  if (query.data !== undefined && !query.error) return empty && Array.isArray(query.data) && !query.data.length ? <Nothing {...empty} /> : children(query.data)
  if (query.error)
    return (
      <div role="alert" className="flex min-h-40 flex-col items-start justify-center gap-3">
        <p className="flex items-center gap-2 text-base"><ToneIcon tone="danger" />Could not load {what}.</p>
        <Button label="Try again" onClick={async () => { await query.refetch() }} />
      </div>
    )
  return (
    <div role="status">
      <span className="sr-only">Loading {what}</span>
      <div aria-hidden className="flex flex-col gap-4 py-3">{Array.from({ length: lines }, (_, i) => <div key={i} className={cn('h-4 animate-pulse rounded-md bg-(--kit-soft-pressed)', ['w-full', 'w-11/12', 'w-4/5'][i % 3])} />)}</div>
    </div>
  )
}

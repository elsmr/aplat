import { useRef } from 'react'
import type { ReactNode } from 'react'
import { Alert } from './Alert.tsx'
import { messageOf } from './Button.tsx'
import { RowsLoading } from './List.tsx'
import { useHeading } from './Section.tsx'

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

type Props<T> = { query: Query<T>; /** What is loading: "visits". */ what: string; /** Shown for a list without items. */ empty?: Empty; /** Stands there while it loads, in the shape of what comes. */ like?: ReactNode; children: (data: T) => ReactNode }
/** Shows exactly one of: loading, error with retry, empty, data. */
export function State<T>({ query, what, empty, like = <RowsLoading />, children }: Props<T>) {
  // A query that never had data forgets its error each time that it tries again.
  const last = useRef<unknown>(null)
  last.current = query.error ?? (query.data === undefined ? last.current : null)
  if (query.data !== undefined && !query.error) return empty && Array.isArray(query.data) && !query.data.length ? <Nothing {...empty} /> : children(query.data)
  if (last.current) return <div role="alert"><Alert tone="danger" title={`Could not load ${what}`} body={messageOf(last.current)} action={{ label: 'Try again', onClick: async () => { await query.refetch() } }} /></div>
  return <div role="status"><span className="sr-only">Loading {what}</span><div aria-hidden inert className="loading-in">{like}</div></div>
}

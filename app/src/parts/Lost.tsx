import type { ReactNode } from 'react'
import { Alert, Button, Page } from '@elsmr/aplat-design'

type Asked = { data: unknown, error: Error | null }
/** What was there stays when the server is gone for a moment. */
export const kept = <Q extends Asked>(query: Q): Q => ({ ...query, error: query.data === undefined ? query.error : null })
type Query = Asked & { refetch: () => Promise<unknown> }
/** The same, but it is only there when these are too, and fails when one of them does. */
export const keptWith = <Q extends Query>(query: Q, ...others: readonly Query[]) => {
  const all = [query, ...others].map(kept)
  return { ...query, data: all.every(({ data }) => data !== undefined) ? query.data as Q['data'] : undefined, error: all.find(({ error }) => error)?.error ?? null, refetch: () => Promise.all(all.map(({ refetch }) => refetch())) }
}
/** Whether one of these was asked for and is not there, also while it is tried again. */
export const hasFailed = (...queries: readonly { data: unknown, isFetched: boolean }[]) => queries.some(({ data, isFetched }) => isFetched && data === undefined)
export const Lost = ({ queries }: { queries: readonly Asked[] }) => {
  const lost = queries.find(({ data, error }) => error && data !== undefined)
  return lost ? <Alert tone="danger" title={lost.error!.message} body="You see how it was. This page tries again by itself." /> : null
}
/** For what stands over a whole page, as wide as what is in it. */
export const Above = ({ children }: { children: ReactNode }) => <div className="mx-auto flex w-full max-w-(--kit-max-width) flex-col gap-3 px-4 pt-2 pb-3 empty:hidden md:px-(--pad)">{children}</div>

/** For the address of something that is not there. */
export const Gone = ({ what, body, back }: { what: string, body: string, back: { label: string, href: string } }) => (
  <Page title={`There is no such ${what}`} back={back} className="gap-5"><p className="max-w-prose text-muted-foreground">{body}</p><Button label={`Go to ${back.label}`} href={back.href} /></Page>
)

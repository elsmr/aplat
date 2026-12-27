import { Alert } from 'aplat-design'

type Asked = { data: unknown, error: Error | null }
/** What was there stays when the server is gone for a moment. */
export const kept = <Q extends Asked>(query: Q): Q => ({ ...query, error: query.data === undefined ? query.error : null })
export const Lost = ({ queries }: { queries: readonly Asked[] }) => {
  const lost = queries.find(({ data, error }) => error && data !== undefined)
  return lost ? <Alert tone="danger" title={lost.error!.message} body="You see how it was. This page tries again by itself." /> : null
}

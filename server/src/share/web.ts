import type { Answers, Sent } from '../api.ts'
import { isDashboard } from '../dashboards/dashboard.ts'
import { asked } from '../requests.ts'
import type { Sharing } from './share.ts'

type Answer = { code: number, type: string, body: string | Buffer, more?: Record<string, string> }

const JSON_TYPE = 'application/json'

/** The commands behind the pages of the app where a person installs, updates or downloads a dashboard. Null for any other address. */
export const answerShared = async (sharing: Sharing, method: string, path: string, body: () => Promise<string>): Promise<Answer | null> => {
  const [, zipped] = path.match(/^\/shared\/([a-z0-9-]+)\.zip$/) ?? []
  const [, given] = path.match(/^\/api\/share\/([a-z0-9-]+)$/) ?? []
  const [, own, what] = path.match(/^\/api\/dashboards\/([a-z0-9-]+)\/(releases|update)$/) ?? []
  const [isTaking, id] = path.match(/^\/api\/shared(?:\/([a-z0-9-]+))?$/) ?? []
  if (!zipped && !given && !own && !isTaking) return null
  const json = (value: unknown): Answer => ({ code: 200, type: JSON_TYPE, body: JSON.stringify(value, (name, one) => (name === 'picture' ? Buffer.from(one.data ?? one).toString('base64') : one)) })
  try {
    if (method === 'GET') {
      if (zipped && isDashboard(zipped)) return { code: 200, type: 'application/zip', body: await sharing.zip(zipped), more: { 'content-disposition': `attachment; filename="${zipped}.zip"` } }
      if (given) return json(await sharing.share(given) satisfies Answers['GET share/id'])
      if (what === 'releases') return json(await sharing.releases(own) satisfies Answers['GET dashboards/id/releases'])
      if (id) return json(await sharing.asking(id) as Sent<Awaited<ReturnType<Sharing['asking']>>> satisfies Answers['GET shared/id'])
    }
    const isPost = method === 'POST'
    if (isPost && what === 'update') return json(await sharing.update(own, asked('POST dashboards/id/update', await body())) satisfies Answers['POST dashboards/id/update'])
    if (isPost && id) return json({ dashboard: await sharing.agree(id, asked('POST shared/id', await body())) } satisfies Answers['POST shared/id'])
    if (isPost && isTaking) return json(await sharing.take(asked('POST shared', await body())) as Sent<Awaited<ReturnType<Sharing['take']>>> satisfies Answers['POST shared'])
    return { code: 404, type: JSON_TYPE, body: '{"problem":"There is no such page."}' }
  } catch (error) {
    return { code: 400, type: JSON_TYPE, body: JSON.stringify({ problem: (error as Error).message }) }
  }
}

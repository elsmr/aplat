import type { Answers, Sent } from '../api.ts'
import type { Sharing } from './share.ts'

type Answer = { code: number, type: string, body: string | Buffer, more?: Record<string, string> }

const JSON_TYPE = 'application/json'

/** The commands behind the pages of the app where a person takes a dashboard of someone else and says yes, or gives one away. Null for any other address. */
export const answerShared = async (sharing: Sharing, method: string, path: string, body: () => Promise<string>): Promise<Answer | null> => {
  const [, zipped] = path.match(/^\/shared\/folders\/([a-z0-9-]+)\.zip$/) ?? []
  const [, given] = path.match(/^\/api\/share\/([a-z0-9-]+)$/) ?? []
  const [isTaking, id] = path.match(/^\/api\/shared(?:\/([a-z0-9-]+))?$/) ?? []
  if (!zipped && !given && !isTaking) return null
  const json = (value: unknown): Answer => ({ code: 200, type: JSON_TYPE, body: JSON.stringify(value, (name, one) => (name === 'picture' ? Buffer.from(one.data ?? one).toString('base64') : one)) })
  try {
    if (zipped && method === 'GET') {
      const file = await sharing.zip(zipped)
      if (file) return { code: 200, type: 'application/zip', body: file, more: { 'content-disposition': `attachment; filename="${zipped}.zip"` } }
    }
    if (id && method === 'GET') return json(await sharing.asking(id) as Sent<Awaited<ReturnType<Sharing['asking']>>> satisfies Answers['GET shared/id'])
    const said = method === 'POST' ? Object(JSON.parse(await body())) : null
    if (said && given) return json(await sharing.share(given, said.replace, said.keep) as Sent<Awaited<ReturnType<Sharing['share']>>> satisfies Answers['POST share/id'])
    if (said && id) return json({ dashboard: await sharing.agree(id, said) } satisfies Answers['POST shared/id'])
    if (said && isTaking) return json(await sharing.take(said.address, said.folder) as Sent<Awaited<ReturnType<Sharing['take']>>> satisfies Answers['POST shared'])
    return { code: 404, type: JSON_TYPE, body: '{"problem":"There is no such page."}' }
  } catch (error) {
    return { code: 400, type: JSON_TYPE, body: JSON.stringify({ problem: (error as Error).message }) }
  }
}

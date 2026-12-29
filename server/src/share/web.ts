import type { Answers, Sent } from '../api.ts'
import type { Sharing } from './share.ts'

type Answer = { code: number, type: string, body: string | Buffer, more?: Record<string, string> }

const JSON_TYPE = 'application/json'

/** The commands behind the page of the app where a person opens a file and says yes, and the files that go out. Null for any other address. */
export const answerShared = async (sharing: Sharing, method: string, path: string, body: () => Promise<Buffer>): Promise<Answer | null> => {
  const [, api, what = ''] = path.match(/^(\/api)?\/shared(?:\/([a-z0-9-]+|files\/[a-z0-9-]+\.aplat))?$/) ?? []
  if (!api && !what.startsWith('files/')) return null
  const json = (value: unknown): Answer => ({ code: 200, type: JSON_TYPE, body: JSON.stringify(value, (name, one) => (name === 'picture' ? Buffer.from(one.data ?? one).toString('base64') : one)) })
  try {
    if (!api && method === 'GET') {
      const file = await sharing.sent(what.slice('files/'.length, -'.aplat'.length))
      if (file) return { code: 200, type: JSON_TYPE, body: file, more: { 'content-disposition': `attachment; filename="${what.slice('files/'.length)}"` } }
    }
    if (api && method === 'GET' && what) return json(await sharing.asking(what) as Sent<Awaited<ReturnType<Sharing['asking']>>> satisfies Answers['GET shared/id'])
    if (api && method === 'POST' && !what) return json(await sharing.take(await body()))
    if (api && method === 'POST') return json({ dashboard: await sharing.agree(what, Object(JSON.parse((await body()).toString()))) } satisfies Answers['POST shared/id'])
    return { code: 404, type: JSON_TYPE, body: '{"problem":"There is no such page."}' }
  } catch (error) {
    return { code: 400, type: JSON_TYPE, body: JSON.stringify({ problem: (error as Error).message }) }
  }
}

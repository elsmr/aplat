import type { Action, Offer } from '../../things/connection.ts'
import { ask, contentOf } from './web.ts'
import type { Door } from './web.ts'

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']
const INPUT = {
  type: 'object',
  properties: {
    method: { enum: METHODS, default: 'GET' },
    path: { type: 'string', description: 'Starts with a / and comes behind the address of the app.' },
    query: { type: 'object', description: 'What comes behind the ?, by name.' },
    body: { description: 'Is sent as JSON.' },
  },
  required: ['path'],
}

/** The address for a path that a page wants. It can never leave the address of the app, because the key goes along. */
export const addressIn = ({ url }: Pick<Door, 'url'>, path: unknown, query: unknown = {}) => {
  const base = new URL(url)
  const start = base.pathname.replace(/\/+$/, '')
  if (typeof path !== 'string' || !path.startsWith('/')) throw new Error('"path" must start with a /.')
  const address = new URL(base.origin + start + path)
  if (address.origin !== base.origin || !`${address.pathname}/`.startsWith(`${start}/`)) throw new Error('"path" may not leave the address of the app.')
  address.hash = ''
  for (const [name, value] of Object.entries(Object(query))) for (const one of [value].flat()) if (one !== null && one !== undefined) address.searchParams.append(name, String(one))
  return address
}

const methodOf = (input: unknown) => String(Object(input).method ?? 'GET').toUpperCase()

/** Which answer a path gets: the same one for every id in it. */
const sortOf = (input: unknown) => String(Object(input).path).split(/[?#]/)[0].split('/').map((part) => (/\d/.test(part) && !/^v\d+$/.test(part) ? '*' : part)).join('/')

/** What an app says about a mistake, when it does. */
const reasonIn = (content: unknown) => {
  const { message, error, detail } = Object(content)
  const reason = [message, error, detail, Object(error).message].find((one) => typeof one === 'string')
  return reason ? `: ${reason.slice(0, 200)}` : '.'
}

export const openApi = (door: Door, docs: string | null, signal?: AbortSignal): Offer => {
  const request: Action = {
    name: 'request', input: INPUT, changes: true,
    what: `Asks the API of this app, and answers with its JSON, or with a picture as the address for an img. Only GET changes nothing.${docs ? ` How the API works: ${docs}` : ''}`,
  }
  return {
    actions: async () => [{ ...request, effect: (input) => (methodOf(input) === 'GET' ? 'looks' : 'changes'), sort: sortOf }],
    call: async (_, input) => {
      const { path, query, body } = Object(input)
      const method = methodOf(input)
      if (!METHODS.includes(method)) throw new Error(`"method" must be one of: ${METHODS.join(', ')}.`)
      const answer = await ask(door, addressIn(door, path, query), { method, body: method === 'GET' ? undefined : body, headers: { accept: 'application/json, */*;q=0.5' }, signal })
      if (answer.status >= 300 && answer.status < 400) {
        await answer.body?.cancel()
        throw new Error('The app sends us to another address.')
      }
      const content = await contentOf(door, answer)
      if (!answer.ok) throw new Error(`The app answered ${answer.status}${reasonIn(content)}`)
      return content
    },
  }
}

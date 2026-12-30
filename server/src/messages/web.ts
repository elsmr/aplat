import { bytesOf, typeOf } from '../things/connection.ts'
import type { Sender } from '../things/connection.ts'

const MOST_FOR_ANSWER = 10_000
/** Our own server refuses what comes from another page. So nobody can use a message to ask it something in our name. */
const FROM_ELSEWHERE = { 'sec-fetch-site': 'cross-site' }

const load = async (address: string, options: RequestInit = {}) => {
  const answer = await fetch(address, { ...options, headers: { ...options.headers, ...FROM_ELSEWHERE }, redirect: 'error', signal: AbortSignal.timeout(MOST_FOR_ANSWER) })
    .catch(() => { throw new Error('There is no answer.') })
  if (answer.ok) return answer
  await answer.body?.cancel()
  throw new Error(`The answer was ${answer.status}.`)
}

/** Any app on the network. `answer` is the address that hears what was seen, null when nobody wants to know. */
export const webSender = (name: string, answer: string | null): Sender => ({
  name,
  picture: async (address) => {
    if (!/^https?:\/\//i.test(address)) throw new Error('The address must start with http:// or https://.')
    const answer = await load(address)
    return { type: typeOf(answer), bytes: await bytesOf(answer) }
  },
  seen: async ({ id, tag, title }, button) => {
    if (!answer) return
    const { body } = await load(answer, { method: 'POST', body: JSON.stringify({ id, tag, title, button }), headers: { 'content-type': 'application/json' } })
    await body?.cancel()
  },
})

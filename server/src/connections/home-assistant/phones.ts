import * as v from 'valibot'
import { eachOf, read } from '@elsmr/aplat-core'
import type { SignIn } from '../../things/connection.ts'
import type { Access } from './follow.ts'

const MOST_FOR_ANSWER = 10_000

const REGISTERED = v.object({ webhook_id: v.pipe(v.string(), v.minLength(1)) })
type Hooks = Readonly<Record<string, string>>
export type Phone = { id: string, name: string }
export type Phones = ReturnType<typeof openPhones>

export const phoneOf = ({ id, name }: SignIn['screens'][number]): Phone => ({ id: `screen-${id}`, name: /screen/i.test(name) ? name : `${name} screen` })

/**
 * Signs in to Home Assistant as a phone. For each one it makes a device there, that can have sensors and get messages.
 * Whoever has the ids that this gives can act as that phone, so they are secrets.
 */
export const openPhones = ({ url, token }: Access, { kept: before, keep }: Pick<SignIn, 'kept' | 'keep'>) => {
  const base = url.replace(/\/$/, '')
  const kept = Object(before)
  /** Those of another home would tell that home a secret. */
  let hooks: Hooks = kept.url === base ? eachOf(v.string(), kept.hooks) : {}
  /** A second one at the same time would make the first one worthless. */
  const signingIn = new Map<string, Promise<string>>()
  const become = (next: Hooks) => {
    hooks = next
    return keep({ url: base, hooks })
  }

  /** Follows no redirect, because the token would go along. */
  const load = async (path: string, body?: object) => {
    const answer = await fetch(base + path, {
      method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      redirect: 'error', signal: AbortSignal.timeout(MOST_FOR_ANSWER),
    }).catch(() => { throw new Error('Home Assistant does not answer.') })
    if (answer.ok) return answer
    await answer.body?.cancel()
    throw new Error(`Home Assistant answered ${answer.status}.`)
  }

  const register = async ({ id, name }: Phone) => {
    const answer = await load('/api/mobile_app/registrations', {
      device_id: id, app_id: 'screen_server', app_name: 'Screen server', app_version: '1', device_name: name, manufacturer: 'Screen server', model: 'Screen',
      os_name: 'Screen server', os_version: '1', supports_encryption: false, app_data: { push_websocket_channel: true },
    })
    const { webhook_id: hook } = read(REGISTERED, await answer.json(), 'Home Assistant gave no id.')
    await become({ ...hooks, [id]: hook })
    return hook
  }

  return {
    load,
    /** Its secret id. Signs in when there is none. */
    hookOf: async (phone: Phone) => {
      if (hooks[phone.id]) return hooks[phone.id]
      const asked = signingIn.get(phone.id) ?? register(phone).finally(() => signingIn.delete(phone.id))
      signingIn.set(phone.id, asked)
      return asked
    },
    /** The next `hookOf` signs in again. */
    forget: (id: string) => become(Object.fromEntries(Object.entries(hooks).filter(([one]) => one !== id))),
    say: async (id: string, type: string, data: unknown) => load(`/api/webhook/${hooks[id]}`, { type, data }),
  }
}

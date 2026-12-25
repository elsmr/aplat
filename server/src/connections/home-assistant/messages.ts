import type { Connection } from 'home-assistant-js-websocket'
import { bytesOf, typeOf } from '../../things/kinds.ts'
import type { Post, Sender } from '../../things/kinds.ts'
import { reasonOf } from './follow.ts'
import type { Access, KeepAsking } from './follow.ts'

/** After so many refusals the owner removed it, or signed in as someone else. Right after a start Home Assistant refuses it for a moment too. */
const REFUSALS = 3
const REFUSED = ['not_found', 'unauthorized']
const MOST_FOR_ANSWER = 10_000
const ALL = { id: 'all-screens', name: 'All screens', screens: undefined }

type Hooks = Readonly<Record<string, string>>
type Target = { id: string, name: string, screens: readonly string[] | undefined }

const cut = (value: unknown, most: number) => String(value ?? '').trim().slice(0, most)
const tagOf = (data: unknown) => cut(Object(data).tag, 100)

/** What an automation wrote. A strange or empty field must not stop the doorbell. */
const readPush = (push: unknown, screens: Target['screens']) => {
  const { title: given, message, data } = Object(push)
  const { level, at, camera, actions } = Object(data)
  const [title, text] = [cut(given, 100), cut(message, 500)]
  const isShort = !title && text.length > 0 && text.length <= 100
  return {
    title: title || (isShort ? text : 'Home Assistant'), text: isShort ? '' : text, level: level === 'now' ? 'now' : 'later',
    picture: cut(camera, 1000) || undefined, at: Number.isNaN(Date.parse(at)) ? undefined : String(at), tag: tagOf(data) || undefined, screens,
    buttons: (Array.isArray(actions) ? actions : []).map((one) => ({ id: cut(Object(one).action, 100), title: cut(Object(one).title, 30) }))
      .filter(({ id, title }) => id && title).slice(0, 2),
  }
}

/**
 * Signs in to Home Assistant as a phone for each screen, and one for all of them. Automations then send messages as to a phone.
 * Whoever has the ids that this gives can act as that phone, so they are secrets. Call the result for every new connection.
 */
export const takeMessages = ({ url, token }: Access, post: Post, say: (text: string) => void) => {
  const base = url.replace(/\/$/, '')
  const targets: readonly Target[] = [
    ...post.screens.map(({ id, name }) => ({ id: `screen-${id}`, name: /screen/i.test(name) ? name : `${name} screen`, screens: [id] })), ALL,
  ]
  const kept = Object(post.kept)
  /** Those of another home would tell that home a secret. */
  let hooks: Hooks = kept.url === base ? Object(kept.hooks) : {}
  const become = (next: Hooks) => {
    hooks = next
    return post.keep({ url: base, hooks })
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

  const register = async ({ id, name }: Target) => {
    const answer = await load('/api/mobile_app/registrations', {
      device_id: id, app_id: 'screen_server', app_name: 'Screen server', app_version: '1', device_name: name, manufacturer: 'Screen server', model: 'Screen',
      os_name: 'Screen server', os_version: '1', supports_encryption: false, app_data: { push_websocket_channel: true },
    })
    const { webhook_id: hook } = Object(await answer.json())
    if (typeof hook !== 'string' || !hook) throw new Error('Home Assistant gave no id.')
    await become({ ...hooks, [id]: hook })
    return hook
  }

  const senderFor = ({ id }: Target): Omit<Sender, 'name'> => ({
    phone: id,
    picture: async (camera) => {
      if (!/^camera\.[a-z0-9_]+$/.test(camera)) throw new Error('"camera" must be a camera of Home Assistant, like camera.door.')
      const answer = await load(`/api/camera_proxy/${camera}`)
      return { type: typeOf(answer), bytes: await bytesOf(answer) }
    },
    seen: async ({ tag }, button) => {
      const event_data = { action: button ?? 'SEEN', ...(tag !== null && { tag }) }
      const answer = await load(`/api/webhook/${hooks[id]}`, { type: 'fire_event', data: { event_type: 'mobile_app_notification_action', event_data } })
      await answer.body?.cancel()
    },
  })
  const hear = (target: Target) => (push: unknown) => {
    const { message, data } = Object(push)
    try {
      if (message === 'clear_notification') post.withdraw(tagOf(data), target.id)
      else post.send(readPush(push, target.screens), senderFor(target))
    } catch (error) {
      say(`A message was refused. ${reasonOf(error)}`)
    }
  }

  return (connection: Connection, keepAsking: KeepAsking) => {
    for (const target of targets) {
      let refusals = 0
      keepAsking(`messages for "${target.name}"`, async () => {
        const hook = hooks[target.id] ?? await register(target)
        try {
          return await connection.subscribeMessage(hear(target), { type: 'mobile_app/push_notification_channel', webhook_id: hook })
        } catch (error) {
          if (REFUSED.includes(Object(error).code) && ++refusals === REFUSALS) await become(Object.fromEntries(Object.entries(hooks).filter(([id]) => id !== target.id)))
          throw error
        }
      })
    }
  }
}

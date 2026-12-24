import { orderFor, viewOf } from './allowed.ts'
import type { Allowed, Order, View } from './allowed.ts'
import { nothingKnown } from './home-data.ts'
import { followHome } from './home.ts'
import type { Access } from './home.ts'

/** At most 5 changes a second for each thing. */
const BETWEEN_CHANGES = 200
/** What changes together goes to the pages together. */
const TOGETHER = 50

/** Calls `send` at once, and after a pause only with the newest of what came meanwhile. */
export const newestOnly = <T>(send: (key: string, value: T) => void, pause: number) => {
  const newest = new Map<string, { value: T } | null>()
  const go = (key: string, value: T) => {
    newest.set(key, null)
    send(key, value)
    setTimeout(() => {
      const next = newest.get(key)
      newest.delete(key)
      if (next) go(key, next.value)
    }, pause)
  }
  return (key: string, value: T) => { newest.has(key) ? newest.set(key, { value }) : go(key, value) }
}

export type Home = ReturnType<typeof openHome>

/** The one home for all pages: what they may see of it, and what they may change. */
export const openHome = ({ access, allowed, mayChange }: { access: Access, allowed: Allowed, mayChange: boolean }, say: (text: string) => void) => {
  const listeners = new Set<(view: View) => void>()
  let data = nothingKnown
  let view = viewOf(allowed, data)
  let soon: NodeJS.Timeout | undefined

  const tell = () => {
    soon = undefined
    const next = viewOf(allowed, data)
    if (JSON.stringify(next) === JSON.stringify(view)) return
    view = next
    for (const listener of listeners) listener(view)
  }
  const ids = [...new Set([...allowed.values()].map(({ id }) => id))]
  const { connection } = followHome(access, ids, (newest) => {
    data = newest
    soon ??= setTimeout(tell, TOGETHER)
  }, say)

  const send = newestOnly((name, order: Order) => {
    connection()?.sendMessagePromise({ type: 'call_service', ...order })
      .catch((error) => say(`${name} did not change: ${Object(error).message ?? Object(error).code ?? error}`))
  }, BETWEEN_CHANGES)

  return {
    now: () => view,
    listen: (listener: (view: View) => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    /** Returns the reason when it is refused. */
    act: (name: unknown, what: unknown, value: unknown): string | null => {
      try {
        const order = orderFor(allowed, name, what, value)
        if (!mayChange) return 'Changing things is switched off in the settings.'
        if (!connection()) return 'Home Assistant is away.'
        send(name as string, order)
        return null
      } catch (error) {
        return (error as Error).message
      }
    },
  }
}

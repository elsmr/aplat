import { setTimeout as wait } from 'node:timers/promises'
import { PICTURES, bytesOf, typeOf } from '../../things/kinds.ts'
import type { Kind, Source, Thing } from '../../things/kinds.ts'
import { OFFERS, SLOTS } from './actions.ts'
import { itemsOf, linesOf, mealsOf, recipeOf, rowsOf } from './translate.ts'
import type { Row } from './translate.ts'

const SECOND = 1000
const HOUR = 3600 * SECOND
/** Of everything together that one wish needs. Less than the 10 seconds that a page waits. */
const MOST_FOR_ANSWER = 8 * SECOND
const BETWEEN_GROCERIES = 15 * SECOND
/** For planned meals and shops, and for groceries while no page listens. */
const BETWEEN = 300 * SECOND
/** Norish allows 500 requests an hour. What pages do never takes from what keeps them up to date. */
const MOST_FOR_US = 300
const MOST_FOR_PAGES = 200
/** Today and the six days after it. */
const DAYS = 7

const IDS: ReadonlyMap<string, { kind: Kind, label: string }> = new Map([
  ['groceries', { kind: 'list', label: 'Groceries' }],
  ['meals', { kind: 'meals', label: 'Planned meals' }],
])

/** A key with a strange character would be shown in the error of `fetch`. */
export const accessOf = (secret: unknown) => {
  const { url, key } = Object(secret)
  if (typeof url === 'string' && /^https?:/.test(url) && URL.canParse(url) && typeof key === 'string' && /^[\x21-\x7e]+$/.test(key)) {
    const { origin, pathname } = new URL(url)
    return { base: `${origin}${pathname.replace(/\/+$/, '')}`, key }
  }
  throw new Error('The address and key must be in a file like { "url": "https://norish.example.com", "key": "..." }')
}

/** Throws when there were already so many in the last hour. */
const budget = (most: number) => {
  let spent: readonly number[] = []
  return () => {
    const now = performance.now()
    spent = spent.filter((moment) => now - moment < HOUR)
    if (spent.length >= most) throw new Error('Norish got too many requests in this hour.')
    spent = [...spent, now]
  }
}

const REASONS: ReadonlyMap<number, string> = new Map([
  [401, 'Norish does not accept the key.'], [404, 'Norish does not have this any more.'], [429, 'Norish wants fewer requests.'],
])

/** A day here, like 2026-12-25. */
const dayAfter = (days: number) => {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days).toLocaleDateString('sv')
}

type Request = { spend: () => void, signal: AbortSignal, change?: object, method?: 'PATCH' | 'POST' | 'DELETE' }
type Part = { thing: Thing, at: Date, isOld: boolean }

/** Groceries and planned meals, through the documented API of Norish. */
export const norish: Source<null> = {
  kind: 'norish',
  label: 'Norish',
  fields: [
    { name: 'url', label: 'Address', help: 'What you open in the browser for Norish, like https://norish.example.com.', type: 'address', isSecret: false },
    { name: 'key', label: 'API key', help: 'Make one in Norish, in the account settings under API keys.', type: 'text', isSecret: true },
  ],
  offers: OFFERS,
  read: ({ access }) => {
    if (typeof access !== 'string' || !access) throw new Error('it needs "access": the file with the address and key of Norish.')
    return null
  },
  kindOf: (id) => IDS.get(id)?.kind ?? null,
  list: async () => [...IDS].map(([id, one]) => ({ id, ...one })),
  open: (_, secret, first, news, say) => {
    const { base, key } = accessOf(secret)
    const closing = new AbortController()
    const [forUs, forPages] = [budget(MOST_FOR_US), budget(MOST_FOR_PAGES)]
    const following = new Set<string>()
    let wanted = first
    let parts: Readonly<Record<string, Part>> = {}
    let groceries: readonly Row[] = []
    let shops: { rows: readonly Row[], at: number } | null = null
    let ticks = 0
    let isListening = false
    let alarm = new AbortController()

    const request = (spend: () => void, change?: object): Request => ({ spend, change, signal: AbortSignal.any([closing.signal, AbortSignal.timeout(MOST_FOR_ANSWER)]) })

    /** Follows no redirect, because the key would go along. */
    const load = async (path: string, { spend, signal, change, method = 'PATCH' }: Request) => {
      spend()
      const answer = await fetch(base + path, {
        method: change || method === 'DELETE' ? method : 'GET', body: change && JSON.stringify(change), redirect: 'manual', signal,
        headers: { 'x-api-key': key, ...(change && { 'content-type': 'application/json' }) },
      }).catch(() => { throw new Error(signal.aborted ? 'Norish does not answer.' : 'There is no connection to Norish.') })
      if (!answer.ok) {
        await answer.body?.cancel()
        throw new Error(REASONS.get(answer.status) ?? `Norish answered ${answer.status}.`, { cause: { seconds: Number(answer.headers.get('retry-after')) } })
      }
      return { type: typeOf(answer), bytes: await bytesOf(answer) }
    }
    const api = async (path: string, how: Request): Promise<unknown> => {
      const { bytes } = await load(`/api/v1${path}`, how)
      try {
        return JSON.parse(bytes.toString())
      } catch {
        throw new Error('Norish sent something strange.')
      }
    }

    const tell = () => {
      if (closing.signal.aborted) return
      const all = Object.entries(parts).filter(([id]) => wanted.includes(id))
      news({
        isAway: all.every(([, { isOld }]) => isOld),
        at: all.map(([, { at }]) => at).toSorted((a, b) => b.getTime() - a.getTime())[0] ?? null,
        things: Object.fromEntries(all.map(([id, { thing, at, isOld }]) => [id, { ...thing, oldSince: isOld ? at.toISOString() : null }])),
      })
    }

    const common = { label: null, isThere: true, oldSince: null }
    const listNow = (): Thing => ({ kind: 'list', ...common, items: itemsOf(groceries, shops?.rows ?? []) })

    /** An answer that was on its way during a tick may be from before it, so that one does not count. */
    const readGroceries = async (how: Request) => {
      const before = ticks
      const newest = rowsOf(await api('/groceries', how))
      if (before === ticks) groceries = newest
      return newest
    }
    const readers: Readonly<Record<string, (how: Request) => Promise<Thing>>> = {
      groceries: async (how) => {
        const at = performance.now()
        if (!shops || at - shops.at >= BETWEEN) shops = { rows: rowsOf(await api('/stores', how)), at }
        await readGroceries(how)
        return listNow()
      },
      meals: async (how) => ({ kind: 'meals', ...common, meals: mealsOf(rowsOf(await api(`/planned-recipes?start=${dayAfter(0)}&end=${dayAfter(DAYS - 1)}&include=notes`, how))) }),
    }

    const keep = async (id: string) => {
      for (let failures = 0; !closing.signal.aborted && wanted.includes(id);) {
        let atLeast = 0
        try {
          const thing = await readers[id](request(forUs))
          parts = { ...parts, [id]: { thing, at: new Date(), isOld: false } }
          if (failures) say(`The ${id} are there again`)
          failures = 0
        } catch (error) {
          if (parts[id]) parts = { ...parts, [id]: { ...parts[id], isOld: true } }
          if (!failures && !closing.signal.aborted) say(`The ${id} are away: ${Object(error).message}`)
          failures++
          atLeast = Math.min(Object(Object(error).cause).seconds * SECOND || 0, HOUR)
        }
        tell()
        const usual = id === 'groceries' && isListening ? BETWEEN_GROCERIES : BETWEEN
        const pause = failures ? Math.max(Math.min(2 ** failures * 5 * SECOND, BETWEEN), atLeast) : usual
        await wait(pause, null, { signal: failures ? closing.signal : AbortSignal.any([closing.signal, alarm.signal]) }).catch(() => {})
      }
    }
    /** Reads everything again now, not at its next turn. */
    const wake = () => {
      alarm.abort()
      alarm = new AbortController()
    }
    const follow = () => {
      for (const id of wanted) {
        if (following.has(id)) continue
        following.add(id)
        keep(id).finally(() => following.delete(id))
      }
    }
    follow()

    /** Norish does nothing when the version is not the newest, and says that it was stale. */
    const tick = async (item: string, done: boolean) => {
      const how = request(forPages)
      const mark = async (rows: readonly Row[]) => {
        const row = rows.find(({ id }) => id === item)
        if (!row) throw new Error('This is not on the list any more.')
        return Object(await api(`/groceries/${encodeURIComponent(item)}/${done ? 'done' : 'undone'}`, { ...how, change: { version: row.version } }))
      }
      const first = await mark(groceries)
      const { stale, grocery } = first.stale ? await mark(await readGroceries(how)) : first
      if (stale) throw new Error('Someone else changed this at the same moment.')
      ticks++
      groceries = groceries.map((row) => (row.id === item ? { ...row, isDone: done, ...grocery } : row))
      if (parts.groceries) parts = { ...parts, groceries: { ...parts.groceries, thing: listNow() } }
      tell()
    }

    const ask = (path: string, body?: object) => api(path, { ...request(forPages, body), method: 'POST' })
    const answers: Readonly<Record<string, (input: Row) => Promise<unknown>>> = {
      get_planned_recipes: ({ from = dayAfter(0), to }) => {
        const end = to ?? new Date(Date.parse(`${from}T00:00:00Z`) + (DAYS - 1) * 24 * HOUR || 0).toISOString().slice(0, 10)
        return ask(`/planned-recipes?${new URLSearchParams({ start: String(from), end: String(end), include: 'notes' })}`)
      },
      get_recipe: async ({ id }) => {
        const recipe = Object(await ask(`/recipes/${encodeURIComponent(String(id))}`))
        return { ...recipe, recipeIngredients: linesOf(recipe.recipeIngredients, recipe), steps: linesOf(recipe.steps, recipe) }
      },
      search_recipes: ({ search, limit, cursor, tags, maxCookingTime }) => ask('/recipes/search', { search, limit, cursor, tags, maxCookingTime }),
      list_groceries: () => ask('/groceries'),
      list_stores: () => ask('/stores'),
      get_picture: async ({ path }) => {
        if (typeof path !== 'string' || !path.startsWith('/')) throw new Error('"path" must be a recipeImage or image of Norish.')
        const { type, bytes } = await load(path, request(forPages))
        if (!PICTURES.includes(type)) throw new Error('This is not a picture that a page can show.')
        return `data:${type};base64,${bytes.toString('base64')}`
      },
      set_grocery_done: async ({ id, done }) => {
        if (typeof id !== 'string' || typeof done !== 'boolean') throw new Error('Give the "id" of a grocery, and "done" as true or false.')
        await readGroceries(request(forPages))
        await tick(id, done)
        return null
      },
      add_grocery: async ({ name, amount = null, unit = null }) => {
        if (typeof name !== 'string' || !name.trim()) throw new Error('Give the "name" of what to add.')
        const added = await ask('/groceries', { name, amount, unit })
        wake()
        return added
      },
      plan_recipe: async ({ recipeId, date, slot = 'Dinner' }) => {
        if (typeof recipeId !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(String(date)) || !SLOTS.includes(slot)) throw new Error(`Give a "recipeId", a "date" like 2026-12-26 and as "slot" ${SLOTS.join(', ')}.`)
        const planned = await ask('/planned-recipes', { recipeId, date, slot })
        wake()
        return planned
      },
      unplan_recipe: async ({ id, version }) => {
        if (typeof id !== 'string' || !Number.isInteger(version)) throw new Error('Give the "id" and "version" of what is planned.')
        const { stale } = Object(await api(`/planned-recipes/${encodeURIComponent(id)}?version=${version}`, { ...request(forPages), method: 'DELETE' }))
        if (stale) throw new Error('Someone else changed this at the same moment.')
        wake()
        return null
      },
    }

    return {
      offer: { actions: async () => OFFERS, call: (action, input) => answers[action](Object(input)) },
      act: async (id, action, value) => {
        if (id !== 'groceries' || action !== 'tick') throw new Error(`Norish cannot do "${action}" with this.`)
        const { item, done } = Object(value)
        await tick(item, done)
      },
      ask: async (id, question, value) => {
        const thing = parts[id]?.thing
        if (thing?.kind !== 'meals' || question !== 'recipe') throw new Error(`Norish has no answer to "${question}".`)
        if (!thing.meals.some(({ recipe }) => recipe === value)) throw new Error('This recipe is not planned.')
        return recipeOf(await api(`/recipes/${encodeURIComponent(String(value))}`, request(forPages)))
      },
      picture: (id) => load(id, request(forPages)),
      listening: (is) => {
        isListening = is
        if (!is) return
        wake()
      },
      want: (next) => {
        wanted = next
        follow()
        if (wanted.some((id) => parts[id])) tell()
      },
      close: () => closing.abort(),
    }
  },
}

import { setTimeout as wait } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'
import * as v from 'valibot'
import { LOOSELY, maybe, read, readJson } from '@elsmr/aplat-core'
import { Old, PICTURES, bytesOf, typeOf } from '../../things/connection.ts'
import type { Kind, Thing } from '@elsmr/aplat-kit'
import type { Picture, Source } from '../../things/connection.ts'
import { OFFERS, SLOTS } from './actions.ts'
import { openAlbum } from './album.ts'
import { openKept } from './kept.ts'
import { STRANGE, itemsOf, linesOf, mealsOf, recipeOf, rowsOf } from './translate.ts'
import type { Row } from './translate.ts'

const SECOND = 1000
const HOUR = 3600 * SECOND
/** Of everything together that one wish needs. Less than the 10 seconds that a page waits. */
const MOST_FOR_ANSWER = 8 * SECOND
/** For planned meals and groceries. */
const BETWEEN = 600 * SECOND
/** For groceries, for as long as someone else is at them: one change is seldom alone. */
const WHILE_THEY_CHANGE = 30 * SECOND
const STAYS_BUSY = 300 * SECOND
/** Someone who looks at it gets what is true now, but does not make us ask more often than this. */
const WHILE_THEY_LOOK = 30 * SECOND
/** Several changes in a row are read once. */
const TOGETHER = 500
const LONGEST_PAUSE = 300 * SECOND
/** How old an answer can be for a page. A recipe is asked before that when a list has another version of it. */
const AGES = { planned: BETWEEN, groceries: BETWEEN, stores: HOUR, lists: HOUR / 2, recipe: 24 * HOUR, missing: HOUR }
/** When we read by ourselves. What a page got just now is as good. */
const JUST_NOW = 10 * SECOND
const MOST_KEPT = 300
/**
 * Norish allows 500 requests an hour. Each of these stops when all together made so many, so there is always something left for those
 * after it: for the text of recipes when there were many pictures, and for what a person does whatever was read.
 */
const UP_TO = { pictures: 300, reading: 360, us: 420, person: 500 }
/** Today and the six days after it. */
const DAYS = 7

const IDS: ReadonlyMap<string, { kind: Kind, label: string }> = new Map([
  ['groceries', { kind: 'list', label: 'Groceries' }],
  ['meals', { kind: 'meals', label: 'Planned meals' }],
])

/** The answers that are in one of these. */
const READ_HERE: Readonly<Record<string, string>> = { list_groceries: 'groceries', get_planned_recipes: 'meals' }

/** A key with a strange character would be shown in the error of `fetch`. */
const ACCESS = v.object({ url: v.pipe(v.string(), v.regex(/^https?:/), v.url()), key: v.pipe(v.string(), v.regex(/^[\x21-\x7e]+$/)) })
export const accessOf = (secret: unknown) => {
  const { url, key } = read(ACCESS, secret, 'The address and key must be in a file like { "url": "https://norish.example.com", "key": "..." }')
  const { origin, pathname } = new URL(url)
  return { base: `${origin}${pathname.replace(/\/+$/, '')}`, key }
}

/** What was asked in the last hour. `spend` throws when that is `most` already, and gives what takes it back. */
const openLedger = () => {
  let spent: readonly { at: number }[] = []
  return (most: number) => {
    const one = { at: performance.now() }
    spent = spent.filter(({ at }) => one.at - at < HOUR)
    if (spent.length >= most) throw new Error('Norish got too many requests in this hour.', { cause: { isOurs: true } })
    spent = [...spent, one]
    return () => { spent = spent.filter((other) => other !== one) }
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

/** What was changed, and whether somebody else had done that before. */
const CHANGED = v.pipe(LOOSELY, v.object({ stale: maybe(v.boolean()), grocery: v.optional(LOOSELY) }))
const FOUND = v.pipe(LOOSELY, v.object({ recipes: maybe(v.array(LOOSELY)) }))
const LINED = v.looseObject({ systemUsed: v.optional(v.unknown()), recipeIngredients: v.array(v.unknown()), steps: v.array(v.unknown()) })

/** For what is still of use when it is old. */
const lastOf = (error: unknown) => {
  if (error instanceof Old) return error.answer
  throw error
}

type Request = { most: number, signal: AbortSignal, change?: object, method?: 'PATCH' | 'POST' | 'DELETE' }
/** One can be old while Norish is there, when we asked too much. Then a person can still change it. */
type Part = { thing: Thing, at: Date, isOld: boolean, isAway: boolean }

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
  kinds: [...IDS.values()].map(({ kind }) => kind),
  kindOf: (id) => IDS.get(id)?.kind ?? null,
  list: async () => [...IDS].map(([id, one]) => ({ id, ...one })),
  open: (_, secret, first, news, say, { folder } = {}) => {
    const { base, key } = accessOf(secret)
    const closing = new AbortController()
    const spend = openLedger()
    const kept = openKept(MOST_KEPT)
    const album = folder ? openAlbum(folder) : null
    const missing = new Map<string, { problem: string, at: number }>()
    const following = new Set<string>()
    /** Those who follow an answer that is read here anyway, by the thing that it is in. */
    const watching = new Set<{ id: string, changed: () => void }>()
    let wanted = first
    let parts: Readonly<Record<string, Part>> = {}
    let busyUntil = 0
    /** When each was read last, also when that failed. */
    let readAt: Readonly<Record<string, number>> = {}
    let isListening = false
    let alarms: Readonly<Record<string, AbortController>> = Object.fromEntries([...IDS.keys()].map((id) => [id, new AbortController()]))

    const request = (most: number, change?: object): Request => ({ most, change, signal: AbortSignal.any([closing.signal, AbortSignal.timeout(MOST_FOR_ANSWER)]) })

    /** Follows no redirect, because the key would go along. */
    const load = async (path: string, { most, signal, change, method = 'PATCH' }: Request) => {
      const takeBack = spend(most)
      const answer = await fetch(base + path, {
        method: change || method === 'DELETE' ? method : 'GET', body: change && JSON.stringify(change), redirect: 'manual', signal,
        headers: { 'x-api-key': key, ...(change && { 'content-type': 'application/json' }) },
      }).catch(() => {
        if (signal.aborted) throw new Error('Norish does not answer.')
        takeBack()
        throw new Error('There is no connection to Norish.')
      })
      if (!answer.ok) {
        await answer.body?.cancel()
        throw new Error(REASONS.get(answer.status) ?? `Norish answered ${answer.status}.`, { cause: { status: answer.status, seconds: Number(answer.headers.get('retry-after')) } })
      }
      return { type: typeOf(answer), bytes: await bytesOf(answer) }
    }
    const api = async (path: string, how: Request): Promise<unknown> => {
      const { bytes } = await load(`/api/v1${path}`, how)
      return readJson(v.unknown(), bytes.toString(), STRANGE)
    }

    const tell = () => {
      if (closing.signal.aborted) return
      const all = Object.entries(parts).filter(([id]) => wanted.includes(id))
      news({
        isAway: all.every(([, { isAway }]) => isAway),
        at: all.map(([, { at }]) => at).toSorted((a, b) => b.getTime() - a.getTime())[0] ?? null,
        things: Object.fromEntries(all.map(([id, { thing, at, isOld }]) => [id, { ...thing, oldSince: isOld ? at.toISOString() : null }])),
      })
    }

    const changed = (id: string) => { for (const one of watching) if (one.id === id) one.changed() }

    /** The same for everybody who asks it, while it is not older than `age`. */
    const fetched = (path: string, age: number, most: number, { body, make = (answer) => answer }: { body?: object, make?: (answer: unknown) => unknown } = {}) =>
      kept.get(`${path}${body ? JSON.stringify(body) : ''}`, age, async () => make(await api(path, { ...request(most, body), method: 'POST' })))
    const readPlanned = (start: string, end: string, age: number, most: number) => fetched(`/planned-recipes?${new URLSearchParams({ start, end, include: 'notes' })}`, age, most)
    const pathOf = (recipe: unknown) => `/recipes/${encodeURIComponent(String(recipe))}`
    const readRecipe = (id: unknown) => fetched(pathOf(id), AGES.recipe, UP_TO.reading, {
      make: (answer) => { const recipe = read(LINED, answer, STRANGE); return { ...recipe, recipeIngredients: linesOf(recipe.recipeIngredients, recipe), steps: linesOf(recipe.steps, recipe) } },
    })
    /** A list says the version of each recipe, so those that are another one now are asked again. */
    const forgetOlder = (list: unknown) => {
      for (const { id, version, updatedAt } of read(FOUND, list, STRANGE).recipes ?? []) {
        const last = kept.last(pathOf(id))
        const known = read(LOOSELY, last)
        if (last && (known.version !== version || known.updatedAt !== updatedAt)) kept.forget(pathOf(id))
      }
      return list
    }
    const readPicture = async (path: string): Promise<Picture> => {
      const known = await album?.get(base + path).catch(() => null)
      if (known) return known
      const gone = missing.get(path)
      if (gone && Date.now() - gone.at < AGES.missing) throw new Error(gone.problem)
      const picture = await load(path, request(UP_TO.pictures)).catch((error) => {
        if (error.cause?.status === 404) missing.set(path, { problem: error.message, at: Date.now() })
        throw error
      })
      await album?.keep(base + path, picture).catch(({ message }) => say(`A picture is not kept: ${message}`))
      return picture
    }

    const common = { label: null, isThere: true, oldSince: null }
    const listNow = (): Thing => ({ kind: 'list', ...common, items: itemsOf(rowsOf(kept.last('/groceries')), rowsOf(kept.last('/stores'))) })
    const readers: Readonly<Record<string, () => Promise<Thing>>> = {
      groceries: async () => {
        await fetched('/stores', AGES.stores, UP_TO.us).catch(lastOf)
        await fetched('/groceries', JUST_NOW, UP_TO.us)
        return listNow()
      },
      meals: async () => ({ kind: 'meals', ...common, meals: mealsOf(rowsOf(await readPlanned(dayAfter(0), dayAfter(DAYS - 1), JUST_NOW, UP_TO.us))) }),
    }

    const keep = async (id: string) => {
      for (let failures = 0; !closing.signal.aborted && wanted.includes(id);) {
        let atLeast = 0
        readAt = { ...readAt, [id]: Date.now() }
        try {
          const thing = await readers[id]()
          if (id === 'groceries' && failures === 0 && parts[id] && !isDeepStrictEqual(parts[id].thing, thing)) busyUntil = Date.now() + STAYS_BUSY
          parts = { ...parts, [id]: { thing, at: new Date(), isOld: false, isAway: false } }
          if (failures) say(`The ${id} are there again`)
          failures = 0
          changed(id)
        } catch (error) {
          const { isOurs = false, seconds } = Object(Object(error).cause)
          if (parts[id]) parts = { ...parts, [id]: { ...parts[id], isOld: true, isAway: !isOurs } }
          if (!failures && !closing.signal.aborted) say(`The ${id} are offline: ${Object(error).message}`)
          failures++
          atLeast = Math.min(seconds * SECOND || 0, HOUR)
        }
        tell()
        const usual = id === 'groceries' && isListening && Date.now() < busyUntil ? WHILE_THEY_CHANGE : BETWEEN
        const pause = failures ? Math.max(Math.min(2 ** failures * 5 * SECOND, LONGEST_PAUSE), atLeast) : usual
        await wait(pause, null, { signal: atLeast ? closing.signal : AbortSignal.any([closing.signal, alarms[id].signal]) }).catch(() => {})
      }
    }
    /** Reads it again now, not at its next turn. */
    const wake = (id: string) => {
      const { [id]: alarm } = alarms
      alarms = { ...alarms, [id]: new AbortController() }
      alarm.abort()
    }
    /** Too soon after the last time it is read as soon as it may, because something can have changed since. */
    const lookAt = (id: string) => {
      const { [id]: before = 0 } = readAt
      const left = before + WHILE_THEY_LOOK - Date.now()
      if (left <= 0) wake(id)
      else wait(left, null, { signal: closing.signal }).then(() => { if (readAt[id] === before) wake(id) }, () => {})
    }
    /** What a page changed is asked again, and nothing else. */
    const renew = (id: string, path: string) => {
      kept.forget(path)
      wait(TOGETHER, null, { signal: closing.signal }).then(() => wake(id), () => {})
    }
    const follow = () => {
      for (const id of wanted) {
        if (following.has(id)) continue
        following.add(id)
        void keep(id).finally(() => following.delete(id))
      }
    }
    follow()

    /** Norish does nothing when the version is not the newest, and says that it was stale. */
    const tick = async (item: string, done: boolean) => {
      const how = request(UP_TO.person)
      const readGroceries = async () => rowsOf(await fetched('/groceries', Infinity, UP_TO.person))
      const mark = async (rows: readonly Row[]) => {
        const row = rows.find(({ id }) => id === item)
        if (!row) throw new Error('This is not on the list any more.')
        return read(CHANGED, await api(`/groceries/${encodeURIComponent(item)}/${done ? 'done' : 'undone'}`, { ...how, change: { version: row.version } }))
      }
      const again = () => { kept.forget('/groceries'); return readGroceries() }
      const first = await mark(await readGroceries())
      const { stale, grocery } = first.stale ? await mark(await again()) : first
      if (stale) throw new Error('Someone else changed this at the same moment.')
      kept.change('/groceries', (all) => rowsOf(all).map((row) => (row.id === item ? { ...row, isDone: done, ...grocery } : row)))
      if (parts.groceries) parts = { ...parts, groceries: { ...parts.groceries, thing: listNow() } }
      changed('groceries')
      tell()
    }

    const change = (path: string, body?: object) => api(path, { ...request(UP_TO.person, body), method: body ? 'POST' : 'DELETE' })
    const answers: Readonly<Record<string, (input: Row) => Promise<unknown>>> = {
      get_planned_recipes: ({ from = dayAfter(0), to }) => {
        const end = to ?? new Date(Date.parse(`${from}T00:00:00Z`) + (DAYS - 1) * 24 * HOUR || 0).toISOString().slice(0, 10)
        return readPlanned(String(from), String(end), AGES.planned, UP_TO.reading)
      },
      get_recipe: ({ id }) => readRecipe(id),
      search_recipes: ({ search, limit, cursor, tags, maxCookingTime }) =>
        fetched('/recipes/search', AGES.lists, UP_TO.reading, { body: { search, limit, cursor, tags, maxCookingTime }, make: forgetOlder }),
      list_groceries: () => fetched('/groceries', AGES.groceries, UP_TO.reading),
      list_stores: () => fetched('/stores', AGES.stores, UP_TO.reading),
      get_picture: async ({ path }) => {
        if (typeof path !== 'string' || !path.startsWith('/')) throw new Error('"path" must be a recipeImage or image of Norish.')
        const { type, bytes } = await readPicture(path)
        if (!PICTURES.includes(type)) throw new Error('This is not a picture that a page can show.')
        return `data:${type};base64,${bytes.toString('base64')}`
      },
      set_grocery_done: async ({ id, done }) => {
        if (typeof id !== 'string' || typeof done !== 'boolean') throw new Error('Give the "id" of a grocery, and "done" as true or false.')
        await tick(id, done)
        return null
      },
      add_grocery: async ({ name, amount = null, unit = null }) => {
        if (typeof name !== 'string' || !name.trim()) throw new Error('Give the "name" of what to add.')
        const added = await change('/groceries', { name, amount, unit })
        renew('groceries', '/groceries')
        return added
      },
      plan_recipe: async ({ recipeId, date, slot = 'Dinner' }) => {
        if (typeof recipeId !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(String(date)) || !SLOTS.includes(slot)) throw new Error(`Give a "recipeId", a "date" like 2026-12-26 and as "slot" ${SLOTS.join(', ')}.`)
        const planned = await change('/planned-recipes', { recipeId, date, slot })
        renew('meals', '/planned-recipes')
        return planned
      },
      unplan_recipe: async ({ id, version }) => {
        if (typeof id !== 'string' || !Number.isInteger(version)) throw new Error('Give the "id" and "version" of what is planned.')
        const { stale } = read(CHANGED, await change(`/planned-recipes/${encodeURIComponent(id)}?version=${version}`))
        if (stale) throw new Error('Someone else changed this at the same moment.')
        renew('meals', '/planned-recipes')
        return null
      },
    }

    return {
      offer: {
        actions: async () => OFFERS,
        call: (action, input) => answers[action](Object(input)),
        watch: (action, changed) => {
          const id = READ_HERE[action]
          if (!wanted.includes(id)) return null
          const one = { id, changed }
          watching.add(one)
          return () => { watching.delete(one) }
        },
      },
      act: async (id, action, value) => {
        if (id !== 'groceries' || action !== 'tick') throw new Error(`Norish cannot do "${action}" with this.`)
        const { item, done } = Object(value)
        await tick(item, done)
      },
      ask: async (id, question, value) => {
        const thing = parts[id]?.thing
        if (thing?.kind !== 'meals' || question !== 'recipe') throw new Error(`Norish has no answer to "${question}".`)
        if (!thing.meals.some(({ recipe }) => recipe === value)) throw new Error('This recipe is not planned.')
        return recipeOf(await readRecipe(value).catch(lastOf))
      },
      picture: readPicture,
      fresh: lookAt,
      listening: (is) => {
        isListening = is
        if (is) IDS.keys().forEach(wake)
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

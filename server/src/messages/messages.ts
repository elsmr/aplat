/** A message for whoever is near a screen, whatever sent it. */
import { SOUNDS } from '../things/kinds.ts'
import type { Sound } from '../things/kinds.ts'

const SECOND = 1000
/** A message that wants the whole screen and is older than this only becomes a line. */
const FRESH = 60 * SECOND
/** How long a message covers a screen when nobody touches it. */
export const STAYS = 60 * SECOND
const DAY = 24 * 3600 * SECOND
const MOST_OPEN = 20
const MOST_IN_A_MINUTE = 10
const MOST_BUTTONS = 2
/** What a dashboard can do with the messages of its screen. Opening one belongs to `read`. */
export const MAIL: readonly string[] = ['read', 'seen']

export type Button = { id: string, title: string }
/** What a sender gives, checked. `picture` is an address that only its sender loads. Without a `tag` it replaces nothing. `at` is in milliseconds. */
export type Draft = {
  title: string, text: string, picture: string | null, level: 'now' | 'later', at: number
  buttons: readonly Button[], tag: string | null, sound: Sound | null, screens: readonly string[]
}
/** `covers` has until when it covers which screen. On its other screens, and after that, it is a line. */
export type Message = Omit<Draft, 'level' | 'sound'> & { id: string, from: string, covers: Readonly<Record<string, number>> }
type Open = readonly Message[]
/** What a page gets. `hasMore` when opening it shows a picture or buttons. */
export type Line = { id: string, title: string, text: string, at: string, hasMore: boolean }

const need = (ok: unknown, problem: string) => {
  if (!ok) throw new Error(problem)
}
const isText = (value: unknown, least: number, most: number): value is string => typeof value === 'string' && value.trim().length >= least && value.length <= most
const FIELDS = ['title', 'text', 'picture', 'level', 'at', 'buttons', 'tag', 'sound', 'screens']

/** Errors say what to correct. `known` are the ids of all screens. */
export const readDraft = (input: unknown, known: readonly string[], now: number): Draft => {
  need(typeof input === 'object' && input !== null && !Array.isArray(input), 'A message must look like { "title": "Washing is done" }.')
  const { title, text = '', picture = null, level = 'later', at = new Date(now).toISOString(), buttons = [], tag = null, sound = null, screens = known, ...more } = input as Record<string, unknown>
  need(!Object.keys(more).length, `A message only has these fields: ${FIELDS.join(', ')}.`)
  need(isText(title, 1, 100), '"title" must be a text of at most 100 letters.')
  need(isText(text, 0, 500), '"text" must be a text of at most 500 letters.')
  need(picture === null || isText(picture, 1, 1000), '"picture" must be an address of at most 1000 letters.')
  need(level === 'now' || level === 'later', '"level" must be now or later.')
  const moment = typeof at === 'string' ? Date.parse(at) : NaN
  need(Number.isFinite(moment), '"at" must be a moment, like 2026-12-25T18:00:00Z.')
  need(now - moment < DAY, 'This message is older than a day.')
  need(Array.isArray(buttons) && buttons.length <= MOST_BUTTONS && buttons.every((one) => isText(Object(one).id, 1, 100) && isText(Object(one).title, 1, 30)),
    `"buttons" must be a list of at most ${MOST_BUTTONS}, each with an "id" and a "title" of at most 30 letters.`)
  need(tag === null || isText(tag, 1, 100), '"tag" must be a text of at most 100 letters.')
  need(sound === null || SOUNDS.includes(sound as Sound), `"sound" must be one of: ${SOUNDS.join(', ')}.`)
  need(Array.isArray(screens) && (screens.length || screens === known) && screens.every((id) => known.includes(id)), `"screens" must be a list with some of: ${known.join(', ')}.`)
  return {
    title, text, picture, level, tag, sound, at: Math.min(moment, now), screens: [...new Set(screens as string[])],
    buttons: (buttons as Button[]).map(({ id, title }) => ({ id, title })),
  } as Draft
}

/** The moments at which a sender sent something, with this one. Null when it is too much. */
export const count = (moments: readonly number[], now: number) => {
  const recent = moments.filter((moment) => now - moment < 60 * SECOND)
  return recent.length < MOST_IN_A_MINUTE ? [...recent, now] : null
}

/** A newer one takes the place of the one with the same tag from the same sender. `stays` is how long it covers a screen. */
export const add = (open: Open, { level, sound: _, ...draft }: Draft, { id, from, now, stays }: { id: string, from: string, now: number, stays: (screen: string) => number }): Open => {
  const covers = level === 'now' && isFresh(draft, now) ? Object.fromEntries(draft.screens.map((screen) => [screen, now + stays(screen)])) : {}
  const others = draft.tag === null ? open : withdraw(open, from, draft.tag)
  return [...others, { ...draft, id, from, covers }].slice(-MOST_OPEN)
}
export const withdraw = (open: Open, from: string, tag: string): Open => open.filter((one) => one.from !== from || one.tag !== tag)
export const remove = (open: Open, id: string): Open => open.filter((one) => one.id !== id)
/** Someone wants to see this one large again. */
export const cover = (open: Open, id: string, screen: string, until: number): Open =>
  open.map((one) => (one.id === id && one.screens.includes(screen) ? { ...one, covers: { ...one.covers, [screen]: until } } : one))
export const withoutOld = (open: Open, now: number): Open => open.filter(({ at }) => now - at < DAY)

/** One that arrives late is not worth waking someone for. */
export const isFresh = ({ at }: Pick<Draft, 'at'>, now: number) => now - at <= FRESH

const isCovering = ({ covers }: Message, screen: string, now: number) => covers[screen] > now

/** The one that covers this screen now: the last that was sent or opened. */
export const covering = (open: Open, screen: string, now: number) =>
  open.filter((one) => isCovering(one, screen, now)).reduce<Message | null>((last, one) => (last && last.covers[screen] > one.covers[screen] ? last : one), null)

/** The others for this screen, the newest first. */
export const linesOf = (open: Open, screen: string, now: number): Line[] =>
  open.filter((one) => one.screens.includes(screen) && !isCovering(one, screen, now)).toSorted((a, b) => b.at - a.at)
    .map(({ id, title, text, at, picture, buttons }) => ({ id, title, text, at: new Date(at).toISOString(), hasMore: picture !== null || buttons.length > 0 }))

/** The next moment at which something changes by itself, or null. */
export const nextMoment = (open: Open, now: number) => {
  const moments = open.flatMap(({ at, covers }) => [at + DAY, ...Object.values(covers)]).filter((moment) => moment > now)
  return moments.length ? Math.min(...moments) : null
}

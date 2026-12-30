import type { Picked } from '../dashboards/dashboard.ts'
import type { Listed } from '../actions/actions.ts'
import type { Dashboard } from '../dashboards/dashboard.ts'
import { ACTIONS } from '@elsmr/aplat-kit'
import type { Kind } from '@elsmr/aplat-kit'
import type { Need } from '../things/connection.ts'

/** What a dashboard can do in one app. In our words and those of the app that is connected here, never in those of its maker. */
export type AppWords = { app: string, isKnown: boolean, isConnected: boolean, reads: readonly string[], changes: readonly string[] }

/** What the short text of an action does not make clear enough to someone who says yes. */
const PLAIN: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  ha: {
    states: 'How everything in your home is now, also who is there and which doors are open',
    history: 'How everything in your home was before',
    calendar: 'What is in all your calendars',
    ask_service: 'What is on your lists, and all else that Home Assistant answers',
    call_service: 'Lamps, switches, heating, blinds and garage doors, music, lists, messages to phones and the like, at any time. Never locks or alarms, and no scene, script, automation or button unless it is named here',
  },
}
const LONGEST = 160
const short = (text: string) => {
  const [first] = text.split(/(?<=[.:])\s/)
  return first.replace(/[.:]$/, '').slice(0, LONGEST)
}
const wordsOf = (uses: Dashboard['uses'], all: readonly Listed[]): AppWords[] => Object.entries(uses).map(([id, names]) => {
  const app = all.find((one) => one.id === id)
  const each = names.map((name) => {
    const action = app?.actions.find((one) => one.name === name)
    if (name === 'request' && (action || !app?.actions.length)) return { reads: ['Everything that this app has'], changes: ['Everything that this app lets others change'] }
    if (!action) return { reads: [], changes: [`"${name}", and nobody here knows what that does`] }
    const plain = Object.hasOwn(PLAIN, id) ? PLAIN[id] : app?.actions.some((one) => one.name === 'call_service') ? PLAIN.ha : {}
    const text = Object.hasOwn(plain, name) ? plain[name] : short(action.what)
    return action.changes ? { reads: [], changes: [text] } : { reads: [text], changes: [] }
  })
  return { app: app?.name ?? `"${id}"`, isKnown: app !== undefined, isConnected: app?.isConnected ?? false, reads: each.flatMap(({ reads }) => reads), changes: each.flatMap(({ changes }) => changes) }
})

/** A right can also be a question, like that for a recipe. */
const changes = ({ kind, can }: Need) => can.some((what) => Object.hasOwn(ACTIONS[kind], what))
const KINDS: Readonly<Record<string, string>> = { light: 'lights', cover: 'blinds', climate: 'heating', fan: 'ventilation', media: 'music and TV', sensor: 'sensors', weather: 'the weather', calendar: 'calendars', scene: 'scenes', list: 'lists', meals: 'meals' }
/** Everything of one kind, with how much that is in this home now. */
const everyOf = (kind: string, needs: readonly Need[], count?: Count) => {
  const now = count === undefined ? 'What' : count === null ? 'How many that are cannot be seen now, and what' : `Now that is ${count[kind as Kind] ?? 'nothing'}, and what`
  return `Gets all ${KINDS[kind] ?? kind} of your home at once${needs.some(changes) ? ', and can change them at any time' : ''}. ${now} comes later is in it too.`
}
export type Count = Readonly<Partial<Record<Kind, number>>> | null

/** Everything someone has to know before they say yes. `count` is how many things of each kind this home has, null when nobody can say, left out when it is for another home. `isGiven` when things and messages were allowed before. */
export const say = ({ uses, needs, messages }: Pick<Dashboard, 'uses' | 'needs' | 'messages'>, all: readonly Listed[], starts: Readonly<Record<string, readonly Picked[]>> = {}, count?: Count, isGiven = false): string[] => {
  const apps = wordsOf(uses, all)
  const kinds = Object.groupBy(Object.values(needs).filter(({ many }) => !many), ({ kind }) => kind)
  const every = Object.entries(Object.groupBy(Object.values(needs).filter(({ many }) => many), ({ kind }) => kind))
  const things = Object.entries(kinds).map(([kind, some = []]) => `${KINDS[kind] ?? kind}${some.some(changes) ? ' (and change them)' : ''}`)
  const reads = apps.some((one) => one.reads.length)
  const canSend = apps.filter(({ isKnown, changes }) => isKnown && changes.length).map(({ app }) => app)
  return [
    ...apps.flatMap(({ app, isKnown, isConnected, reads, changes }) => [...(isKnown ? [] : [`Uses ${app}, an app that this Aplat does not know. That part shows nothing. If you ever connect it, you are asked again.`]), ...(!isKnown ? [] : [
      ...reads.map((one) => `Reads in ${app}: ${one}.`), ...changes.map((one) => `Can change in ${app}: ${one}.`),
      ...(isConnected ? [] : [`${app} is not connected here, so that part stays empty. Your yes also counts for when you connect it. If you have another app for the same, ask your agent to change the page to it.`]),
    ])]),
    ...Object.values(starts).flat().map(({ id, name }) => `Can start ${id}, chosen as ${JSON.stringify(name)}. It does all that your home put in it.`),
    ...every.map(([kind, some = []]) => everyOf(kind, some, count)),
    ...(things.length ? [isGiven ? `Can use what you gave this page of: ${things.join(', ')}.` : `Wants to show: ${things.join(', ')}. You choose later which ones, one by one.`] : []),
    ...(messages.length ? [isGiven ? 'Can do with the messages of its screen what you allowed.' : 'Wants to read or close the messages of its screen. You are asked for that later.'] : []),
    ...(reads && canSend.length ? [`It cannot reach the internet by itself. But what it reads it can pass on to where it may change something: ${canSend.join(', ')}.`] : []),
    ...(canSend.length || Object.keys(starts).length || Object.values(needs).some(changes) ? [] : [apps.length || things.length || every.length ? 'It changes nothing.' : 'It asks nothing of your home and changes nothing.']),
  ]
}

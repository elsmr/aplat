import { panels } from '../../server/src/panels/panel.ts'
import type { Panel } from '../../server/src/panels/panel.ts'

export type Screen = {
  id: string, name: string, model: string, dashboard: string | null
  isOnline: boolean, lastSeen: string | null, lastStatus: { wifi: number } | null, volts: number | null
}
export type Need = { name: string, kind: string, can: string[], optional: boolean, thing: string | null, problem: string | null, suggestion: string | null }
export type Dashboard = { id: string, name: string, version: string | null, needs: Need[], messages: { can: string[], problem: string | null }, problem: string | null }
export type Version = { version: string, at: string, text: string }
export type Field = { name: string, label: string, help: string, type: 'text' | 'number' | 'address', isSecret: boolean }
export type Source = { kind: string, label: string, fields: readonly Field[] }
export type Connection = {
  name: string, kind: string, state: 'works' | 'away' | 'starting' | 'unused', awaySince: string | null, problem: string | null
  fields: Record<string, string | number | null>, things: string[], usedBy: string[]
}
export type Offer = { id: string, kind: string, label: string, possible: string[] }
export type Thing = Offer & { name: string, from: string, can: string[], usedBy: string[] }
/** How a screen is doing. `advice` says what to do, and is null when there is nothing to do. `look` is the dashboard that needs it. */
export type Standing = { tone: 'neutral' | 'success' | 'warning' | 'danger', label: string, advice: string | null, look?: string }

const MODELS: Record<string, string> = { 'reterminal-e1003': 'reTerminal E1003', trmnl: 'TRMNL', 'kindle-paperwhite-3': 'Kindle Paperwhite 3' }
const KINDS: Record<string, string> = { light: 'light', cover: 'blinds', climate: 'heating', media: 'music or TV', sensor: 'measurement', weather: 'weather', calendar: 'calendar', scene: 'scene', list: 'list', meals: 'meals' }
const MANY: Record<string, string> = { light: 'lights', media: 'music and TV', sensor: 'measurements', calendar: 'calendars', scene: 'scenes', list: 'lists' }
const RIGHTS: Record<string, string> = { switch: 'switch on and off', dim: 'dim', start: 'start', tick: 'tick off', recipe: 'show recipes', read: 'read', seen: 'close' }
const ABOUT: Record<string, string> = { 'home-assistant': 'Lamps, blinds, heating, music and what your home measures.', 'open-meteo': 'The weather where you live. You need no account.', norish: 'Your groceries and the meals you planned.' }
/** In volts, for the battery of a TRMNL. */
const LOW = 3.5
const MILLIMETRES = 25.4

export const modelOf = ({ model }: Screen) => MODELS[model] ?? model
export const panelOf = ({ model }: Screen): Panel | undefined => (panels as Record<string, Panel>)[model]
/** A live screen always listens. The others wake now and then and fetch a picture. */
export const isLive = (screen: Screen) => panelOf(screen)?.listens === 'always'
export const isPretend = ({ id }: Screen) => id === 'pretend'
export const millimetres = (screen: Screen, pixels: number) => pixels / (panelOf(screen)?.dpi ?? 200) * MILLIMETRES

export const capital = (text: string) => text.replace(/^./, (first) => first.toUpperCase())
/** "kitchen.ceiling" becomes "Kitchen ceiling". */
export const nameOf = ({ name }: { name: string }) => capital(name.replace(/[.-]/g, ' '))
export const wordFor = (kind: string) => KINDS[kind] ?? kind
export const manyOf = (kind: string) => MANY[kind] ?? wordFor(kind)

export const when = (at: string | number, now = new Date()) => {
  const isToday = new Date(at).toDateString() === now.toDateString()
  return new Date(at).toLocaleString('en-GB', isToday ? { timeStyle: 'short' } : { dateStyle: 'medium', timeStyle: 'short' })
}

export const wifiOf = (dbm: number) => (dbm >= -60 ? 'Strong' : dbm >= -72 ? 'Good' : 'Weak. Move it closer to your Wi-Fi if it reacts slowly.')
export const batteryOf = (volts: number) => `${volts < LOW ? 'Low' : 'Good'} (${volts.toFixed(1)} V)`

const waitingIn = ({ needs, messages }: Dashboard) => [...needs, messages].filter(({ problem }) => problem).length

/** `dashboards` is undefined while they are not known. */
export const standingOf = (screen: Screen, dashboards: readonly Dashboard[] | undefined): Standing => {
  const { isOnline, lastSeen, volts } = screen
  if (!isOnline && isPretend(screen)) return { tone: 'neutral', label: 'Not open', advice: null }
  if (!isOnline && !isLive(screen) && !lastSeen) return { tone: 'neutral', label: 'Not seen yet', advice: 'It only wakes now and then. If this stays, check its power and Wi-Fi.' }
  if (!isOnline) return {
    tone: 'danger',
    label: lastSeen ? `Away since ${when(lastSeen)}` : 'Away',
    advice: `Check that it has ${isLive(screen) ? 'power' : 'a full battery'} and Wi-Fi. It comes back by itself.`,
  }
  const dashboard = dashboards?.find(({ id }) => id === screen.dashboard)
  if (screen.dashboard && dashboards && (!dashboard || dashboard.problem)) return { tone: 'warning', label: 'Dashboard does not work', advice: 'Choose another dashboard, or go back to an older version of this one.', look: dashboard?.id }
  if (volts !== null && volts < LOW) return { tone: 'warning', label: 'Battery low', advice: 'Charge it soon.' }
  const waiting = dashboard ? waitingIn(dashboard) : 0
  if (waiting) return { tone: 'warning', label: 'Waits for you', advice: `${dashboard!.name} still needs ${waiting} ${waiting === 1 ? 'thing' : 'things'} from you.`, look: dashboard!.id }
  return { tone: 'success', label: 'On', advice: null }
}

const RANK = { danger: 0, warning: 1, neutral: 2, success: 2 }
/** Those that need someone come first. The rest stays in its order. */
export const inOrder = (screens: readonly Screen[], dashboards: readonly Dashboard[] | undefined) => {
  const rank = (screen: Screen) => RANK[standingOf(screen, dashboards).tone]
  return screens.toSorted((one, other) => rank(one) - rank(other))
}

const sentence = new Intl.ListFormat('en-GB')
export const listOf = (words: readonly string[]) => sentence.format(words)
export const shownOn = (dashboard: string, screens: readonly Screen[]) => {
  const names = screens.filter((screen) => screen.dashboard === dashboard).map(({ name }) => name)
  return names.length ? `Shown on ${listOf(names)}` : 'Not shown now'
}
/** Undefined when all is well. */
export const statusOf = (dashboard: Dashboard) => {
  const waiting = waitingIn(dashboard)
  return dashboard.problem ? { tone: 'danger' as const, label: 'Does not work' } : waiting ? { tone: 'warning' as const, label: `${waiting} ${waiting === 1 ? 'waits' : 'wait'} for you` } : undefined
}

export const aboutOf = ({ kind }: Source) => ABOUT[kind]
export const rightOf = (right: string) => RIGHTS[right] ?? right
export const rightsOf = (can: readonly string[]) => listOf(can.map(rightOf))
/** Showing a recipe changes nothing at home, dimming a lamp does. */
export const isChange = (right: string) => right !== 'recipe'

const LONGEST = 30
/** What someone typed as the server wants it: "Küche, links" becomes "kuche-links". Empty when nothing is left of it. */
export const toName = (text: string) => {
  const name = text.toLowerCase().replaceAll('ß', 'ss').normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return name.length > LONGEST ? name.slice(0, LONGEST + 1).replace(/-[^-]*$/, '').slice(0, LONGEST) : name
}
export const freeName = (name: string, taken: readonly string[], count = 1): string => {
  const one = count === 1 ? name : `${name}-${count}`
  return taken.includes(one) ? freeName(name, taken, count + 1) : one
}
/** A short name for each of them, that no other thing has. */
export const namesFor = (offers: readonly Offer[], taken: readonly string[]) =>
  offers.reduce<readonly string[]>((names, { label, kind }) => [...names, freeName(toName(label) || kind, [...taken, ...names])], [])

/** "home-assistant-2" becomes "Home Assistant 2". */
export const titleOf = ({ name, kind }: Connection, sources: readonly Source[]) => {
  const label = sources.find((one) => one.kind === kind)?.label ?? kind
  return nameOf({ name }).replace(nameOf({ name: toName(label) }), label)
}
export const stateOf = ({ state, awaySince }: Connection): Pick<Standing, 'tone' | 'label'> => ({
  works: { tone: 'success' as const, label: 'Works' },
  away: { tone: 'danger' as const, label: awaySince ? `Away since ${when(awaySince)}` : 'Away' },
  starting: { tone: 'neutral' as const, label: 'Starting' },
  unused: { tone: 'neutral' as const, label: 'Nothing chosen yet' },
}[state])

const MOST_NAMES = 5
/** What someone loses when these things go. `dashboards` are the names of those that use them. */
export const lossOf = (things: readonly { name: string }[], dashboards: readonly string[]) => {
  if (!things.length) return 'Nothing on your screens comes from it.'
  const it = things.length === 1 ? 'it' : 'them'
  const gone = things.length > MOST_NAMES ? `${things.length} things` : listOf(things.map(nameOf))
  const used = dashboards.length ? `${dashboards.length === 1 ? 'The dashboard' : 'The dashboards'} ${listOf(dashboards)} ${dashboards.length === 1 ? 'uses' : 'use'} ${it} now.` : `No dashboard uses ${it} now.`
  return `${gone} will be gone from your screens. ${used}`
}

/** A dashboard may do all that it asks for or nothing, so one that is whole has it. */
export const isAllowed = ({ can, thing, problem }: Need) => can.length > 0 && thing !== null && !problem
/** What it asks for but no screen may do with this thing. */
export const forbiddenBy = ({ can }: Thing, need: Need) => need.can.filter((right) => !can.includes(right))
/** In the order in which each kind comes first. */
export const byKind = <T extends { kind: string }>(all: readonly T[]) => [...new Set(all.map(({ kind }) => kind))].map((kind) => [kind, all.filter((one) => one.kind === kind)] as const)

import { panels } from '../../server/src/panels/panel.ts'
import type { Panel } from '../../server/src/panels/panel.ts'

export type Screen = {
  id: string, name: string, model: string, dashboard: string | null
  isOnline: boolean, lastSeen: string | null, lastStatus: { wifi: number } | null, volts: number | null
}
export type Need = { name: string, kind: string, can: string[], optional: boolean, thing: string | null, problem: string | null }
export type Dashboard = { id: string, name: string, version: string | null, needs: Need[], problem: string | null }
export type Version = { version: string, at: string, text: string }
/** How a screen is doing. `advice` says what to do, and is null when there is nothing to do. `look` is the dashboard that needs it. */
export type Standing = { tone: 'neutral' | 'success' | 'warning' | 'danger', label: string, advice: string | null, look?: string }

const MODELS: Record<string, string> = { 'reterminal-e1003': 'reTerminal E1003', trmnl: 'TRMNL', 'kindle-paperwhite-3': 'Kindle Paperwhite 3' }
const KINDS: Record<string, string> = { light: 'light', cover: 'blinds', climate: 'heating', media: 'music or TV', sensor: 'measurement', weather: 'weather', calendar: 'calendar', list: 'list', meals: 'meals' }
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
export const nameOf = ({ name }: Need) => capital(name.replace(/[.-]/g, ' '))
/** Empty when its name says it already. */
export const kindOf = (need: Need) => {
  const kind = KINDS[need.kind] ?? need.kind
  return nameOf(need).toLowerCase().includes(kind) ? '' : kind
}

export const when = (at: string | number, now = new Date()) => {
  const isToday = new Date(at).toDateString() === now.toDateString()
  return new Date(at).toLocaleString('en-GB', isToday ? { timeStyle: 'short' } : { dateStyle: 'medium', timeStyle: 'short' })
}

export const wifiOf = (dbm: number) => (dbm >= -60 ? 'Strong' : dbm >= -72 ? 'Good' : 'Weak. Move it closer to your Wi-Fi if it reacts slowly.')
export const batteryOf = (volts: number) => `${volts < LOW ? 'Low' : 'Good'} (${volts.toFixed(1)} V)`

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
  const missing = dashboard?.needs.filter(({ problem }) => problem).length ?? 0
  if (missing) return { tone: 'warning', label: 'Not all connected', advice: `${dashboard!.name} needs ${missing} more ${missing === 1 ? 'thing' : 'things'} to be connected.`, look: dashboard!.id }
  return { tone: 'success', label: 'On', advice: null }
}

const RANK = { danger: 0, warning: 1, neutral: 2, success: 2 }
/** Those that need someone come first. The rest stays in its order. */
export const inOrder = (screens: readonly Screen[], dashboards: readonly Dashboard[] | undefined) => {
  const rank = (screen: Screen) => RANK[standingOf(screen, dashboards).tone]
  return screens.toSorted((one, other) => rank(one) - rank(other))
}

const sentence = new Intl.ListFormat('en-GB')
export const shownOn = (dashboard: string, screens: readonly Screen[]) => {
  const names = screens.filter((screen) => screen.dashboard === dashboard).map(({ name }) => name)
  return names.length ? `Shown on ${sentence.format(names)}` : 'Not shown now'
}
/** Undefined when all is well. */
export const statusOf = ({ needs, problem }: Dashboard) => {
  const missing = needs.filter((need) => need.problem).length
  return problem ? { tone: 'danger' as const, label: 'Does not work' } : missing ? { tone: 'warning' as const, label: `${missing} not connected` } : undefined
}

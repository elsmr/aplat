/**
 * What someone can send when something does not work: one text that a person can read. It only takes what is in a list of what may,
 * like versions, numbers and words of ours, and writes "…" for all else. So a name is not looked for, it has no way in.
 */
import { devices } from '../../devices/devices.ts'
import { inOwnWords } from './lately.ts'
import type { Line, ownSentences } from './lately.ts'

type Moment = Date | string | null
export type Facts = {
  now: Date, startedAt: Date
  /** Null for one that somebody built. */
  aplat: string | null
  isContainer: boolean, form: number, memory: number, mayChange: boolean
  screens: readonly {
    id: string, model: string, turn: number, panel: { width: number, height: number, shades: number }, isOnline: boolean, since: Moment, lastSeen: Moment, firmware: string | null
    battery: { power: string, percent: number | null } | null, wifi: number | null, dashboard: string | null, dashboards: readonly string[], troubles: Readonly<Record<string, string>>
  }[]
  dashboards: readonly { id: string, uses: Readonly<Record<string, unknown>>, needs: readonly { isMany: boolean, isChosen: boolean }[], problem: string | null, isFromOthers: boolean }[]
  connections: readonly { name: string, id: string, kind: string, state: string, awaySince: Moment, problem: string | null }[]
  lines: readonly Line[]
  sentences: Awaited<ReturnType<typeof ownSentences>>
  /** Ids that everybody has: the examples of Aplat and the apps of its catalog. */
  examples: readonly string[], apps: readonly string[]
}

const NOT = '…'
const oneOf = (words: readonly string[]) => (word: string | null) => (word !== null && words.includes(word) ? word : NOT)
const powerOf = oneOf(['none', 'battery', 'usb', 'charging', 'full'])
const stateOf = oneOf(['works', 'away', 'starting', 'unused', 'signed-out'])
const kindOf = oneOf(['home-assistant', 'norish', 'open-meteo', 'calendar', 'mcp', 'api'])
const systemOf = oneOf(['linux', 'darwin', 'win32'])
const chipOf = oneOf(['x64', 'arm64'])
const modelOf = oneOf([...Object.keys(devices), 'other'])
const numberOf = (value: number | null) => (typeof value === 'number' && Number.isFinite(value) ? String(Math.round(value)) : NOT)
/** A number like 1.2.3, or a commit with when it was built. An address of a computer has four numbers, a place on the map two. */
const versionOf = (text: string | null) => text?.match(/^(v?\d{1,3}\.\d{1,3}\.\d{1,3}|[0-9a-f]{7,40}\+? \d{4}-\d\d-\d\d \d\d:\d\d)$/)?.[0] ?? NOT

const [MINUTE, HOUR, DAY] = [60, 3600, 86_400]
/** How long before: the time of day says when people are at home. */
const beforeOf = (now: Date) => (moment: Moment | number) => {
  const seconds = moment === null ? NaN : Math.max(0, Math.round((now.getTime() - new Date(moment).getTime()) / 1000))
  if (!Number.isFinite(seconds)) return 'never'
  const [size, unit] = seconds < 2 * MINUTE ? [1, 's'] : seconds < 2 * HOUR ? [MINUTE, 'min'] : seconds < 2 * DAY ? [HOUR, 'h'] : [DAY, 'days']
  return `${Math.round(seconds / Number(size))} ${unit} ago`
}
const part = (title: string, rows: readonly string[]) => [title, ...rows.length ? rows.map((row) => `  ${row}`) : ['  none'], '']

export const reportOf = ({ now, startedAt, aplat, isContainer, form, memory, mayChange, screens, dashboards, connections, lines, sentences, examples, apps }: Facts): string => {
  const [ago, say] = [beforeOf(now), inOwnWords(sentences)]
  const numberIn = (all: readonly string[], what: string, one: string) => { const at = all.indexOf(one); return at < 0 ? NOT : `${what} ${at + 1}` }
  const dashboardOf = (id: string) => numberIn(dashboards.map((one) => one.id), 'dashboard', id)
  /** A screen and a connection can have the same name. */
  const whoOf = (who: string) => [numberIn(screens.map(({ id }) => id), 'screen', who), numberIn(connections.map(({ name }) => name), 'connection', who), oneOf(['server', 'look', 'messages', 'pretend'])(who)].filter((name) => name !== NOT).join(' or ') || NOT
  const appOf = oneOf(apps)
  return [
    'A report of Aplat. Names, addresses, keys and data of the home are not in it: "…" stands for what was left out.', '',
    ...part('Aplat', [
      `${aplat === null ? 'built by themselves' : `version ${versionOf(aplat)}`}, started ${ago(startedAt)}`, `on ${systemOf(process.platform)} ${chipOf(process.arch)}${isContainer ? ', in a container' : ''}, Electron ${versionOf(process.versions.electron ?? null)}, Node ${versionOf(process.versions.node)}`,
      `${numberOf(memory / 1_000_000)} MB of memory`, `settings of form ${numberOf(form)}, things may ${mayChange ? '' : 'not '}change`,
    ]),
    ...part('Screens', screens.map((one, i) => [
      `${i + 1}: ${modelOf(one.model)}, ${numberOf(one.panel.width)} by ${numberOf(one.panel.height)}, ${numberOf(one.panel.shades)} shades, turned ${numberOf(one.turn)}`,
      one.isOnline ? `connected since ${ago(one.since)}` : `offline, last seen ${ago(one.lastSeen)}`, one.firmware === null ? 'firmware unknown' : `firmware ${versionOf(one.firmware)}`,
      ...one.battery ? [`power ${powerOf(one.battery.power)} ${numberOf(one.battery.percent)}%`] : [], ...one.wifi !== null ? [`Wi-Fi ${numberOf(one.wifi)} dBm`] : [],
      `shows ${one.dashboard === null ? 'nothing' : dashboardOf(one.dashboard)} of ${numberOf(one.dashboards.length)}`, ...Object.entries(one.troubles).map(([id, trouble]) => `${dashboardOf(id)}: ${say(trouble)}`),
    ].join(', '))),
    ...part('Dashboards', dashboards.map(({ id, uses, needs, problem, isFromOthers }, i) => [
      `${i + 1}: ${examples.find((name) => id === name || new RegExp(`^${name}-\\d+$`).test(id)) ?? 'their own'}`, ...isFromOthers ? ['from someone else'] : [], `uses ${Object.keys(uses).map(appOf).join(' and ') || 'no app'}`,
      ...needs.length ? [`${numberOf(needs.filter(({ isChosen }) => isChosen).length)} of ${numberOf(needs.filter(({ isMany }) => !isMany).length)} things chosen`, `all of ${numberOf(needs.filter(({ isMany }) => isMany).length)} kinds`] : [], ...problem ? [say(problem)] : [],
    ].join(', '))),
    ...part('Connections', connections.map(({ id, kind, state, awaySince, problem }, i) => [`${i + 1}: ${kindOf(kind)}`, ...apps.includes(id) ? [appOf(id)] : [], stateOf(state), ...awaySince ? [`since ${ago(awaySince)}`] : [], ...problem ? [say(problem)] : []].join(', '))),
    ...!sentences.length ? ['The log is not in it, because Aplat did not find its own sentences.'] : part('What it said lately, since it started, the newest last', lines.map(({ at, who, text }) => `${ago(at)}, ${whoOf(who)}: ${say(text)}`)),
  ].join('\n').trimEnd() + '\n'
}
